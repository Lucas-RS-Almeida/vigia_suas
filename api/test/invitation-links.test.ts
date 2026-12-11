import { test } from "node:test";
import assert from "node:assert/strict";
import { v4 as uuid } from "uuid";
import { InvitationService, tokenHash } from "../src/application/use-cases/invitation-service.js";
import type { Store } from "../src/application/ports/store.js";
import type { PublicUser } from "@vigia/contracts";
import { AppError } from "../src/domain/errors.js";

function fixture() {
  const master: PublicUser = { id: uuid(), name: "Master", email: "master@test.local", role: "master", active: true, municipalityId: null, adminId: null, assignments: [] };
  const records: Record<string, Record<string, unknown>[]> = { users: [{ ...master }], invitations: [] };
  const fake = {
    async find(table: string, filters: Record<string, unknown> = {}) { return structuredClone((records[table] ?? []).filter((row) => Object.entries(filters).every(([key, value]) => row[key] === value))); },
    async get(table: string, id: string) { return structuredClone((records[table] ?? []).find((row) => row.id === id)); },
    async insert(table: string, row: Record<string, unknown>) { records[table]!.push(row); return structuredClone(row); },
    async update(table: string, id: string, values: object) { const row = records[table]!.find((row) => row.id === id)!; Object.assign(row, values); return structuredClone(row); },
    async transaction<T>(operation: (store: Store) => Promise<T>) { return operation(fake as unknown as Store); },
  };
  return { master, records, store: fake as unknown as Store, service: new InvitationService(fake as unknown as Store, "test-secret-with-at-least-32-characters") };
}
const status = (code: number) => (error: unknown) => error instanceof AppError && error.status === code;

test("masters recover the exact invitation token after reopening the service without exposing it in lists", async () => {
  const f = fixture();
  const created = await f.service.create(f.master, { email: "invite@test.local", validHours: 72 });
  const stored = f.records.invitations![0]!;
  assert.equal(stored.tokenHash, tokenHash(created.token));
  assert.ok(stored.tokenCiphertext);
  assert.ok(!String(stored.tokenCiphertext).includes(created.token));
  assert.equal("tokenCiphertext" in created.invitation, false);
  const reopened = new InvitationService(f.store, "test-secret-with-at-least-32-characters");
  assert.equal((await reopened.link(f.master, created.invitation.id)).token, created.token);
  const listed = await reopened.list(f.master);
  assert.equal(listed[0]!.canRecoverLink, true);
  assert.equal("tokenHash" in listed[0]!, false);
  assert.equal("tokenCiphertext" in listed[0]!, false);
  assert.ok(!JSON.stringify(listed).includes(created.token));
  await assert.rejects(() => reopened.link({ ...f.master, role: "admin" }, created.invitation.id), status(403));
});

test("renewal handles old hash-only invitations, invalidates the previous link and keeps the expiry", async () => {
  const f = fixture();
  const created = await f.service.create(f.master, { email: "invite@test.local" });
  const stored = f.records.invitations![0]!;
  stored.tokenCiphertext = null;
  assert.equal((await f.service.list(f.master))[0]!.canRecoverLink, false);
  await assert.rejects(() => f.service.link(f.master, created.invitation.id), status(409));
  const renewed = await f.service.renewLink(f.master, created.invitation.id);
  assert.notEqual(renewed.token, created.token);
  assert.equal(stored.expiresAt, created.invitation.expiresAt);
  assert.equal(stored.email, created.invitation.email);
  await assert.rejects(() => f.service.valid(created.token), status(410));
  assert.equal((await f.service.link(f.master, created.invitation.id)).token, renewed.token);
  await assert.rejects(() => f.service.renewLink({ ...f.master, role: "attendant" }, created.invitation.id), status(403));
});

test("expired, used and revoked invitations cannot be recovered or renewed; corrupted encryption fails safely", async () => {
  for (const state of [{ usedAt: new Date().toISOString() }, { revokedAt: new Date().toISOString() }, { expiresAt: "2000-01-01T00:00:00Z" }]) {
    const f = fixture();
    const created = await f.service.create(f.master, { email: "invite@test.local" });
    Object.assign(f.records.invitations![0]!, state);
    await assert.rejects(() => f.service.link(f.master, created.invitation.id), status(410));
    await assert.rejects(() => f.service.renewLink(f.master, created.invitation.id), status(410));
  }
  const f = fixture();
  const created = await f.service.create(f.master, { email: "invite@test.local" });
  f.records.invitations![0]!.tokenCiphertext = "v1:invalid:invalid:invalid";
  await assert.rejects(() => f.service.link(f.master, created.invitation.id), status(409));
});
