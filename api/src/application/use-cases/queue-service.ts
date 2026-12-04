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
    const assignments = await this.store.find("assignments", { userId: actor.id });
    const services = await Promise.all(assignments.map((a) => this.store.get("services", a.serviceId)));
    const validServices = services.filter((s) => s?.active);
    const calls = (await Promise.all(validServices.map((s) => this.store.find("queueCalls", { serviceId: s!.id }))))
      .flat()
      .sort((a, b) => b.calledAt.localeCompare(a.calledAt))
      .slice(0, 100);
    return calls.map((call) => ({
      id: call.id,
      appointmentId: call.appointmentId,
      ticket: call.ticket,
      serviceId: call.serviceId,
      serviceName: validServices.find((s) => s!.id === call.serviceId)?.name ?? "Atendimento",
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
    const appointments = await this.store.find("appointments", { unitId: unit.id });
    const today = todayInBrazil();
    const calls = (await this.store.find("queueCalls", { unitId: unit.id }))
      .filter((c) => c.result === "called" || todayInBrazil(new Date(c.calledAt)) === today)
      .sort((a, b) => b.calledAt.localeCompare(a.calledAt) || b.id.localeCompare(a.id));
    const safeCall = (call: typeof calls[number]): BoardCall => ({
      id: call.id, ticket: call.ticket, serviceName: services.find((s) => s.id === call.serviceId)?.name ?? "Atendimento",
      destination: call.destination, calledAt: call.calledAt, result: call.result,
    });
    const positions = new Map<string, number>();
    return {
      unit: { id: unit.id, name: unit.name, municipality: `${municipality.name} · ${municipality.state}` },
      updatedAt: new Date().toISOString(),
      current: calls.filter((c) => c.result === "called").slice(0, 20).map(safeCall),
      history: calls.filter((c) => c.result !== "called").slice(0, 30).map(safeCall),
      queue: appointments.filter((a) => a.status === "waiting").sort(compareQueue).map((a) => {
        const position = (positions.get(a.serviceId) ?? 0) + 1;
        positions.set(a.serviceId, position);
        return { ticket: a.ticket, serviceId: a.serviceId,
          serviceName: services.find((s) => s.id === a.serviceId)?.name ?? "Atendimento", position, priority: a.priority };
      }),
    };
  }
  private async service(tx: Store, actor: PublicUser, serviceId: string) {
    new AccessPolicy(tx).professional(actor);
    const service = await tx.get("services", serviceId, true);
    invariant(service?.active, 404, "Serviço indisponível.");
    new AccessPolicy(tx).service(actor, service);
    invariant((await tx.get("units", service.unitId))?.active, 400, "Unidade indisponível.");
    return service;
  }
  private async recordCall(tx: Store, actor: PublicUser, item: Appointment, service: Service, destination: string) {
    invariant(["waiting", "called", "no_show"].includes(item.status), 409, "Esta ficha não está disponível para chamada.");
    invariant(item.status !== "called" || item.assignedTo === actor.id || actor.role !== "attendant", 409, "A senha está sendo chamada por outro profissional.");
    const outstanding = await tx.find("appointments", { serviceId: item.serviceId, assignedTo: actor.id, status: "called" });
    invariant(!outstanding.some((a) => a.id !== item.id), 409, "Confirme a chegada ou registre o não comparecimento da senha anterior.");
    const at = new Date().toISOString();
    const callDestination = service.room?.trim() || destination;
    for (const call of await tx.find("queueCalls", { appointmentId: item.id, result: "called" }))
      await tx.update("queueCalls", call.id, { result: "recalled", closedAt: at });
    await tx.insert("queueCalls", {
      id: uuid(), appointmentId: item.id, unitId: item.unitId, serviceId: item.serviceId,
      ticket: item.ticket, destination: callDestination, calledBy: actor.id, calledAt: at, closedAt: null, result: "called",
    });
    await tx.insert("events", { id: uuid(), municipalityId: item.municipalityId, caseId: item.caseId,
      appointmentId: item.id, actorId: actor.id, title: "Senha chamada", detail: `Senha S-${item.ticket.toString().padStart(3, "0")} · ${callDestination}`, createdAt: at });
    return tx.update("appointments", item.id, { status: "called", assignedTo: actor.id });
  }
  private async next(tx: Store, actor: PublicUser, service: Service, destination: string) {
    const candidates = (await tx.find("appointments", { serviceId: service.id, status: "waiting" })).sort(compareQueue);
    if (!candidates[0]) return null;
    const item = await tx.get("appointments", candidates[0].id, true);
    invariant(item?.status === "waiting", 409, "A fila foi atualizada. Tente novamente.");
    return this.recordCall(tx, actor, item, service, destination);
  }
  private async publish(unitId: string) {
    const unit = await this.store.get("units", unitId);
    if (!unit) return;
    const users = await this.store.find("users", { active: true });
    this.realtime.changed(users.filter((u) => u.role === "master" || u.municipalityId === unit.municipalityId).map((u) => u.id));
    this.realtime.unitChanged?.(unitId);
  }
  async call(actor: PublicUser, id: string, input: unknown) {
    this.requireAttendant(actor);
    const data = callSchema.parse(input ?? {});
    const previous = await this.store.get("appointments", id);
    invariant(previous, 404, "Atendimento não encontrado.");
    const result = await this.store.transaction(async (tx) => {
      const service = await this.service(tx, actor, previous.serviceId);
      const item = await tx.get("appointments", id, true);
      invariant(item, 404, "Atendimento não encontrado.");
      return this.recordCall(tx, actor, item, service, data.destination);
    });
    await this.publish(result.unitId);
    return result;
  }
  async callNext(actor: PublicUser, serviceId: string, input: unknown) {
    this.requireAttendant(actor);
    const data = callSchema.parse(input ?? {});
    const result = await this.store.transaction(async (tx) => {
      const service = await this.service(tx, actor, serviceId);
      return { unitId: service.unitId, item: await this.next(tx, actor, service, data.destination) };
    });
    await this.publish(result.unitId);
    return result.item;
  }
  async noShow(actor: PublicUser, id: string, input: unknown) {
    this.requireAttendant(actor);
    const data = noShowSchema.parse(input ?? {});
    const previous = await this.store.get("appointments", id);
    invariant(previous, 404, "Atendimento não encontrado.");
    const result = await this.store.transaction(async (tx) => {
      const service = await this.service(tx, actor, previous.serviceId);
      const item = await tx.get("appointments", id, true);
      invariant(item?.status === "called", 409, "Somente uma senha chamada pode ser marcada como não compareceu.");
      invariant(item.assignedTo === actor.id || actor.role !== "attendant", 403, "A chamada pertence a outro profissional.");
      const at = new Date().toISOString();
      for (const call of await tx.find("queueCalls", { appointmentId: id, result: "called" }))
        await tx.update("queueCalls", call.id, { result: "missed", closedAt: at });
      const missed = await tx.update("appointments", id, { status: "no_show", assignedTo: null });
      await tx.insert("events", { id: uuid(), municipalityId: item.municipalityId, caseId: item.caseId,
        appointmentId: id, actorId: actor.id, title: "Não compareceu à chamada", detail: "Ficha mantida no histórico para nova chamada.", createdAt: at });
      return { missed, next: data.callNext ? await this.next(tx, actor, service, data.destination) : null };
    });
    await this.publish(result.missed.unitId);
    return result;
  }
}
