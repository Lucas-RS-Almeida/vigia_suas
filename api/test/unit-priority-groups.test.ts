import { test } from "node:test";
import assert from "node:assert/strict";
import { v4 as uuid } from "uuid";
import { compareQueue, unitSchema, type PublicUser } from "@vigia/contracts";
import { DirectoryService } from "../src/application/use-cases/directory-service.js";
import { CareService } from "../src/application/use-cases/care-service.js";
import type { Store } from "../src/application/ports/store.js";
import type { Localities } from "../src/application/ports/localities.js";
import { AppError } from "../src/domain/errors.js";

test("unit groups are optional, scoped to the unit and preserve priority queue order", async () => {
  const city = uuid(), unitId = uuid(), otherUnit = uuid(), serviceId = uuid();
  const admin: PublicUser = { id: uuid(), name: "Admin", email: "admin@test.local", role: "admin", municipalityId: city, adminId: null, active: true, assignments: [] };
  const reception: PublicUser = { ...admin, id: uuid(), role: "receptionist", adminId: admin.id, unitId };
  const tables: Record<string, Record<string, unknown>[]> = {
    municipalities: [{ id: city, active: true }],
    users: [admin, reception] as unknown as Record<string, unknown>[],
    units: [{ id: unitId, municipalityId: city, name: "Unidade A", active: true, priorityGroups: [] }, { id: otherUnit, municipalityId: city, name: "Unidade B", active: true, priorityGroups: ["Outro grupo"] }],
    services: [{ id: serviceId, unitId, municipalityId: city, active: true, name: "Serviço" }],
  };
  let counter = 0;
  const fake = {
    async find(table: string, filter: Record<string, unknown> = {}) { return (tables[table] ?? []).filter((row) => Object.entries(filter).every(([key, value]) => row[key] === value)); },
    async get(table: string, id: string) { return (tables[table] ?? []).find((row) => row.id === id); },
    async update(table: string, id: string, values: object) { const row = tables[table]!.find((row) => row.id === id)!; Object.assign(row, values); return row; },
    async insert(table: string, row: Record<string, unknown>) { (tables[table] ??= []).push(row); return row; },
    async nextTicket() { return ++counter; },
    async transaction<T>(operation: (store: Store) => Promise<T>) { return operation(fake as unknown as Store); },
  };
  const store = fake as unknown as Store;
  const realtime = { changed() {}, revoke() {} };
  const directory = new DirectoryService(store, { async hash() { return "hash"; }, async verify() { return true; } }, realtime, {} as Localities);
  const care = new CareService(store, realtime);
  const input = { citizenName: "Pessoa teste", cpf: "52998224725", demand: "Cadastro", description: "Demanda de teste", unitId, serviceId };
  const standard = await care.create(reception, { ...input, requestId: uuid(), priority: "standard" });
  const priority = await care.create(reception, { ...input, requestId: uuid(), priority: "priority" });
  assert.equal(standard.priorityGroup, null);
  assert.equal(priority.priority, "priority");
  const saved = await directory.saveUnit(admin, { name: "Unidade A", priorityGroups: [" Gestantes ", "Pessoas idosas"] }, unitId);
  assert.deepEqual(saved.priorityGroups, ["Gestantes", "Pessoas idosas"]);
  const grouped = await care.create(reception, { ...input, requestId: uuid(), priority: "standard", priorityGroup: "Gestantes" });
  assert.equal(grouped.priority, "priority");
  assert.equal(grouped.priorityGroup, "Gestantes");
  for (const group of ["Outro grupo", "Não cadastrado"]) {
    await assert.rejects(() => care.create(reception, { ...input, requestId: uuid(), priorityGroup: group }), (error: unknown) => error instanceof AppError && error.status === 400);
  }
  const oldGroupTime = "2026-12-11T11:00:00Z";
  const newGroupTime = "2026-12-11T12:00:00Z";
  const queue = [standard, { ...grouped, createdAt: newGroupTime }, { ...priority, createdAt: oldGroupTime }].sort(compareQueue);
  assert.deepEqual(queue.map((row) => row.id), [priority.id, grouped.id, standard.id]);
  await directory.saveUnit(admin, { name: "Unidade A", priorityGroups: [] }, unitId);
  await assert.rejects(() => care.create(reception, { ...input, requestId: uuid(), priorityGroup: "Gestantes" }));
  assert.equal((await care.create(reception, { ...input, requestId: uuid(), priority: "priority" })).priorityGroup, null);
  assert.equal((await care.detail(reception, grouped.id)).appointment.priorityGroup, "Gestantes");
  assert.deepEqual(tables.units![1]!.priorityGroups, ["Outro grupo"]);
});

test("unit group validation rejects duplicate names and empty or oversized groups", () => {
  assert.deepEqual(unitSchema.parse({ name: "Unidade" }).priorityGroups, []);
  for (const priorityGroups of [["Gestantes", "gestantes"], ["  "], ["a".repeat(81)], Array.from({ length: 21 }, (_, index) => `Grupo ${index}`)]) {
    assert.equal(unitSchema.safeParse({ name: "Unidade", priorityGroups }).success, false);
  }
});
