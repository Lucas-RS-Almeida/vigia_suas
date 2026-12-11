import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { v4 as uuid } from "uuid";
import { AuthService } from "../src/application/use-cases/auth-service.js";
import { AccessPolicy } from "../src/application/use-cases/access-policy.js";
import { DirectoryService } from "../src/application/use-cases/directory-service.js";
import { DrizzleStore, type Database } from "../src/infrastructure/repositories/drizzle-store.js";
import * as schema from "../src/infrastructure/database/schema.js";
import type { User } from "../src/domain/entities.js";
import type { Tokens } from "../src/application/ports/security.js";
import type { Localities } from "../src/application/ports/localities.js";
import type { Store } from "../src/application/ports/store.js";
import { AppError } from "../src/domain/errors.js";

test("account deletion preserves care history, isolates municipalities, revokes sessions and rolls back failures", async () => {
  const database = new PGlite();
  try {
    const folder = new URL("../drizzle/", import.meta.url);
    for (const file of (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort())
      await database.exec(await readFile(new URL(file, folder), "utf8"));
    const store = new DrizzleStore(drizzle(database, { schema }) as unknown as Database);
    const passwords = { async hash(value: string) { return `hashed:${value}`; }, async verify(hash: string, value: string) { return hash === `hashed:${value}`; } };
    const revoked: string[] = [];
    const realtime = { changed() {}, revoke(ids: string[]) { revoked.push(...ids); } };
    const auth = new AuthService(store, passwords, {} as Tokens, realtime, {} as Localities);
    const municipality = await store.insert("municipalities", { id: uuid(), name: "Município A", state: "PE", active: true });
    const otherCity = await store.insert("municipalities", { id: uuid(), name: "Município B", state: "PE", active: true });
    const unit = await store.insert("units", { id: uuid(), municipalityId: municipality.id, name: "Unidade A", address: "", active: true });
    const master = await store.insert("users", { id: uuid(), name: "Master", email: "master@test.local", role: "master", active: true, passwordHash: "hashed:Password123", municipalityId: null, adminId: null });
    async function account(role: User["role"], cityId: string, adminId: string | null, active = true) {
      const id = uuid();
      return store.insert("users", { id, name: "Nome pessoal", email: `${id}@test.local`, passwordHash: "hashed:Password123", role, municipalityId: cityId, adminId, unitId: cityId === municipality.id ? unit.id : null, active });
    }
    const admin = await account("admin", municipality.id, null);
    const secondAdmin = await account("admin", municipality.id, null);
    const staff = await account("attendant", municipality.id, admin.id);
    const reception = await account("receptionist", municipality.id, secondAdmin.id);
    const inactive = await account("coordinator", municipality.id, secondAdmin.id, false);
    const otherAdmin = await account("admin", otherCity.id, null);
    const otherStaff = await account("attendant", otherCity.id, otherAdmin.id);
    const at = new Date().toISOString();
    async function session(userId: string) { return store.insert("sessions", { id: uuid(), userId, createdAt: at, expiresAt: "2099-01-01T00:00:00Z" }); }
    const adminSession = await session(admin.id);
    const staffSession = await session(staff.id);
    await session(reception.id);
    await session(secondAdmin.id);
    await session(otherStaff.id);
    const appointment = await store.insert("appointments", {
      id: uuid(), municipalityId: municipality.id, caseId: uuid(), requestId: uuid(), protocol: "AT-TEST", ticket: 1,
      citizenName: "Cidadão", cpf: "52998224725", demand: "Teste", description: "Histórico preservado", unitId: unit.id,
      serviceId: null, specialistId: staff.id, status: "in_progress", priority: "standard", assignedTo: staff.id, createdBy: reception.id,
      outcome: null, notes: null, createdAt: at, startedAt: at, closedAt: null,
    });
    const event = await store.insert("events", { id: uuid(), municipalityId: municipality.id, caseId: appointment.caseId, appointmentId: appointment.id, actorId: staff.id, title: "Atendimento iniciado", detail: "Histórico", createdAt: at });
    const invitation = await store.insert("invitations", { id: uuid(), tokenHash: "hash", email: "invite@test.local", role: "attendant", adminId: secondAdmin.id, createdBy: master.id, unitId: unit.id, createdAt: at, expiresAt: "2099-01-01T00:00:00Z", usedAt: null, revokedAt: null });
    const policy = new AccessPolicy(store);
    const adminActor = await policy.principal(admin.id);
    const staffActor = await policy.principal(staff.id);
    const payload = { currentPassword: "Password123", confirmation: "EXCLUIR" };
    await assert.rejects(() => auth.deleteAccount(adminActor, adminSession.id, { ...payload, confirmation: "NO" }));
    await assert.rejects(() => auth.deleteAccount(adminActor, adminSession.id, { ...payload, currentPassword: "wrong" }));
    await assert.rejects(() => auth.deleteAccount(adminActor, staffSession.id, payload));
    assert.equal((await store.get("users", admin.id))!.active, true);
    // Force a failure after a database write to verify the full transaction rolls back.
    const brokenStore = new Proxy(store, { get(target, key) {
      if (key === "transaction") return (operation: (tx: Store) => Promise<unknown>) => target.transaction((tx) => operation(new Proxy(tx, { get(inner, prop) {
        if (prop === "update") return async (...args: Parameters<Store["update"]>) => { await inner.update(...args); throw new Error("Forced rollback"); };
        const value = Reflect.get(inner, prop); return typeof value === "function" ? value.bind(inner) : value;
      } })));
      const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value;
    } });
    await assert.rejects(() => new AuthService(brokenStore, passwords, {} as Tokens, realtime, {} as Localities).deleteAccount(adminActor, adminSession.id, payload));
    assert.ok(await store.get("sessions", adminSession.id));
    assert.equal((await store.get("users", admin.id))!.deletedAt, null);
    await auth.deleteAccount(staffActor, staffSession.id, payload);
    assert.equal((await store.get("users", admin.id))!.active, true);
    assert.equal((await store.get("users", reception.id))!.active, true);
    await assert.rejects(() => policy.principal(staff.id));
    await auth.deleteAccount(adminActor, adminSession.id, payload);
    for (const user of [admin, secondAdmin, staff, reception, inactive]) {
      const removed = (await store.get("users", user.id))!;
      assert.equal(removed.active, false);
      assert.ok(removed.deletedAt);
      assert.equal(removed.name, "Conta excluída");
      assert.notEqual(removed.email, user.email);
      assert.notEqual(removed.passwordHash, user.passwordHash);
      assert.equal((await store.find("sessions", { userId: user.id })).length, 0);
      await assert.rejects(() => policy.principal(user.id));
    }
    assert.ok((await store.get("invitations", invitation.id))!.revokedAt);
    assert.ok(await store.get("appointments", appointment.id));
    assert.ok(await store.get("events", event.id));
    assert.equal((await store.get("users", otherStaff.id))!.active, true);
    assert.equal((await store.find("sessions", { userId: otherStaff.id })).length, 1);
    const directory = new DirectoryService(store, passwords, realtime, {} as Localities);
    const visible = await directory.users(await policy.principal(master.id));
    assert.ok(visible.every((user) => user.municipalityId !== municipality.id));
    const replacement = { name: "Conta reativada", email: "new@test.local", role: "attendant", municipalityId: municipality.id, adminId: admin.id, unitId: unit.id, active: true };
    const masterActor = await policy.principal(master.id);
    await assert.rejects(() => directory.saveUser(masterActor, replacement, staff.id), (error: unknown) => error instanceof AppError && error.status === 404);
    await assert.rejects(() => directory.saveUser(adminActor, replacement, reception.id), (error: unknown) => error instanceof AppError && error.status === 401);
    assert.ok(revoked.includes(admin.id) && revoked.includes(reception.id));
  } finally { await database.close(); }
});
