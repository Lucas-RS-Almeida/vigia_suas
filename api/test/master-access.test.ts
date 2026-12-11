import { test } from "node:test";
import assert from "node:assert/strict";
import { canCreateAppointment, canProvideCare, type PublicUser, type Appointment } from "@vigia/contracts";
import { CareService } from "../src/application/use-cases/care-service.js";
import { QueueService } from "../src/application/use-cases/queue-service.js";
import { ReportService } from "../src/application/use-cases/report-service.js";
import type { Store } from "../src/application/ports/store.js";
import { AppError } from "../src/domain/errors.js";

const master: PublicUser = {
  id: "11111111-1111-4111-8111-111111111111", role: "master", name: "Master",
  email: "master@test.local", municipalityId: null, adminId: null, active: true, assignments: [],
};
const realtime = { changed() {}, revoke() {} };

test("master cannot operate care, queue or notifications even through direct service calls", async () => {
  const store = new Proxy({} as Store, { get() { throw new Error("Forbidden action reached storage"); } });
  const care = new CareService(store, realtime);
  const queue = new QueueService(store, realtime);
  assert.equal(canCreateAppointment(master.role), false);
  assert.equal(canProvideCare(master.role), false);
  const forbidden = [
    () => care.create(master, {}),
    () => care.start(master, "appointment"),
    () => care.finish(master, "appointment", {}),
    () => care.accept(master, "referral"),
    () => care.notifications(master),
    () => care.readAllNotifications(master),
    () => care.readNotification(master, "notification"),
    () => queue.call(master, "appointment", {}),
    () => queue.callNext(master, "service", {}),
    () => queue.callNextForSpecialist(master, {}),
    () => queue.noShow(master, "appointment", {}),
  ];
  for (const action of forbidden)
    await assert.rejects(action, (error: unknown) => error instanceof AppError && error.status === 403);
});

test("mark all notifications respects recipient, unit, profile and previous read timestamps", async () => {
  const actor = { ...master, role: "receptionist" as const, unitId: "unit-a" };
  const records = [
    ...Array.from({ length: 205 }, (_, index) => ({ id: `own-${index}`, userId: actor.id, unitId: "unit-a", title: "Novo atendimento", readAt: null as string | null })),
    { id: "other-user", userId: "another-user", unitId: "unit-a", title: "Novo atendimento", readAt: null },
    { id: "other-unit", userId: actor.id, unitId: "unit-b", title: "Novo atendimento", readAt: null },
    { id: "already-read", userId: actor.id, unitId: "unit-a", title: "Novo atendimento", readAt: "2026-12-01T12:00:00Z" },
  ];
  const events: string[][] = [];
  const fake = {
    async find(_kind: string, filters: { userId: string; readAt: null }) {
      return records.filter((item) => item.userId === filters.userId && item.readAt === filters.readAt);
    },
    async update(_kind: string, id: string, changes: { readAt: string }) { Object.assign(records.find((item) => item.id === id)!, changes); },
    async transaction<T>(operation: (store: Store) => Promise<T>) { return operation(fake as unknown as Store); },
  };
  const care = new CareService(fake as unknown as Store, { changed(ids) { events.push(ids); }, revoke() {} });
  const result = await care.readAllNotifications(actor);
  assert.equal(result.ids.length, 205);
  assert.ok(records.slice(0, 205).every((item) => item.readAt === result.readAt));
  assert.equal(records.find((item) => item.id === "other-user")!.readAt, null);
  assert.equal(records.find((item) => item.id === "other-unit")!.readAt, null);
  assert.equal(records.find((item) => item.id === "already-read")!.readAt, "2026-12-01T12:00:00Z");
  assert.deepEqual(events, [[actor.id]]);
  assert.equal((await care.readAllNotifications(actor)).ids.length, 0);
  await assert.rejects(() => care.readAllNotifications({ ...actor, role: "coordinator" }), (error: unknown) => error instanceof AppError && error.status === 403);
  records.push({ id: "started", userId: actor.id, unitId: "unit-a", title: "Atendimento iniciado", readAt: null });
  const staff = await care.readAllNotifications({ ...actor, role: "attendant" });
  assert.ok(!staff.ids.includes("started"));
});

test("master report municipality filter scopes totals, referrals, units and outcomes", async () => {
  const cities = ["22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"];
  const appointments = cities.map((municipalityId, index) => ({
    id: `appointment-${index}`, municipalityId, unitId: `unit-${index}`,
    createdAt: "2026-12-08T12:00:00Z", status: "completed", outcome: "resolved", demand: `Demand ${index}`,
  })) as Appointment[];
  const units = cities.map((municipalityId, index) => ({ id: `unit-${index}`, municipalityId, name: `Unit ${index}` }));
  const referrals = appointments.map((item) => ({ appointmentId: item.id }));
  const store = { async find(kind: string, filters: Record<string, unknown> = {}) {
    if (kind === "appointments") return appointments;
    if (kind === "referrals") return referrals;
    if (kind === "units") return units.filter((unit) => !filters.municipalityId || unit.municipalityId === filters.municipalityId);
    throw new Error(`Unexpected collection: ${kind}`);
  } } as unknown as Store;
  const reports = new ReportService(store, new CareService(store, realtime));
  assert.equal((await reports.generate(master, {})).total, 2);
  for (const [index, municipalityId] of cities.entries()) {
    const report = await reports.generate(master, { municipalityId });
    assert.equal(report.total, 1);
    assert.equal(report.withResult, 1);
    assert.equal(report.referrals, 1);
    assert.deepEqual(report.units.map((unit) => unit.name), [`Unit ${index}`]);
    assert.deepEqual(report.demands, [{ name: `Demand ${index}`, total: 1 }]);
    assert.equal(report.outcomes.reduce((total, item) => total + item.total, 0), 1);
  }
});
