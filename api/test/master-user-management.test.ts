import { test } from "node:test";
import assert from "node:assert/strict";
import { v4 as uuid } from "uuid";
import { DirectoryService } from "../src/application/use-cases/directory-service.js";
import type { Store } from "../src/application/ports/store.js";
import type { Localities } from "../src/application/ports/localities.js";
import type { PublicUser } from "@vigia/contracts";
import { AppError } from "../src/domain/errors.js";

function fixture() {
  const city = uuid(), otherCity = uuid();
  const master: PublicUser = { id: uuid(), name: "Master", email: "master@test.local", role: "master", active: true, municipalityId: null, adminId: null, assignments: [] };
  const admin: PublicUser = { ...master, id: uuid(), role: "admin", municipalityId: city, email: "admin@test.local" };
  const admin2 = { ...admin, id: uuid(), email: "admin2@test.local" };
  const staff = { ...admin, id: uuid(), role: "attendant" as const, adminId: admin.id };
  const inactive = { ...staff, id: uuid(), adminId: admin2.id, active: false };
  const other = { ...admin, id: uuid(), municipalityId: otherCity };
  const tables: Record<string, Record<string, unknown>[]> = {
    users: [master, admin, admin2, staff, inactive, other].map((user) => ({ ...user, passwordHash: "hash" })),
    sessions: [master, admin, admin2, staff, inactive, other].map((user) => ({ id: uuid(), userId: user.id })),
    invitations: [{ id: uuid(), createdBy: master.id, adminId: admin2.id, email: "invite@test.local" }],
    assignments: [{ id: uuid(), userId: staff.id }], notifications: [{ id: uuid(), userId: staff.id }],
    appointments: [{ id: uuid(), municipalityId: city, createdBy: staff.id }],
    municipalities: [{ id: city, active: true }],
  };
  const revoked: string[] = [];
  const fake = {
    async find(table: string, filters: Record<string, unknown> = {}) { return structuredClone((tables[table] ?? []).filter((row) => Object.entries(filters).every(([key, value]) => row[key] === value))); },
    async get(table: string, id: string) { return structuredClone((tables[table] ?? []).find((row) => row.id === id)); },
    async update(table: string, id: string, values: object) { const row = tables[table]!.find((row) => row.id === id)!; Object.assign(row, values); return structuredClone(row); },
    async remove(table: string, filters: Record<string, unknown>) { tables[table] = (tables[table] ?? []).filter((row) => !Object.entries(filters).every(([key, value]) => row[key] === value)); },
    async transaction<T>(fn: (store: Store) => Promise<T>) { return fn(fake as unknown as Store); },
  };
  const service = new DirectoryService(fake as unknown as Store, { async hash() { return "hash"; }, async verify() { return true; } }, { changed() {}, revoke(ids) { revoked.push(...ids); } }, {} as Localities);
  return { service, tables, master, admin, admin2, staff, inactive, other, revoked };
}
const status = (code: number) => (error: unknown) => error instanceof AppError && error.status === code;

test("only master manages accounts and cannot target itself", async () => {
  const f = fixture();
  await assert.rejects(() => f.service.manageUser(f.admin, f.staff.id, "delete"), status(403));
  await assert.rejects(() => f.service.manageUser(f.staff, f.admin.id, "block"), status(403));
  await assert.rejects(() => f.service.manageUser(f.master, f.master.id, "delete"), status(400));
  await assert.rejects(() => f.service.manageUser(f.master, uuid(), "block"), status(404));
  assert.ok(f.tables.users!.every((user) => !user.deletedAt));
});

test("blocking and unblocking a municipal admin applies to the entire municipality", async () => {
  const f = fixture();
  assert.equal((await f.service.manageUser(f.master, f.admin.id, "block")).affected, 4);
  assert.ok(f.tables.users!.filter((user) => user.municipalityId === f.admin.municipalityId).every((user) => !user.active));
  assert.equal(f.tables.sessions!.length, 2);
  assert.ok(f.revoked.includes(f.admin2.id) && f.revoked.includes(f.inactive.id));
  assert.equal((await f.service.manageUser(f.master, f.admin.id, "unblock")).affected, 4);
  assert.ok(f.tables.users!.filter((user) => user.municipalityId === f.admin.municipalityId).every((user) => user.active));
  assert.equal(f.tables.users!.find((user) => user.id === f.other.id)!.active, true);
});

test("deletion cascades for admins, keeps history, revokes invitations and cannot be undone", async () => {
  const f = fixture();
  await f.service.manageUser(f.master, f.staff.id, "delete");
  assert.equal(f.tables.users!.find((user) => user.id === f.admin.id)!.active, true);
  assert.equal((await f.service.manageUser(f.master, f.admin.id, "delete")).affected, 3);
  assert.ok(f.tables.users!.filter((user) => user.municipalityId === f.admin.municipalityId).every((user) => user.deletedAt && !user.active && user.name === "Conta excluída"));
  assert.equal(f.tables.users!.find((user) => user.id === f.other.id)!.active, true);
  assert.ok(f.tables.invitations![0]!.revokedAt);
  assert.equal(f.tables.appointments!.length, 1);
  await assert.rejects(() => f.service.manageUser(f.master, f.admin.id, "unblock"), status(404));
});

test("editing an admin active flag also propagates access changes and session revocation", async () => {
  const f = fixture();
  await f.service.saveUser(f.master, { name: f.admin.name, email: f.admin.email, role: "admin", municipalityId: f.admin.municipalityId, active: false }, f.admin.id);
  assert.ok(f.tables.users!.filter((user) => user.municipalityId === f.admin.municipalityId).every((user) => !user.active));
  assert.ok(f.revoked.includes(f.admin2.id));
  assert.equal(f.tables.sessions!.length, 2);
});
