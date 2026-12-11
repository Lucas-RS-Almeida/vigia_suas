import { test } from "node:test";
import assert from "node:assert/strict";
import { AuthService } from "../src/application/use-cases/auth-service.js";
import type { Store } from "../src/application/ports/store.js";
import type { Tokens } from "../src/application/ports/security.js";
import type { Localities } from "../src/application/ports/localities.js";
import type { PublicUser } from "@vigia/contracts";

function fixture() {
  const actor: PublicUser = { id: "self", name: "Ana Silva", email: "ana@test.local", role: "master", municipalityId: null, adminId: null, active: true, assignments: [] };
  const tables: Record<string, Record<string, unknown>[]> = {
    users: [{ ...actor, passwordHash: "hashed:CurrentPassword" }, { ...actor, id: "other", email: "other@test.local" }],
    sessions: [{ id: "current", userId: actor.id, expiresAt: "2099-01-01T00:00:00Z" }, { id: "another", userId: actor.id, expiresAt: "2099-01-01T00:00:00Z" }],
    assignments: [],
  };
  const store = {
    async get(table: string, id: string) { return tables[table]?.find((item) => item.id === id); },
    async find(table: string, filters: Record<string, unknown> = {}) { return (tables[table] ?? []).filter((item) => Object.entries(filters).every(([key, value]) => item[key] === value)); },
    async update(table: string, id: string, values: object) { const item = tables[table]!.find((item) => item.id === id)!; Object.assign(item, values); return item; },
    async remove(table: string, filters: Record<string, unknown>) { tables[table] = tables[table]!.filter((item) => !Object.entries(filters).every(([key, value]) => item[key] === value)); },
    async transaction<T>(operation: (tx: Store) => Promise<T>) { return operation(store as unknown as Store); },
  };
  const ended: string[] = [];
  const service = new AuthService(store as unknown as Store, {
    async hash(value) { return `hashed:${value}`; }, async verify(hash, value) { return hash === `hashed:${value}`; },
  }, {} as Tokens, { changed() {}, revoke() {}, endSession(id) { ended.push(id); } }, {} as Localities);
  return { actor, tables, ended, service };
}

test("self profile update changes names without exposing password hash or altering access", async () => {
  const { actor, service, tables } = fixture();
  const result = await service.updateProfile(actor, "current", { firstName: " Ana ", lastName: " Souza ", email: actor.email });
  assert.equal(result.name, "Ana Souza");
  assert.equal(result.role, "master");
  assert.equal("passwordHash" in result, false);
  assert.equal(tables.sessions!.length, 2);
  await assert.rejects(() => service.updateProfile(actor, "current", { firstName: "Ana", lastName: "Souza", email: actor.email, role: "admin" }));
});

test("email changes require current password, reject duplicate emails and preserve current session", async () => {
  const { actor, service, tables, ended } = fixture();
  const data = { firstName: "Ana", lastName: "Silva", email: "new@test.local" };
  await assert.rejects(() => service.updateProfile(actor, "current", data));
  await assert.rejects(() => service.updateProfile(actor, "current", { ...data, currentPassword: "wrong" }));
  await assert.rejects(() => service.updateProfile(actor, "current", { ...data, email: "other@test.local", currentPassword: "CurrentPassword" }));
  assert.equal(tables.users![0]!.email, actor.email);
  const result = await service.updateProfile(actor, "current", { ...data, email: "NEW@test.local", currentPassword: "CurrentPassword" });
  assert.equal(result.email, "new@test.local");
  assert.deepEqual(tables.sessions!.map((item) => item.id), ["current"]);
  assert.deepEqual(ended, ["another"]);
});

test("password changes verify current password, confirmation and live session then revoke other sessions", async () => {
  const { actor, service, tables, ended } = fixture();
  const data = { currentPassword: "CurrentPassword", newPassword: "NewPassword123", confirmPassword: "NewPassword123" };
  await assert.rejects(() => service.changePassword(actor, "current", { ...data, currentPassword: "wrong" }));
  await assert.rejects(() => service.changePassword(actor, "current", { ...data, confirmPassword: "different" }));
  await assert.rejects(() => service.changePassword(actor, "missing", data));
  assert.equal(tables.users![0]!.passwordHash, "hashed:CurrentPassword");
  await service.changePassword(actor, "current", data);
  assert.equal(tables.users![0]!.passwordHash, "hashed:NewPassword123");
  assert.deepEqual(tables.sessions!.map((item) => item.id), ["current"]);
  assert.deepEqual(ended, ["another"]);
});
