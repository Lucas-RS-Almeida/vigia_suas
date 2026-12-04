import { v4 as uuid } from "uuid";
import {
  appointmentSchema,
  resultSchema,
  type PublicUser,
  type Appointment,
  type Service,
} from "@vigia/contracts";
import type { Store } from "../ports/store.js";
import type { Realtime } from "../ports/security.js";
import { AccessPolicy } from "./access-policy.js";
import { invariant } from "../../domain/errors.js";

const now = () => new Date().toISOString();
export class CareService {
  constructor(
    private store: Store,
    private realtime: Realtime,
  ) {}
  private async activeService(
    tx: Store,
    actor: PublicUser,
    id: string,
    requireAssignment = true,
  ) {
    const service = await tx.get("services", id);
    invariant(service?.active, 400, "Serviço indisponível.");
    const unit = await tx.get("units", service.unitId);
    invariant(unit?.active, 400, "Unidade indisponível.");
    const policy = new AccessPolicy(tx);
    if (requireAssignment) policy.service(actor, service);
    else policy.municipality(actor, service.municipalityId);
    return service;
  }
  private async audience(tx: Store, service: Service) {
    const users = await tx.find("users", {
      municipalityId: service.municipalityId,
      active: true,
    });
    const assignments = await tx.find("assignments", { serviceId: service.id });
    const masters = await tx.find("users", { role: "master", active: true });
    return [
      ...masters.map((u) => u.id),
      ...users
        .filter(
          (u) =>
            u.role === "admin" ||
            (u.role === "receptionist" && u.unitId === service.unitId) ||
            (u.role === "attendant" && assignments.some(
              (a) => a.userId === u.id && a.unitId === service.unitId,
            )),
        )
        .map((u) => u.id),
    ];
  }
  private async notify(
    tx: Store,
    service: Service,
    title: string,
    message: string,
    appointmentId: string | null,
    recipients?: string[],
  ) {
    const audience = recipients ?? await this.audience(tx, service);
    const notifications: { id: string; userId: string }[] = [];
    for (const userId of audience) {
      const notification = await tx.insert("notifications", {
        unitId: service.unitId,
        id: uuid(),
        userId,
        municipalityId: service.municipalityId,
        title,
        message,
        appointmentId,
        readAt: null,
        createdAt: now(),
      });
      notifications.push({ id: notification.id, userId });
    }
    return { audience, notifications };
  }
  private async event(
    tx: Store,
    item: Appointment,
    actor: PublicUser,
    title: string,
    detail: string,
  ) {
    await tx.insert("events", {
      id: uuid(),
      municipalityId: item.municipalityId,
      caseId: item.caseId,
      appointmentId: item.id,
      actorId: actor.id,
      title,
      detail,
      createdAt: now(),
    });
  }
  async list(actor: PublicUser) {
    const data = await this.store.find(
      "appointments",
      actor.role === "master" ? {} : { municipalityId: actor.municipalityId! },
    );
    const policy = new AccessPolicy(this.store);
    return data
      .filter((a) => policy.visible(actor, a))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async detail(actor: PublicUser, id: string) {
    const item = await this.store.get("appointments", id);
    invariant(item, 404, "Atendimento não encontrado.");
    new AccessPolicy(this.store).appointment(actor, item);
    const events = await this.store.find("events", { caseId: item.caseId });
    const referrals = await this.store.find("referrals", {
      appointmentId: item.id,
    });
    return {
      appointment: item,
      events: events.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      referrals,
    };
  }
  async create(actor: PublicUser, input: unknown) {
    new AccessPolicy(this.store).reception(actor);
    const data = appointmentSchema.parse(input);
    const result = await this.store.transaction(async (tx) => {
      await tx.get("users", actor.id, true);
      const existing = (
        await tx.find("appointments", {
          createdBy: actor.id,
          requestId: data.requestId,
        })
      )[0];
      if (existing) {
        new AccessPolicy(tx).appointment(actor, existing);
        return { item: existing, audience: [] as string[], notifications: [] };
      }
      const service = await this.activeService(tx, actor, data.serviceId);
      invariant(
        service.unitId === data.unitId,
        400,
        "O serviço pertence a outra unidade.",
      );
      const ticket = await tx.nextTicket(service.municipalityId);
      const { requestId, citizenName, cpf, demand, description, priority } =
        data;
      const item = await tx.insert("appointments", {
        id: uuid(),
        caseId: uuid(),
        requestId,
        protocol: `AT-${new Date().getFullYear()}-${ticket.toString().padStart(6, "0")}`,
        ticket,
        municipalityId: service.municipalityId,
        citizenName,
        cpf,
        demand,
        description,
        priority,
        unitId: service.unitId,
        serviceId: service.id,
        status: "waiting",
        assignedTo: null,
        createdBy: actor.id,
        outcome: null,
        notes: null,
        createdAt: now(),
        startedAt: null,
        closedAt: null,
      });
      await this.event(
        tx,
        item,
        actor,
        "Atendimento registrado",
        `Entrada na fila de ${service.name}.`,
      );
      return {
        item,
        ...(await this.notify(
          tx,
          service,
          "Novo atendimento na fila",
          `Senha ${ticket} · ${service.name}`,
          item.id,
        )),
      };
    });
    this.realtime.changed(result.audience);
    this.realtime.notificationCreated?.(result.notifications);
    this.realtime.unitChanged?.(result.item.unitId);
    return result.item;
  }
  async start(actor: PublicUser, id: string) {
    new AccessPolicy(this.store).professional(actor);
    const result = await this.store.transaction(async (tx) => {
      const item = await tx.get("appointments", id, true);
      invariant(item, 404, "Atendimento não encontrado.");
      new AccessPolicy(tx).appointment(actor, item);
      const service = await this.activeService(tx, actor, item.serviceId);
      if (item.status === "in_progress" && item.assignedTo === actor.id)
        return { item, audience: [] as string[], notifications: [] };
      invariant(
        item.status === "waiting" || item.status === "called",
        409,
        "Este atendimento já foi assumido ou encerrado.",
      );
      invariant(item.status !== "called" || item.assignedTo === actor.id || actor.role !== "attendant", 403, "Esta senha foi chamada por outro profissional.");
      const updated = await tx.update("appointments", id, {
        status: "in_progress",
        assignedTo: actor.id,
        startedAt: now(),
      });
      for (const call of await tx.find("queueCalls", { appointmentId: id, result: "called" }))
        await tx.update("queueCalls", call.id, { result: "arrived", closedAt: now() });
      await this.event(
        tx,
        updated,
        actor,
        "Atendimento iniciado",
        `Responsável: ${actor.name}.`,
      );
      const recipients = (await tx.find("users", { municipalityId: item.municipalityId, active: true }))
        .filter((u) => u.role === "admin" || (u.role === "receptionist" && u.unitId === item.unitId))
        .map((u) => u.id);
      return {
        item: updated,
        ...(await this.notify(
          tx,
          service,
          "Atendimento iniciado",
          `Senha ${item.ticket} · ${actor.name}`,
          item.id,
          recipients,
        )),
        // Everyone in the service still needs the queue state, without an attendant alert.
        audience: await this.audience(tx, service),
      };
    });
    this.realtime.changed(result.audience);
    this.realtime.notificationCreated?.(result.notifications);
    this.realtime.unitChanged?.(result.item.unitId);
    return result.item;
  }
  async finish(actor: PublicUser, id: string, input: unknown) {
    new AccessPolicy(this.store).professional(actor);
    const data = resultSchema.parse(input);
    const result = await this.store.transaction(async (tx) => {
      const item = await tx.get("appointments", id, true);
      invariant(item, 404, "Atendimento não encontrado.");
      new AccessPolicy(tx).appointment(actor, item);
      invariant(
        item.status === "in_progress",
        409,
        "O atendimento precisa estar em andamento.",
      );
      invariant(
        actor.role !== "attendant" || item.assignedTo === actor.id,
        403,
        "Somente o profissional responsável pode concluir.",
      );
      let destination: Service | undefined;
      if (data.action === "refer") {
        destination = await this.activeService(
          tx,
          actor,
          data.destinationServiceId!,
          false,
        );
        invariant(
          destination.municipalityId === item.municipalityId &&
            destination.unitId !== item.unitId,
          400,
          "Selecione um serviço de outra unidade do mesmo município.",
        );
      }
      const updated = await tx.update("appointments", id, {
        status: destination ? "referred" : "completed",
        outcome: data.outcome,
        notes: data.notes,
        closedAt: now(),
      });
      await this.event(tx, updated, actor, "Resultado registrado", data.notes);
      const origin = await tx.get("services", item.serviceId);
      let audience = origin ? await this.audience(tx, origin) : [];
      let notifications: { id: string; userId: string }[] = [];
      if (destination) {
        await tx.insert("referrals", {
          id: uuid(),
          municipalityId: item.municipalityId,
          appointmentId: id,
          destinationServiceId: destination.id,
          reason: data.referralReason!,
          status: "pending",
          acceptedBy: null,
          nextAppointmentId: null,
          createdAt: now(),
          acceptedAt: null,
        });
        await this.event(
          tx,
          updated,
          actor,
          "Encaminhamento enviado",
          `${destination.name}. ${data.referralReason}`,
        );
        const notification = await this.notify(
            tx,
            destination,
            "Encaminhamento recebido",
            `${item.protocol} · ${destination.name}`,
            null,
          );
        audience = [...audience, ...notification.audience];
        notifications = notification.notifications;
      }
      return { item: updated, audience, notifications };
    });
    this.realtime.changed(result.audience);
    this.realtime.notificationCreated?.(result.notifications);
    this.realtime.unitChanged?.(result.item.unitId);
    return result.item;
  }
  async referrals(actor: PublicUser) {
    const referrals = await this.store.find(
      "referrals",
      actor.role === "master" ? {} : { municipalityId: actor.municipalityId! },
    );
    const appointments = await this.list(actor);
    const allowed = new Set(appointments.map((a) => a.id));
    return (
      await Promise.all(
        referrals.map(async (referral) => {
          const service = await this.store.get(
            "services",
            referral.destinationServiceId,
          );
          const canReceive =
            actor.role !== "receptionist" &&
            service &&
            (actor.role !== "attendant" ||
              actor.assignments.some(
                (a) =>
                  a.serviceId === service.id && a.unitId === service.unitId,
              ));
          const receptionDestination = actor.role === "receptionist" && service?.unitId === actor.unitId;
          if (!allowed.has(referral.appointmentId) && !canReceive && !receptionDestination) return null;
          const appointment = await this.store.get(
            "appointments",
            referral.appointmentId,
          );
          const originService = appointment ? await this.store.get("services", appointment.serviceId) : undefined;
          const originUnit = originService ? await this.store.get("units", originService.unitId) : undefined;
          const destinationUnit = service ? await this.store.get("units", service.unitId) : undefined;
          return { ...referral, origin: appointment, canReceive: !!canReceive,
            originLabel: `${originUnit?.name ?? "Unidade de origem"} · ${originService?.name ?? "Serviço de origem"}`,
            destinationLabel: `${destinationUnit?.name ?? "Unidade de destino"} · ${service?.name ?? "Serviço de destino"}` };
        }),
      )
    )
      .filter((x) => x !== null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async referralHistory(actor: PublicUser, id: string) {
    const referral = (await this.referrals(actor)).find((r) => r.id === id);
    invariant(referral?.origin, 404, "Encaminhamento não encontrado.");
    return (
      await this.store.find("events", { caseId: referral.origin.caseId })
    ).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async accept(actor: PublicUser, id: string) {
    new AccessPolicy(this.store).professional(actor);
    const result = await this.store.transaction(async (tx) => {
      const referral = await tx.get("referrals", id, true);
      invariant(referral, 404, "Encaminhamento não encontrado.");
      const destination = await this.activeService(
        tx,
        actor,
        referral.destinationServiceId,
      );
      if (referral.status === "accepted") {
        const item = await tx.get("appointments", referral.nextAppointmentId!);
        invariant(item, 409, "Atendimento de continuidade indisponível.");
        return { item, audience: [] as string[], notifications: [] };
      }
      const origin = await tx.get("appointments", referral.appointmentId);
      invariant(origin, 404, "Atendimento de origem não encontrado.");
      const ticket = await tx.nextTicket(origin.municipalityId);
      const item = await tx.insert("appointments", {
        ...origin,
        id: uuid(),
        requestId: uuid(),
        ticket,
        unitId: destination.unitId,
        serviceId: destination.id,
        createdBy: actor.id,
        status: "waiting",
        assignedTo: null,
        outcome: null,
        notes: null,
        createdAt: now(),
        startedAt: null,
        closedAt: null,
        description: `Continuidade do protocolo ${origin.protocol}. ${referral.reason}`,
      });
      await tx.update("referrals", id, {
        status: "accepted",
        acceptedBy: actor.id,
        acceptedAt: now(),
        nextAppointmentId: item.id,
      });
      await this.event(
        tx,
        item,
        actor,
        "Continuidade recebida",
        `Entrada na fila de ${destination.name}.`,
      );
      const originService = await tx.get("services", origin.serviceId);
      const notification = await this.notify(
        tx, destination, "Continuidade na fila", `${item.protocol} · senha ${ticket}`, item.id,
      );
      return {
        item,
        notifications: notification.notifications,
        audience: [
          ...notification.audience,
          ...(originService ? await this.audience(tx, originService) : []),
        ],
      };
    });
    this.realtime.changed(result.audience);
    this.realtime.notificationCreated?.(result.notifications);
    this.realtime.unitChanged?.(result.item.unitId);
    return result.item;
  }
  async notifications(actor: PublicUser) {
    return (await this.store.find("notifications", { userId: actor.id }))
      .filter((n) => actor.role !== "attendant" || n.title !== "Atendimento iniciado")
      .filter((n) => actor.role !== "receptionist" || n.unitId === actor.unitId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 200);
  }
  async readNotification(actor: PublicUser, id: string) {
    const item = await this.store.get("notifications", id);
    invariant(item?.userId === actor.id, 404, "Notificação não encontrada.");
    invariant(actor.role !== "receptionist" || item.unitId === actor.unitId, 404, "Notificação fora da unidade da recepção.");
    await this.store.update("notifications", id, {
      readAt: item.readAt ?? now(),
    });
    this.realtime.changed([actor.id]);
  }
}
