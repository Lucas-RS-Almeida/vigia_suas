import { v4 as uuid } from "uuid";
import {
  appointmentSchema,
  resultSchema,
  todayInBrazil,
  type PublicUser,
  type Appointment,
  type Service,
  type Specialty,
} from "@vigia/contracts";
import type { Store } from "../ports/store.js";
import type { Realtime } from "../ports/security.js";
import { AccessPolicy } from "./access-policy.js";
import { invariant } from "../../domain/errors.js";
import type { User } from "../../domain/entities.js";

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
    if (service.specialtyId) invariant((await tx.get("specialties", service.specialtyId))?.active, 400, "Especialidade indisponível.");
    const unit = await tx.get("units", service.unitId);
    invariant(unit?.active, 400, "Unidade indisponível.");
    const policy = new AccessPolicy(tx);
    if (requireAssignment) policy.service(actor, service);
    else policy.municipality(actor, service.municipalityId);
    return service;
  }
  private async serviceForSpecialist(tx: Store, specialistId: string, unitId: string) {
    const specialist = await tx.get("users", specialistId);
    if (specialist?.specialtyId) {
      const specialty = await tx.get("specialties", specialist.specialtyId);
      if (!specialty?.active || specialty.unitId !== unitId) return undefined;
      return (await tx.find("services", { specialtyId: specialty.id, active: true }))[0];
    }
    const assignments = await tx.find("assignments", { userId: specialistId, unitId });
    for (const assignment of assignments) {
      const service = await tx.get("services", assignment.serviceId);
      if (service?.active) return service;
    }
    return undefined;
  }
  private async serviceForSpecialty(tx: Store, specialtyId: string, unitId: string) {
    const specialty = await tx.get("specialties", specialtyId);
    if (!specialty?.active || specialty.unitId !== unitId) return undefined;
    return (await tx.find("services", { specialtyId, active: true }))[0];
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
            ((u.role === "receptionist" || u.role === "coordinator") && u.unitId === service.unitId) ||
            (u.role === "attendant" && (u.specialtyId
              ? u.specialtyId === service.specialtyId
              : assignments.some((a) => a.userId === u.id && a.unitId === service.unitId))),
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
  async delete(actor: PublicUser, id: string) {
    invariant(actor.role === "admin", 403, "Somente o administrador pode excluir atendimentos registrados.");
    const initial = await this.store.get("appointments", id);
    invariant(initial, 404, "Atendimento não encontrado.");
    new AccessPolicy(this.store).appointment(actor, initial);
    const affectedUnits = new Set<string>();
    await this.store.transaction(async (tx) => {
      const removed = new Set<string>();
      const removeOne = async (appointmentId: string): Promise<void> => {
        if (removed.has(appointmentId)) return;
        removed.add(appointmentId);
        const item = await tx.get("appointments", appointmentId, true);
        if (!item) return;
        new AccessPolicy(tx).appointment(actor, item);
        affectedUnits.add(item.unitId);
        const outgoing = await tx.find("referrals", { appointmentId });
        for (const referral of outgoing) {
          if (referral.nextAppointmentId) await removeOne(referral.nextAppointmentId);
          await tx.remove("referrals", { id: referral.id });
        }
        const incoming = await tx.find("referrals", { nextAppointmentId: appointmentId });
        for (const referral of incoming) {
          const origin = await tx.get("appointments", referral.appointmentId, true);
          if (origin?.status === "referred") {
            const restored = await tx.update("appointments", origin.id, { status: "completed" });
            await this.event(tx, restored, actor, "Continuidade excluída", "O administrador removeu o atendimento de continuidade da fila.");
          }
          await tx.remove("referrals", { id: referral.id });
        }
        await tx.remove("queueCalls", { appointmentId });
        await tx.remove("notifications", { appointmentId });
        await tx.remove("events", { appointmentId });
        await tx.remove("appointments", { id: appointmentId });
      };
      await removeOne(id);
    });
    const users = await this.store.find("users", { municipalityId: initial.municipalityId, active: true });
    this.realtime.changed(users.map((person) => person.id));
    for (const unitId of affectedUnits) this.realtime.unitChanged?.(unitId);
    return { ok: true };
  }
  async specialists(actor: PublicUser, unitId: string) {
    new AccessPolicy(this.store).reception(actor);
    const unit = await this.store.get("units", unitId);
    invariant(unit?.active, 404, "Unidade indisponível.");
    const policy = new AccessPolicy(this.store);
    policy.municipality(actor, unit.municipalityId);
    invariant(actor.role !== "receptionist" || actor.unitId === unit.id, 403, "Unidade fora do acesso da recepção.");
    const specialties = (await this.store.find("specialties", { unitId: unit.id, active: true }));
    const services = (await this.store.find("services", { unitId: unit.id })).filter((service) => service.active);
    const activeSpecialtyIds = new Set(specialties.map((specialty) => specialty.id));
    const specialtyIds = new Set(services.map((service) => service.specialtyId).filter((id): id is string => !!id && activeSpecialtyIds.has(id)));
    const users = await this.store.find("users", { active: true, municipalityId: unit.municipalityId });
    const attendants = users.filter((user) => user.role === "attendant" && user.unitId === unit.id && !!user.specialtyId && specialtyIds.has(user.specialtyId) && !!user.room);
    const available = new Set(attendants.map((user) => user.specialtyId!));
    return specialties.filter((specialty) => available.has(specialty.id)).map((specialty) => ({ id: specialty.id, name: specialty.name })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }
  async detail(actor: PublicUser, id: string) {
    const item = await this.store.get("appointments", id);
    invariant(item, 404, "Atendimento não encontrado.");
    new AccessPolicy(this.store).appointment(actor, item);
    const events = (await this.store.find("events", { caseId: item.caseId }))
      .filter((event) => actor.role !== "coordinator" || event.appointmentId === item.id);
    const referrals = await this.store.find("referrals", {
      appointmentId: item.id,
    });
    const specialistUser = item.specialistId ? await this.store.get("users", item.specialistId) : undefined;
    const specialty = specialistUser?.specialtyId ? await this.store.get("specialties", specialistUser.specialtyId) : undefined;
    const assignedSpecialty = item.specialtyId ? await this.store.get("specialties", item.specialtyId) : undefined;
    const specialist = specialistUser ? { id: specialistUser.id, name: specialistUser.name, specialty: specialty?.name ?? specialistUser.specialty ?? null } : assignedSpecialty ? { id: assignedSpecialty.id, name: assignedSpecialty.name, specialty: null } : null;
    return {
      appointment: item,
      specialist,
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
      const unit = await tx.get("units", data.unitId);
      invariant(unit?.active, 400, "Selecione uma unidade ativa.");
      new AccessPolicy(tx).municipality(actor, unit.municipalityId);
      invariant(actor.role !== "receptionist" || actor.unitId === unit.id, 403, "Unidade fora do acesso da recepção.");
      const service = data.serviceId ? await this.activeService(tx, actor, data.serviceId) : undefined;
      invariant(!service || service.unitId === unit.id, 400, "O serviço pertence a outra unidade.");
      let specialist: User | undefined;
      let specialtyId: string | null = data.specialtyId ?? null;
      if (specialtyId) {
        const specialty = await tx.get("specialties", specialtyId);
        invariant(specialty?.active && specialty.unitId === unit.id, 400, "Selecione uma especialidade ativa desta unidade.");
        const services = (await tx.find("services", { specialtyId, active: true })).filter((item) => item.unitId === unit.id);
        const attendants = (await tx.find("users", { active: true, unitId: unit.id, specialtyId })).filter((item) => item.role === "attendant" && !!item.room && specialty.rooms.includes(item.room));
        invariant(services.length && attendants.length, 400, "A especialidade precisa ter serviço e atendente vinculados nesta unidade.");
      }
      if (data.specialistId) {
        specialist = await tx.get("users", data.specialistId);
        invariant(specialist?.active && specialist.role === "attendant" && specialist.municipalityId === unit.municipalityId && specialist.unitId === unit.id, 400, "Selecione um atendente vinculado a esta unidade.");
        const specialty = specialist.specialtyId ? await tx.get("specialties", specialist.specialtyId) : undefined;
        const assignedServices = specialist.specialtyId
          ? await tx.find("services", { specialtyId: specialist.specialtyId, active: true })
          : await Promise.all((await tx.find("assignments", { userId: specialist.id, unitId: unit.id })).map((assignment) => tx.get("services", assignment.serviceId)));
        const hasServices = specialist.specialtyId
          ? !!specialty?.active && specialty.unitId === unit.id && !!specialist.room && specialty.rooms.includes(specialist.room) && assignedServices.length > 0
          : assignedServices.some((service) => service?.active && service.unitId === unit.id);
        invariant(hasServices, 400, "O especialista não possui serviços ativos nesta unidade.");
        specialtyId = specialist.specialtyId ?? null;
      }
      invariant(service || specialist || specialtyId, 400, "Selecione uma especialidade.");
      const priorityGroup = data.priorityGroup ?? null;
      invariant(!priorityGroup || unit.priorityGroups?.includes(priorityGroup), 400, "Selecione um grupo prioritário cadastrado nesta unidade.");
      const priority = priorityGroup ? "priority" : data.priority;
      const issuedOn = todayInBrazil();
      const ticket = await tx.nextTicket(unit.municipalityId, issuedOn);
      const { requestId, citizenName, cpf, demand, description } =
        data;
      const item = await tx.insert("appointments", {
        id: uuid(),
        caseId: uuid(),
        requestId,
        protocol: `AT-${issuedOn.replaceAll("-", "")}-${ticket.toString().padStart(6, "0")}`,
        ticket,
        municipalityId: unit.municipalityId,
        citizenName,
        cpf,
        demand,
        description,
        priority,
        priorityGroup,
        unitId: unit.id,
        serviceId: service?.id ?? null,
        specialtyId,
        specialistId: specialist?.id ?? null,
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
        `Entrada na fila para ${specialtyId ? (await tx.get("specialties", specialtyId))?.name : specialist?.name ?? service?.name ?? "atendimento"}.`,
      );
      const notificationService = service ?? (specialtyId ? await this.serviceForSpecialty(tx, specialtyId, unit.id) : specialist ? await this.serviceForSpecialist(tx, specialist.id, unit.id) : undefined);
      invariant(notificationService, 400, "O especialista não possui serviço ativo na unidade.");
      const recipients = service ? undefined : (await tx.find("users", { municipalityId: unit.municipalityId, active: true }))
        .filter((person) => person.role === "master" || person.role === "admin" || (person.role === "receptionist" && person.unitId === unit.id) || (person.role === "coordinator" && person.unitId === unit.id) || (person.role === "attendant" && (person.specialtyId === specialtyId || person.id === specialist?.id)))
        .map((person) => person.id);
      return {
        item,
        ...(await this.notify(
          tx,
          notificationService,
          "Novo atendimento na fila",
          `Senha ${ticket} · ${specialist?.specialty || specialist?.name || service?.name}`,
          item.id,
          recipients,
        )),
      };
    });
    this.realtime.changed(result.audience);
    this.realtime.notificationCreated?.(result.notifications);
    this.realtime.unitChanged?.(result.item.unitId);
    return result.item;
  }
  async start(actor: PublicUser, id: string) {
    invariant(actor.role !== "admin" && actor.role !== "master", 403, "Este perfil tem acesso somente de consulta e não pode iniciar atendimentos.");
    new AccessPolicy(this.store).professional(actor);
    const result = await this.store.transaction(async (tx) => {
      const item = await tx.get("appointments", id, true);
      invariant(item, 404, "Atendimento não encontrado.");
      new AccessPolicy(tx).appointment(actor, item);
      const service = item.serviceId
        ? await this.activeService(tx, actor, item.serviceId)
        : item.specialtyId ? await this.serviceForSpecialty(tx, item.specialtyId, item.unitId) : item.specialistId ? await this.serviceForSpecialist(tx, item.specialistId, item.unitId) : undefined;
      invariant(service?.active && service.unitId === item.unitId, 409, "O especialista não possui serviços ativos nesta unidade.");
      if (actor.role !== "attendant") new AccessPolicy(tx).municipality(actor, service.municipalityId);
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
    invariant(actor.role !== "admin", 403, "O administrador tem acesso somente de consulta aos atendimentos.");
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
      const providedService = data.providedServiceId
        ? await this.activeService(tx, actor, data.providedServiceId)
        : item.serviceId ? await this.activeService(tx, actor, item.serviceId) : undefined;
      invariant(actor.role !== "attendant" || !!providedService, 400, "Selecione o serviço prestado.");
      invariant(!providedService || providedService.unitId === item.unitId, 400, "O serviço prestado precisa ser desta unidade.");
      let destination: Service | undefined;
      let destinationSpecialty: Specialty | undefined;
      if (data.action === "refer") {
        if (data.destinationSpecialtyId) {
          destinationSpecialty = await tx.get("specialties", data.destinationSpecialtyId);
          invariant(destinationSpecialty?.active && destinationSpecialty.municipalityId === item.municipalityId && destinationSpecialty.unitId !== item.unitId, 400, "Selecione uma especialidade ativa de outra unidade do mesmo município.");
          const destinationAttendants = (await tx.find("users", { unitId: destinationSpecialty.unitId, specialtyId: destinationSpecialty.id, active: true })).filter((person) => person.role === "attendant" && !!person.room && destinationSpecialty!.rooms.includes(person.room));
          invariant(destinationAttendants.length && (await tx.find("services", { unitId: destinationSpecialty.unitId, specialtyId: destinationSpecialty.id, active: true })).length, 400, "A especialidade de destino precisa ter serviço e atendente vinculados.");
          destination = (await tx.find("services", { unitId: destinationSpecialty.unitId, specialtyId: destinationSpecialty.id, active: true }))[0];
        } else {
          destination = await this.activeService(tx, actor, data.destinationServiceId!, false);
          invariant(destination.municipalityId === item.municipalityId && destination.unitId !== item.unitId, 400, "Selecione um serviço de outra unidade do mesmo município.");
        }
      }
      const updated = await tx.update("appointments", id, {
        serviceId: providedService?.id ?? item.serviceId,
        status: destination || destinationSpecialty ? "referred" : "completed",
        outcome: data.outcome,
        notes: data.notes,
        closedAt: now(),
      });
      await this.event(tx, updated, actor, "Resultado registrado", data.notes);
      const origin = providedService ?? (item.serviceId ? await tx.get("services", item.serviceId) : undefined);
      let audience = origin ? await this.audience(tx, origin) : [];
      let notifications: { id: string; userId: string }[] = [];
      if (destination && (destinationSpecialty || data.destinationServiceId)) {
        await tx.insert("referrals", {
          id: uuid(),
          municipalityId: item.municipalityId,
          appointmentId: id,
          destinationServiceId: destinationSpecialty ? null : destination.id,
          destinationSpecialtyId: destinationSpecialty?.id ?? null,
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
          `${destinationSpecialty?.name ?? destination.name}. ${data.referralReason}`,
        );
        const notification = await this.notify(
            tx,
            destination,
            "Encaminhamento recebido",
            `${item.protocol} · ${destinationSpecialty?.name ?? destination.name}`,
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
          const specialty = referral.destinationSpecialtyId ? await this.store.get("specialties", referral.destinationSpecialtyId) : undefined;
          const service = referral.destinationServiceId ? await this.store.get("services", referral.destinationServiceId) : undefined;
          const destinationUnitId = specialty?.unitId ?? service?.unitId;
          const canReceive =
            actor.role !== "admin" && actor.role !== "master" && actor.role !== "receptionist" && actor.role !== "coordinator" &&
            (specialty || service) &&
            (actor.role !== "attendant" ||
              (specialty ? actor.specialtyId === specialty.id && actor.unitId === specialty.unitId : actor.assignments.some((a) => a.serviceId === service!.id && a.unitId === service!.unitId)));
          const receptionDestination = actor.role === "receptionist" && destinationUnitId === actor.unitId;
          if (!allowed.has(referral.appointmentId) && !canReceive && !receptionDestination) return null;
          const appointment = await this.store.get(
            "appointments",
            referral.appointmentId,
          );
          const originService = appointment?.serviceId ? await this.store.get("services", appointment.serviceId) : undefined;
          const originUnit = originService ? await this.store.get("units", originService.unitId) : undefined;
          const destinationUnit = destinationUnitId ? await this.store.get("units", destinationUnitId) : undefined;
          return { ...referral, origin: appointment, canReceive: !!canReceive,
            originLabel: `${originUnit?.name ?? "Unidade de origem"} · ${originService?.name ?? "Serviço de origem"}`,
            destinationLabel: `${destinationUnit?.name ?? "Unidade de destino"} · ${specialty?.name ?? service?.name ?? "Especialidade de destino"}` };
        }),
      )
    )
      .filter((x) => x !== null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async referralHistory(actor: PublicUser, id: string) {
    const referral = (await this.referrals(actor)).find((r) => r.id === id);
    invariant(referral?.origin, 404, "Encaminhamento não encontrado.");
    return (await this.store.find("events", { caseId: referral.origin.caseId }))
      .filter((event) => actor.role !== "coordinator" || event.appointmentId === referral.origin!.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async accept(actor: PublicUser, id: string) {
    invariant(actor.role !== "admin" && actor.role !== "master", 403, "Este perfil não pode aceitar encaminhamentos.");
    new AccessPolicy(this.store).professional(actor);
    const result = await this.store.transaction(async (tx) => {
      const referral = await tx.get("referrals", id, true);
      invariant(referral, 404, "Encaminhamento não encontrado.");
      const origin = await tx.get("appointments", referral.appointmentId);
      invariant(origin, 404, "Atendimento de origem não encontrado.");
      new AccessPolicy(tx).municipality(actor, origin.municipalityId);
      const destinationSpecialty = referral.destinationSpecialtyId ? await tx.get("specialties", referral.destinationSpecialtyId) : undefined;
      const destination = destinationSpecialty
        ? await this.serviceForSpecialty(tx, destinationSpecialty.id, destinationSpecialty.unitId)
        : referral.destinationServiceId ? await this.activeService(tx, actor, referral.destinationServiceId) : undefined;
      invariant(destination?.active, 404, "Especialidade de destino indisponível.");
      if (destinationSpecialty) {
        invariant(destinationSpecialty.municipalityId === origin.municipalityId && destinationSpecialty.unitId !== origin.unitId, 403, "Encaminhamento fora da unidade ou município permitido.");
        if (actor.role === "attendant") invariant(actor.specialtyId === destinationSpecialty.id && actor.unitId === destinationSpecialty.unitId, 403, "Somente um atendente desta especialidade pode receber o encaminhamento.");
      }
      if (referral.status === "accepted") {
        const item = await tx.get("appointments", referral.nextAppointmentId!);
        invariant(item, 409, "Atendimento de continuidade indisponível.");
        return { item, audience: [] as string[], notifications: [] };
      }
      const ticket = await tx.nextTicket(origin.municipalityId, todayInBrazil());
      const item = await tx.insert("appointments", {
        ...origin,
        id: uuid(),
        requestId: uuid(),
        ticket,
        unitId: destination.unitId,
        serviceId: destinationSpecialty ? null : destination.id,
        specialtyId: destinationSpecialty?.id ?? null,
        specialistId: destinationSpecialty ? null : actor.role === "attendant" ? actor.id : null,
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
        `Entrada na fila de ${destinationSpecialty?.name ?? destination.name}.`,
      );
      const originService = origin.serviceId ? await tx.get("services", origin.serviceId) : undefined;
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
    invariant(actor.role !== "master", 403, "O master não tem acesso às notificações.");
    return (await this.store.find("notifications", { userId: actor.id }))
      .filter((n) => actor.role !== "attendant" || n.title !== "Atendimento iniciado")
      .filter((n) => actor.role !== "receptionist" || n.unitId === actor.unitId)
      .filter((n) => actor.role !== "coordinator" || n.unitId === actor.unitId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 200);
  }
  async readAllNotifications(actor: PublicUser) {
    invariant(actor.role !== "master" && actor.role !== "coordinator", 403, "Este perfil não pode marcar notificações como lidas.");
    const readAt = now();
    const ids = await this.store.transaction(async (tx) => {
      const unread = (await tx.find("notifications", { userId: actor.id, readAt: null }))
        .filter((item) => actor.role !== "receptionist" || item.unitId === actor.unitId)
        .filter((item) => actor.role !== "attendant" || item.title !== "Atendimento iniciado");
      for (const item of unread) await tx.update("notifications", item.id, { readAt });
      return unread.map((item) => item.id);
    });
    this.realtime.changed([actor.id]);
    return { ids, readAt };
  }
  async readNotification(actor: PublicUser, id: string) {
    invariant(actor.role !== "master", 403, "O master não tem acesso às notificações.");
    invariant(actor.role !== "coordinator", 403, "O coordenador tem acesso somente para visualização.");
    const item = await this.store.get("notifications", id);
    invariant(item?.userId === actor.id, 404, "Notificação não encontrada.");
    invariant(actor.role !== "receptionist" || item.unitId === actor.unitId, 404, "Notificação fora da unidade da recepção.");
    await this.store.update("notifications", id, {
      readAt: item.readAt ?? now(),
    });
    this.realtime.changed([actor.id]);
  }
}
