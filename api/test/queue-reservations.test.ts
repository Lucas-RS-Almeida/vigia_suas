import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { v4 as uuid } from "uuid";
import { io, type Socket } from "socket.io-client";
import { QueryClient } from "@tanstack/react-query";
import { isAppointmentReservedForAnother, type Appointment, type AppointmentReservation } from "@vigia/contracts";
import { QueueService } from "../src/application/use-cases/queue-service.js";
import { CareService } from "../src/application/use-cases/care-service.js";
import { AccessPolicy } from "../src/application/use-cases/access-policy.js";
import type { AuthService } from "../src/application/use-cases/auth-service.js";
import { SocketGateway } from "../src/infrastructure/realtime/socket-gateway.js";
import { DrizzleStore, type Database } from "../src/infrastructure/repositories/drizzle-store.js";
import * as schema from "../src/infrastructure/database/schema.js";
import type { Realtime } from "../src/application/ports/security.js";
import { AppError } from "../src/domain/errors.js";
import { applyAppointmentReservation } from "../../web/src/application/queue-realtime";

const conflict = (error: unknown) => error instanceof AppError && error.status === 409;
async function fixture(realtime: Realtime = { changed() {}, revoke() {} }) {
  const database = new PGlite();
  for (const name of (await readdir(resolve("drizzle"))).filter((name) => name.endsWith(".sql")).sort())
    await database.exec(await readFile(resolve("drizzle", name), "utf8"));
  const store = new DrizzleStore(drizzle(database, { schema }) as unknown as Database);
  const municipality = await store.insert("municipalities", { id: uuid(), name: "Test city", state: "PE", active: true });
  const unit = await store.insert("units", { id: uuid(), municipalityId: municipality.id, name: "Unit", address: "", active: true });
  const specialty = await store.insert("specialties", { id: uuid(), municipalityId: municipality.id, unitId: unit.id, name: "Shared specialty", rooms: ["Sala 1", "Sala 2"], active: true });
  const service = await store.insert("services", { id: uuid(), municipalityId: municipality.id, unitId: unit.id, specialtyId: specialty.id, name: "Shared service", active: true });
  const admin = await store.insert("users", { id: uuid(), municipalityId: municipality.id, adminId: null, name: "Admin", email: "admin@test.local", passwordHash: "test", role: "admin", active: true });
  const policy = new AccessPolicy(store);
  const attendants = [];
  for (const room of specialty.rooms) {
    const user = await store.insert("users", { id: uuid(), municipalityId: municipality.id, adminId: admin.id, unitId: unit.id, specialtyId: specialty.id, room, name: room, email: `${uuid()}@test.local`, passwordHash: "test", role: "attendant", active: true });
    attendants.push(await policy.principal(user.id));
  }
  const a = attendants[0]!; const b = attendants[1]!;
  async function appointment() {
    return store.insert("appointments", { id: uuid(), municipalityId: municipality.id, unitId: unit.id, specialtyId: specialty.id, specialistId: null, serviceId: null, caseId: uuid(), requestId: uuid(), protocol: uuid(), ticket: (await store.find("appointments")).length + 1, citizenName: "Test citizen", cpf: "12345678901", demand: "Test demand", description: "", createdBy: admin.id, assignedTo: null, priority: "standard", status: "waiting", outcome: null, notes: null, createdAt: new Date().toISOString(), startedAt: null, closedAt: null });
  }
  return { database, store, unit, service, a, b, admin: await policy.principal(admin.id), appointment, queue: new QueueService(store, realtime), care: new CareService(store, realtime) };
}

test("simultaneous calls reserve one appointment for one attendant and block stale direct actions", async () => {
  const f = await fixture();
  try {
    const item = await f.appointment();
    const attempts = await Promise.allSettled([f.queue.call(f.a, item.id, {}), f.queue.call(f.b, item.id, {})]);
    assert.equal(attempts.filter((result) => result.status === "fulfilled").length, 1);
    const called = (await f.store.get("appointments", item.id))!;
    const owner = called.assignedTo === f.a.id ? f.a : f.b;
    const peer = owner.id === f.a.id ? f.b : f.a;
    assert.equal(called.status, "called");
    assert.equal((await f.store.find("queueCalls", { appointmentId: item.id, result: "called" })).length, 1);
    assert.equal((await f.care.list(peer))[0]!.status, "called");
    assert.equal(isAppointmentReservedForAnother(peer, called), true);
    assert.equal(isAppointmentReservedForAnother(owner, called), false);
    for (const action of [() => f.queue.call(peer, item.id, {}), () => f.care.start(peer, item.id), () => f.queue.noShow(peer, item.id, { callNext: false }), () => f.care.detail(peer, item.id)]) await assert.rejects(action, conflict);
    assert.equal((await f.care.detail(f.admin, item.id)).appointment.status, "called");
    await f.care.start(owner, item.id);
    await assert.rejects(() => f.care.detail(peer, item.id), conflict);
    assert.equal((await f.care.detail(owner, item.id)).appointment.status, "in_progress");
  } finally { await f.database.close(); }
});

test("shared queue callers receive different tickets and a missed ticket can be claimed by a colleague", async () => {
  const f = await fixture();
  try {
    const first = await f.appointment(); const second = await f.appointment();
    const [a, b] = await Promise.all([f.queue.callNextForSpecialist(f.a, {}), f.queue.callNextForSpecialist(f.b, {})]);
    assert.ok(a && b); assert.notEqual(a.id, b.id);
    assert.deepEqual(new Set([a.id, b.id]), new Set([first.id, second.id]));
    await f.queue.noShow(f.a, a.id, { callNext: false });
    await f.queue.noShow(f.b, b.id, { callNext: false });
    const recalled = await f.queue.call(f.b, a.id, {});
    assert.equal(recalled.assignedTo, f.b.id);
    assert.equal(isAppointmentReservedForAnother(f.a, recalled), true);
    assert.equal((await f.store.find("queueCalls", { appointmentId: a.id, result: "called" })).length, 1);
    await f.store.update("appointments", a.id, { status: "completed", outcome: "resolved", closedAt: new Date().toISOString() });
    assert.equal(isAppointmentReservedForAnother(f.a, (await f.care.detail(f.a, a.id)).appointment), false);
  } finally { await f.database.close(); }
});

function event<T>(socket: Socket, name: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${name}`)), 7000);
    socket.once(name, (data: T) => { clearTimeout(timer); resolve(data); });
  });
}

test("a committed call reaches two authenticated attendants over Socket.IO polling without citizen data", async () => {
  const gateway = new SocketGateway();
  const f = await fixture(gateway);
  const server = createServer();
  const origin = "https://frontend.example";
  gateway.attach(server, { async authenticate(token?: string) {
    const actor = [f.a, f.b].find((actor) => actor.id === token);
    if (!actor) throw new Error("Invalid test session");
    return { user: actor, sessionId: actor.id };
  } } as AuthService, origin);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const sockets = [f.a, f.b].map((actor) => io(url, { autoConnect: false, reconnection: false, transports: ["polling"], extraHeaders: { Origin: origin, Cookie: `vigia_session=${actor.id}` } }));
  try {
    await Promise.all(sockets.map((socket) => { const connected = event(socket, "connect"); socket.connect(); return connected; }));
    const received = sockets.map((socket) => event<AppointmentReservation>(socket, "appointment:called"));
    const item = await f.appointment();
    await f.queue.call(f.a, item.id, {});
    for (const reservation of await Promise.all(received)) {
      assert.deepEqual(reservation, { id: item.id, status: "called", assignedTo: f.a.id });
      assert.deepEqual(Object.keys(reservation).sort(), ["assignedTo", "id", "status"]);
    }
    assert.equal((await f.store.get("appointments", item.id))!.status, "called");
  } finally { sockets.forEach((socket) => socket.disconnect()); await gateway.close(); await f.database.close(); }
});

test("reservation updates cached lists and details and discards an older in-flight response", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const item = { id: uuid(), status: "waiting", assignedTo: null } as Appointment;
  const viewer = { id: uuid(), role: "attendant" as const };
  const owner = uuid();
  const key = ["appointments", viewer.id];
  client.setQueryData(key, [item]);
  client.setQueryData(["appointment", item.id], { appointment: item, events: [], referrals: [] });
  let resolveOld!: (items: Appointment[]) => void;
  const old = client.fetchQuery({ queryKey: key, queryFn: () => new Promise<Appointment[]>((resolve) => { resolveOld = resolve; }), staleTime: 0 }).catch(() => undefined);
  try {
    await applyAppointmentReservation(client, viewer.id, { id: item.id, status: "called", assignedTo: owner });
    resolveOld([item]); await old;
    const row = client.getQueryData<Appointment[]>(key)![0]!;
    assert.equal(row.status, "called"); assert.equal(row.assignedTo, owner);
    assert.equal(isAppointmentReservedForAnother(viewer, row), true);
    assert.equal(client.getQueryData<{ appointment: Appointment }>(["appointment", item.id])!.appointment.assignedTo, owner);
    client.setQueryData(key, [{ ...item, status: "completed" }]);
    await applyAppointmentReservation(client, viewer.id, { id: item.id, status: "called", assignedTo: owner });
    assert.equal(client.getQueryData<Appointment[]>(key)![0]!.status, "completed");
  } finally { client.clear(); }
});
