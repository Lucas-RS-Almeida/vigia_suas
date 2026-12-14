import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { v4 as uuid } from "uuid";
import { AuthService } from "../src/application/use-cases/auth-service.js";
import { InvitationService } from "../src/application/use-cases/invitation-service.js";
import { AccessPolicy } from "../src/application/use-cases/access-policy.js";
import { DirectoryService } from "../src/application/use-cases/directory-service.js";
import { DrizzleStore, type Database } from "../src/infrastructure/repositories/drizzle-store.js";
import * as schema from "../src/infrastructure/database/schema.js";
import type { Store } from "../src/application/ports/store.js";
import type { Tokens } from "../src/application/ports/security.js";
import type { Localities } from "../src/application/ports/localities.js";
import { AppError } from "../src/domain/errors.js";

const passwords = { async hash(value: string) { return `hash:${value}`; }, async verify(hash: string, value: string) { return hash === `hash:${value}`; } };
const tokens: Tokens = { sign(sessionId, userId) { return JSON.stringify({ sessionId, userId }); }, verify(value) { return JSON.parse(value); } };
const now = new Date().toISOString();
const future = new Date(Date.now() + 3600000).toISOString();
const forbidden = (error: unknown) => error instanceof AppError && error.status === 403;

async function fixture() {
  const database = new PGlite();
  const folder = resolve("drizzle");
  for (const file of (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort())
    await database.exec(await readFile(resolve(folder, file), "utf8"));
  const store = new DrizzleStore(drizzle(database, { schema }) as unknown as Database);
  const master = await store.insert("users", { id: uuid(), name: "Master", email: "master@test.local", passwordHash: "hash:Password123", role: "master", active: true, municipalityId: null, adminId: null });
  const actor = await new AccessPolicy(store).principal(master.id);
  const revoked: string[] = [];
  const realtime = { changed() {}, revoke(ids: string[]) { revoked.push(...ids); }, unitChanged() {} };
  const localities: Localities = { async states() { return []; }, async municipalities() { throw new Error("Master registration must not call IBGE"); } };
  const directory = new DirectoryService(store, passwords, realtime, localities);
  const auth = new AuthService(store, passwords, tokens, realtime, localities);
  const invitations = new InvitationService(store, "test-secret-with-at-least-32-characters");
  async function city(name: string) {
    const municipality = await store.insert("municipalities", { id: uuid(), name, state: "PE", active: true });
    const admin = await store.insert("users", { id: uuid(), name: "Admin", email: `${uuid()}@test.local`, passwordHash: "hash:Password123", role: "admin", active: true, municipalityId: municipality.id, adminId: null });
    return { municipality, admin, actor: await new AccessPolicy(store).principal(admin.id) };
  }
  return { database, store, actor, master, revoked, directory, auth, invitations, city };
}

test("only masters invite masters; one-use registration creates a global account without municipality", async () => {
  const f = await fixture();
  try {
    const invitation = await f.invitations.create(f.actor, { role: "master", email: "new-master@test.local", validHours: 24, adminId: uuid(), unitId: uuid() });
    assert.equal(invitation.invitation.role, "master");
    assert.equal(invitation.invitation.adminId, null);
    assert.equal(invitation.invitation.unitId, null);
    const details = await f.invitations.details(invitation.token);
    assert.equal(details.role, "master"); assert.equal(details.municipality, null);
    const payload = { name: "New Master", email: "new-master@test.local", password: "Password123", token: invitation.token };
    await assert.rejects(() => f.auth.register({ ...payload, role: "master" }));
    const attempts = await Promise.allSettled([f.auth.register(payload), f.auth.register(payload)]);
    assert.equal(attempts.filter((result) => result.status === "fulfilled").length, 1);
    const user = (await f.store.find("users", { email: payload.email }))[0]!;
    assert.equal(user.role, "master"); assert.equal(user.municipalityId, null); assert.equal(user.adminId, null); assert.equal(user.unitId, null);
    assert.equal((await f.store.find("municipalities")).length, 0);
    const login = await f.auth.login({ email: payload.email, password: payload.password, remember: false });
    assert.equal((await f.auth.authenticate(login.token)).user.role, "master");
    await f.invitations.create(login.user, { role: "master", email: "third-master@test.local" });
    const c = await f.city("City");
    for (const role of ["admin", "attendant", "receptionist", "coordinator"] as const)
      await assert.rejects(() => f.invitations.create({ ...c.actor, role }, { role: "master", email: "forbidden@test.local" }), forbidden);
    const municipalInvite = await f.invitations.create(f.actor, { role: "admin", email: "municipal@test.local" });
    await assert.rejects(() => f.auth.register({ ...payload, email: "municipal@test.local", token: municipalInvite.token }));
    assert.equal((await f.store.get("invitations", municipalInvite.invitation.id))!.usedAt, null);
  } finally { await f.database.close(); }
});

test("scope deletion purges related data, preserves unrelated units and municipalities, and rolls back failures", async () => {
  const f = await fixture();
  try {
    const a = await f.city("City A"); const b = await f.city("City B");
    async function unit(city: typeof a, name: string) {
      const unit = await f.store.insert("units", { id: uuid(), municipalityId: city.municipality.id, name, address: "", active: true });
      const specialty = await f.store.insert("specialties", { id: uuid(), municipalityId: city.municipality.id, unitId: unit.id, name, rooms: ["Sala 1"], active: true });
      const service = await f.store.insert("services", { id: uuid(), municipalityId: city.municipality.id, unitId: unit.id, specialtyId: specialty.id, name, active: true });
      const user = await f.store.insert("users", { id: uuid(), name: "Reception", email: `${uuid()}@test.local`, passwordHash: "hash:Password123", role: "receptionist", active: true, municipalityId: city.municipality.id, adminId: city.admin.id, unitId: unit.id });
      const session = await f.store.insert("sessions", { id: uuid(), userId: user.id, createdAt: now, expiresAt: future });
      await f.store.insert("assignments", { id: uuid(), userId: user.id, unitId: unit.id, serviceId: service.id });
      const invitation = await f.invitations.create(f.actor, { email: `${uuid()}@test.local`, role: "receptionist", adminId: city.admin.id, unitId: unit.id });
      async function appointment(caseId = uuid()) {
        const row = await f.store.insert("appointments", { id: uuid(), municipalityId: city.municipality.id, caseId, requestId: uuid(), protocol: uuid(), ticket: 1, citizenName: "Test citizen", cpf: "12345678901", demand: "Demand", description: "", unitId: unit.id, serviceId: service.id, specialtyId: specialty.id, specialistId: null, assignedTo: null, createdBy: user.id, status: "waiting", priority: "standard", outcome: null, notes: null, createdAt: now, startedAt: null, closedAt: null });
        await f.store.insert("events", { id: uuid(), municipalityId: city.municipality.id, caseId, appointmentId: row.id, actorId: user.id, title: "Event", detail: "", createdAt: now });
        await f.store.insert("notifications", { id: uuid(), municipalityId: city.municipality.id, unitId: unit.id, userId: user.id, appointmentId: row.id, title: "Notification", message: "", readAt: null, createdAt: now });
        await f.store.insert("queueCalls", { id: uuid(), appointmentId: row.id, unitId: unit.id, serviceId: service.id, specialtyId: specialty.id, specialistId: null, ticket: 1, destination: "Sala 1", calledBy: user.id, calledAt: now, closedAt: null, result: "called" });
        return row;
      }
      return { unit, service, specialty, user, session, invitation, appointment };
    }
    const a1 = await unit(a, "A1"); const a2 = await unit(a, "A2"); const b1 = await unit(b, "B1");
    const inactive = await f.store.insert("users", { id: uuid(), name: "Inactive staff", email: `${uuid()}@test.local`, passwordHash: "hash:Password123", role: "attendant", active: false, municipalityId: a.municipality.id, adminId: a.admin.id, unitId: a1.unit.id, specialtyId: a1.specialty.id });
    const origin = await a1.appointment(); const linked = await a2.appointment(origin.caseId);
    await f.store.update("appointments", linked.id, { status: "completed", outcome: "resolved", closedAt: now });
    const unrelated = await a2.appointment(); const otherCity = await b1.appointment();
    await f.store.insert("referrals", { id: uuid(), municipalityId: a.municipality.id, appointmentId: origin.id, destinationServiceId: a2.service.id, reason: "Forward", status: "accepted", acceptedBy: a2.user.id, nextAppointmentId: linked.id, createdAt: now, acceptedAt: now });
    await assert.rejects(() => f.directory.delete(b.actor, "units", a1.unit.id, "EXCLUIR"), forbidden);
    const receptionist = await new AccessPolicy(f.store).principal(a1.user.id);
    await assert.rejects(() => f.directory.delete(receptionist, "units", a1.unit.id, "EXCLUIR"), forbidden);
    await assert.rejects(() => f.directory.delete(a.actor, "municipalities", a.municipality.id, "EXCLUIR"), forbidden);
    await assert.rejects(() => f.directory.delete(a.actor, "units", a1.unit.id, ""));
    const brokenStore = new Proxy(f.store, { get(target, key) {
      if (key === "transaction") return (operation: (tx: Store) => Promise<unknown>) => target.transaction((tx) => operation(new Proxy(tx, { get(inner, prop) {
        if (prop === "remove") return async (...args: Parameters<Store["remove"]>) => { await inner.remove(...args); throw new Error("Forced failure after deletion"); };
        const value = Reflect.get(inner, prop); return typeof value === "function" ? value.bind(inner) : value;
      } })));
      const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value;
    } });
    await assert.rejects(() => new DirectoryService(brokenStore, passwords, { changed() {}, revoke() {} }, {} as Localities).delete(a.actor, "units", a1.unit.id, "EXCLUIR"));
    assert.ok(await f.store.get("units", a1.unit.id)); assert.equal((await f.store.find("referrals")).length, 1);
    assert.equal(f.revoked.length, 0);
    const result = await f.directory.delete(a.actor, "units", a1.unit.id, "EXCLUIR");
    assert.equal(result.deletedUsers, 2); assert.equal(result.deletedAppointments, 2);
    for (const [table, id] of [["units", a1.unit.id], ["services", a1.service.id], ["specialties", a1.specialty.id], ["users", a1.user.id], ["sessions", a1.session.id], ["invitations", a1.invitation.invitation.id], ["appointments", origin.id], ["appointments", linked.id]] as const) assert.equal(await f.store.get(table, id), undefined);
    assert.equal(await f.store.get("users", inactive.id), undefined);
    assert.deepEqual(new Set(f.revoked), new Set([a1.user.id, inactive.id]));
    assert.ok(await f.store.get("appointments", unrelated.id)); assert.ok(await f.store.get("appointments", otherCity.id));
    assert.ok(await f.store.get("users", a2.user.id)); assert.ok(await f.store.get("sessions", a2.session.id));
    await f.directory.delete(f.actor, "municipalities", a.municipality.id, "EXCLUIR");
    for (const table of ["users", "units", "services", "specialties", "appointments", "referrals", "notifications", "events"] as const) assert.equal((await f.store.find(table, { municipalityId: a.municipality.id })).length, 0, table);
    assert.equal(await f.store.get("municipalities", a.municipality.id), undefined);
    assert.ok(await f.store.get("municipalities", b.municipality.id)); assert.ok(await f.store.get("appointments", otherCity.id));
    assert.equal((await f.store.find("queueCalls")).length, 1); assert.equal((await f.store.find("assignments")).length, 1);
    assert.equal((await f.store.find("invitations")).length, 1); assert.equal((await f.store.find("sessions")).length, 1);
  } finally { await f.database.close(); }
});
