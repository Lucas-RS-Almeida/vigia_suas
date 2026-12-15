import { randomBytes } from "node:crypto";
import { v4 as uuid } from "uuid";
import { callSchema, noShowSchema, compareQueue, municipalityAccess, todayInBrazil,
  type Appointment, type Service, type PublicUser, type WaitingBoard, type BoardCall } from "@vigia/contracts";
import type { Store } from "../ports/store.js";
import type { Realtime } from "../ports/security.js";
import { AccessPolicy } from "./access-policy.js";
import { invariant } from "../../domain/errors.js";

export class QueueService {
  constructor(private store: Store, private realtime: Realtime) {}
  async callHistory(actor: PublicUser) {
    invariant(actor.role === "attendant", 403, "Apenas atendentes podem consultar o painel de chamadas.");
    const calls = (await this.store.find("queueCalls", { calledBy: actor.id }))
      .sort((a, b) => b.calledAt.localeCompare(a.calledAt)).slice(0, 100);
    const [services, specialists] = await Promise.all([
      Promise.all([...new Set(calls.map((call) => call.serviceId).filter((id): id is string => !!id))].map((id) => this.store.get("services", id))),
      Promise.all([...new Set(calls.map((call) => call.specialistId).filter((id): id is string => !!id))].map((id) => this.store.get("users", id))),
    ]);
    const specialties = await Promise.all([...new Set([...calls.map((call) => call.specialtyId), ...specialists.map((user) => user?.specialtyId)].filter((id): id is string => !!id))].map((id) => this.store.get("specialties", id)));
    return calls.map((call) => ({
      id: call.id,
      appointmentId: call.appointmentId,
      ticket: call.ticket,
      serviceId: call.serviceId,
      specialistId: call.specialistId,
      serviceName: services.find((service) => service?.id === call.serviceId)?.name ?? specialties.find((specialty) => specialty?.id === call.specialtyId)?.name ?? specialties.find((specialty) => specialty?.id === specialists.find((user) => user?.id === call.specialistId)?.specialtyId)?.name ?? specialists.find((user) => user?.id === call.specialistId)?.specialty ?? "Atendimento",
      destination: call.destination,
      calledAt: call.calledAt,
      result: call.result,
    }));
  }
  private requireAttendant(actor: PublicUser) {
    invariant(actor.role === "attendant", 403, "Apenas atendentes podem chamar senhas.");
  }
  private async unitAccess(actor: PublicUser, unitId: string) {
    const policy = new AccessPolicy(this.store);
    policy.reception(actor);
    const unit = await this.store.get("units", unitId);
    invariant(unit?.active, 404, "Unidade indisponível.");
    policy.municipality(actor, unit.municipalityId);
    invariant(actor.role !== "receptionist" || actor.unitId === unit.id, 403, "Painel de outra unidade.");
    return unit;
  }
  async link(actor: PublicUser, unitId: string, rotate = false) {
    await this.unitAccess(actor, unitId);
    if (rotate) new AccessPolicy(this.store).manager(actor);
    const unit = await this.store.transaction(async (tx) => {
      const unit = await tx.get("units", unitId, true);
      invariant(unit, 404, "Unidade não encontrada.");
      return unit.waitingKey && !rotate ? unit : tx.update("units", unitId, { waitingKey: randomBytes(32).toString("hex") });
    });
    this.realtime.unitChanged?.(unitId);
    return { path: `/espera/${unit.waitingKey}` };
  }
  async boardUnit(key: string) {
    invariant(/^[a-f0-9]{64}$/.test(key), 404, "Painel de espera indisponível.");
    const unit = (await this.store.find("units", { waitingKey: key }))[0];
    invariant(unit?.active, 404, "Painel de espera indisponível.");
    const municipality = await this.store.get("municipalities", unit.municipalityId);
    invariant(municipality && municipalityAccess(municipality) === "active", 403, "Painel temporariamente indisponível.");
    return { unit, municipality };
  }
  async board(key: string): Promise<WaitingBoard> {
    const { unit, municipality } = await this.boardUnit(key);
    const services = await this.store.find("services", { unitId: unit.id });
    const specialists = (await this.store.find("users", { unitId: unit.id, active: true })).filter((u) => u.role === "attendant");
    const specialties = await this.store.find("specialties", { unitId: unit.id });
    const appointments = await this.store.find("appointments", { unitId: unit.id });
    const today = todayInBrazil();
    const calls = (await this.store.find("queueCalls", { unitId: unit.id }))
      .filter((c) => c.result === "called" || todayInBrazil(new Date(c.calledAt)) === today)
      .sort((a, b) => b.calledAt.localeCompare(a.calledAt) || b.id.localeCompare(a.id));
    const safeCall = (call: typeof calls[number]): BoardCall => ({
      id: call.id, ticket: call.ticket, serviceName: services.find((s) => s.id === call.serviceId)?.name ?? specialties.find((specialty) => specialty.id === call.specialtyId)?.name ?? specialties.find((specialty) => specialty.id === specialists.find((s) => s.id === call.specialistId)?.specialtyId)?.name ?? specialists.find((s) => s.id === call.specialistId)?.specialty ?? "Atendimento",
      destination: call.destination, calledAt: call.calledAt, result: call.result,
    });
    const positions = new Map<string, number>();
    return {
      unit: { id: unit.id, name: unit.name, municipality: `${municipality.name} · ${municipality.state}` },
      updatedAt: new Date().toISOString(),
      current: calls.filter((c) => c.result === "called").slice(0, 20).map(safeCall),
      history: calls.filter((c) => c.result !== "called").slice(0, 30).map(safeCall),
      queue: appointments.filter((a) => a.status === "waiting").sort(compareQueue).map((a) => {
        const queueId = a.specialistId ?? a.serviceId ?? "unassigned";
        const position = (positions.get(queueId) ?? 0) + 1;
        positions.set(queueId, position);
        return { ticket: a.ticket, serviceId: a.serviceId, specialistId: a.specialistId,
          serviceName: services.find((s) => s.id === a.serviceId)?.name ?? specialties.find((specialty) => specialty.id === specialists.find((s) => s.id === a.specialistId)?.specialtyId)?.name ?? specialists.find((s) => s.id === a.specialistId)?.specialty ?? "Atendimento", position, priority: a.priority };
      }),
    };
  }
  private async service(tx: Store, actor: PublicUser, serviceId: string) {
    new AccessPolicy(tx).professional(actor);
    const service = await tx.get("services", serviceId, true);
    invariant(service?.active, 404, "Serviço indisponível.");
    if (service.specialtyId) invariant((await tx.get("specialties", service.specialtyId))?.active, 404, "Especialidade indisponível.");
    new AccessPolicy(tx).service(actor, service);
    invariant((await tx.get("units", service.unitId))?.active, 400, "Unidade indisponível.");
    return service;
  }
  private async recordCall(tx: Store, actor: PublicUser, item: Appointment, service: Service | null, destination: string) {
    new AccessPolicy(tx).appointment(actor, item);
    invariant(["waiting", "called", "no_show"].includes(item.status), 409, "Esta ficha não está disponível para chamada.");
    invariant(item.status !== "called" || item.assignedTo === actor.id || actor.role !== "attendant", 409, "A senha está sendo chamada por outro profissional.");
    if (item.specialtyId) invariant(item.specialtyId === actor.specialtyId && item.unitId === actor.unitId, 403, "Esta senha pertence a outra especialidade.");
    else if (item.specialistId) invariant(item.specialistId === actor.id, 403, "Esta senha pertence à fila de outro atendente.");
    const outstanding = (await tx.find("appointments", { assignedTo: actor.id, status: "called" }));
    invariant(!outstanding.some((a) => a.id !== item.id), 409, "Confirme a chegada ou registre o não comparecimento da senha anterior.");
    const at = new Date().toISOString();
    const specialist = item.specialistId ? await tx.get("users", item.specialistId) : null;
    const specialty = specialist?.specialtyId ? await tx.get("specialties", specialist.specialtyId) : null;
    const callDestination = actor.room?.trim() || specialist?.room?.trim() || specialty?.rooms[0]?.trim() || service?.room?.trim() || destination;
    for (const call of await tx.find("queueCalls", { appointmentId: item.id, result: "called" }))
      await tx.update("queueCalls", call.id, { result: "recalled", closedAt: at });
    await tx.insert("queueCalls", {
      id: uuid(), appointmentId: item.id, unitId: item.unitId, serviceId: item.serviceId, specialtyId: item.specialtyId ?? null, specialistId: item.specialistId ?? null,
      ticket: item.ticket, destination: callDestination, calledBy: actor.id, calledAt: at, closedAt: null, result: "called",
    });
    await tx.insert("events", { id: uuid(), municipalityId: item.municipalityId, caseId: item.caseId,
      appointmentId: item.id, actorId: actor.id, title: "Senha chamada", detail: `Senha S-${item.ticket.toString().padStart(3, "0")} · ${callDestination}`, createdAt: at });
    return tx.update("appointments", item.id, { status: "called", assignedTo: actor.id });
  }
  private async next(tx: Store, actor: PublicUser, service: Service, destination: string) {
    const candidates = (await tx.find("appointments", { serviceId: service.id, status: "waiting" })).sort(compareQueue);
    for (const candidate of candidates) {
      const item = await tx.get("appointments", candidate.id, true);
      if (item?.status !== "waiting") continue;
      return this.recordCall(tx, actor, item, service, destination);
    }
    return null;
  }
  private async nextForSpecialist(tx: Store, actor: PublicUser, destination: string) {
    const attendants = actor.specialtyId ? await tx.find("users", { unitId: actor.unitId, specialtyId: actor.specialtyId, active: true }) : [];
    const attendantIds = new Set(attendants.filter((person) => person.role === "attendant").map((person) => person.id));
    const candidates = (await tx.find("appointments", { status: "waiting" })).filter((item) =>
      item.unitId === actor.unitId && (actor.specialtyId
        ? item.specialtyId === actor.specialtyId || (!item.specialtyId && !!item.specialistId && attendantIds.has(item.specialistId))
        : item.specialistId === actor.id),
    ).sort(compareQueue);
    for (const candidate of candidates) {
      const item = await tx.get("appointments", candidate.id, true);
      if (item?.status !== "waiting") continue;
      const service = item.serviceId ? await tx.get("services", item.serviceId) : null;
      return this.recordCall(tx, actor, item, service ?? null, destination);
    }
    return null;
  }
  private async publish(unitId: string, called?: Appointment | null) {
    const unit = await this.store.get("units", unitId);
    if (!unit) return;
    const users = await this.store.find("users", { active: true });
    if (called?.status === "called" && called.assignedTo) {
      const recipients = users.filter((u) => u.role === "master" || (u.municipalityId === unit.municipalityId && (u.role === "admin" || u.unitId === unitId))).map((u) => u.id);
      this.realtime.appointmentCalled?.({ id: called.id, status: "called", assignedTo: called.assignedTo }, recipients);
    }
    this.realtime.changed(users.filter((u) => u.role === "master" || u.municipalityId === unit.municipalityId).map((u) => u.id));
    this.realtime.unitChanged?.(unitId);
  }
  async call(actor: PublicUser, id: string, input: unknown) {
    this.requireAttendant(actor);
    const data = callSchema.parse(input ?? {});
    const previous = await this.store.get("appointments", id);
    invariant(previous, 404, "Atendimento não encontrado.");
    const result = await this.store.transaction(async (tx) => {
      const service = previous.serviceId ? await this.service(tx, actor, previous.serviceId) : null;
      const item = await tx.get("appointments", id, true);
      invariant(item, 404, "Atendimento não encontrado.");
      return this.recordCall(tx, actor, item, service, data.destination);
    });
    await this.publish(result.unitId, result);
    return result;
  }
  async callNext(actor: PublicUser, serviceId: string, input: unknown) {
    this.requireAttendant(actor);
    const data = callSchema.parse(input ?? {});
    const result = await this.store.transaction(async (tx) => {
      const service = await this.service(tx, actor, serviceId);
      return { unitId: service.unitId, item: await this.next(tx, actor, service, data.destination) };
    });
    await this.publish(result.unitId, result.item);
    return result.item;
  }
  async callNextForSpecialist(actor: PublicUser, input: unknown) {
    this.requireAttendant(actor);
    invariant(actor.unitId, 403, "Atendente sem unidade vinculada.");
    const data = callSchema.parse(input ?? {});
    const unit = await this.store.get("units", actor.unitId);
    invariant(unit?.active, 403, "A unidade do atendente está indisponível.");
    if (actor.specialtyId) {
      const specialty = await this.store.get("specialties", actor.specialtyId);
      invariant(specialty?.active && specialty.unitId === actor.unitId, 403, "A especialidade do atendente está indisponível.");
      invariant(actor.room && specialty.rooms.includes(actor.room), 403, "O atendente precisa estar vinculado a uma sala da especialidade.");
    }
    const result = await this.store.transaction(async (tx) => ({
      unitId: actor.unitId!, item: await this.nextForSpecialist(tx, actor, data.destination),
    }));
    await this.publish(result.unitId, result.item);
    return result.item;
  }
  async noShow(actor: PublicUser, id: string, input: unknown) {
    this.requireAttendant(actor);
    const data = noShowSchema.parse(input ?? {});
    const previous = await this.store.get("appointments", id);
    invariant(previous, 404, "Atendimento não encontrado.");
    const result = await this.store.transaction(async (tx) => {
      const service = previous.serviceId ? await this.service(tx, actor, previous.serviceId) : null;
      new AccessPolicy(tx).appointment(actor, previous);
      const item = await tx.get("appointments", id, true);
      invariant(item?.status === "called", 409, "Somente uma senha chamada pode ser marcada como não compareceu.");
      invariant(item.assignedTo === actor.id || actor.role !== "attendant", 403, "A chamada pertence a outro profissional.");
      const at = new Date().toISOString();
      for (const call of await tx.find("queueCalls", { appointmentId: id, result: "called" }))
        await tx.update("queueCalls", call.id, { result: "missed", closedAt: at });
      const missed = await tx.update("appointments", id, { status: "no_show", assignedTo: null });
      await tx.insert("events", { id: uuid(), municipalityId: item.municipalityId, caseId: item.caseId,
        appointmentId: id, actorId: actor.id, title: "Não compareceu à chamada", detail: "Ficha mantida no histórico para nova chamada.", createdAt: at });
      return { missed, next: data.callNext ? (previous.specialtyId || previous.specialistId ? await this.nextForSpecialist(tx, actor, data.destination) : service ? await this.next(tx, actor, service, data.destination) : null) : null };
    });
    await this.publish(result.missed.unitId, result.next);
    return result;
  }
}
