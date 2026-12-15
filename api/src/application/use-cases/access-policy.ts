import type { PublicUser, Service, Appointment } from "@vigia/contracts";
import type { Store } from "../ports/store.js";
import { invariant } from "../../domain/errors.js";
import { canManageUsers, canCreateAppointment, canProvideCare, isMunicipalStaff, isAppointmentReservedForAnother } from "@vigia/contracts";

export class AccessPolicy {
  constructor(private store: Store) {}
  async principal(userId: string): Promise<PublicUser> {
    const user = await this.store.get("users", userId);
    invariant(user?.active, 401, "Sua sessão expirou. Entre novamente.");
    if (user.municipalityId) {
      const municipality = await this.store.get(
        "municipalities",
        user.municipalityId,
      );
      invariant(municipality?.active, 403, "Município desativado.");
    }
    if (isMunicipalStaff(user.role)) {
      const admin = user.adminId
        ? await this.store.get("users", user.adminId)
        : undefined;
      invariant(
        admin?.active &&
          admin.role === "admin" &&
          admin.municipalityId === user.municipalityId,
        403,
        "Administrador responsável indisponível.",
      );
    }
    if (user.role === "receptionist") {
      const unit = user.unitId ? await this.store.get("units", user.unitId) : undefined;
      invariant(unit?.active && unit.municipalityId === user.municipalityId, 403,
        "A recepção precisa estar vinculada a uma unidade ativa. Procure o administrador.");
    }
    if (user.role === "coordinator") {
      const unit = user.unitId ? await this.store.get("units", user.unitId) : undefined;
      invariant(unit?.active && unit.municipalityId === user.municipalityId, 403,
        "O coordenador precisa estar vinculado a uma unidade ativa.");
    }
    const { passwordHash: _, ...safe } = user;
    const legacyAssignments = await this.store.find("assignments", { userId: user.id });
    const specialty = user.specialtyId ? await this.store.get("specialties", user.specialtyId) : undefined;
    const assignments = user.specialtyId
      ? (await this.store.find("services", { specialtyId: user.specialtyId })).map((service) => ({ unitId: service.unitId, serviceId: service.id }))
      : legacyAssignments;
    return {
      ...safe,
      specialty: specialty?.name ?? user.specialty ?? null,
      room: user.room ?? specialty?.rooms[0] ?? null,
      assignments: assignments.map(({ unitId, serviceId }) => ({
        unitId,
        serviceId,
      })),
    };
  }
  manager(actor: PublicUser) {
    invariant(
      canManageUsers(actor.role),
      403,
      "Acesso restrito à administração.",
    );
  }
  reception(actor: PublicUser) {
    invariant(canCreateAppointment(actor.role), 403, "Somente a recepção pode registrar novos atendimentos.");
  }
  professional(actor: PublicUser) {
    invariant(canProvideCare(actor.role), 403, "Este perfil pode acompanhar a fila, mas não realizar ou concluir atendimentos nem aceitar encaminhamentos.");
  }
  master(actor: PublicUser) {
    invariant(actor.role === "master", 403, "Acesso exclusivo ao master.");
  }
  municipality(actor: PublicUser, municipalityId: string) {
    invariant(
      actor.role === "master" || actor.municipalityId === municipalityId,
      403,
      "Acesso fora do seu município.",
    );
  }
  service(actor: PublicUser, service: Service) {
    this.municipality(actor, service.municipalityId);
    if (actor.role === "receptionist")
      invariant(actor.unitId === service.unitId, 403, "Serviço fora da unidade da recepção.");
    if (actor.role === "coordinator")
      invariant(actor.unitId === service.unitId, 403, "Serviço fora da unidade do coordenador.");
    if (actor.role === "attendant") {
      invariant(
        (actor.specialtyId ? actor.specialtyId === service.specialtyId : actor.assignments.some(
          (a) => a.unitId === service.unitId && a.serviceId === service.id,
        )),
        403,
        "Você não está vinculado a este serviço e unidade.",
      );
    }
  }
  appointment(actor: PublicUser, item: Appointment) {
    this.municipality(actor, item.municipalityId);
    if (actor.role === "receptionist")
      invariant(actor.unitId === item.unitId, 403, "Atendimento fora da unidade da recepção.");
    if (actor.role === "coordinator")
      invariant(actor.unitId === item.unitId, 403, "Atendimento fora da unidade do coordenador.");
    if (actor.role === "attendant") {
      invariant(item.specialtyId ? item.specialtyId === actor.specialtyId && item.unitId === actor.unitId : item.specialistId ? item.specialistId === actor.id : actor.assignments.some(
          (a) => a.unitId === item.unitId && a.serviceId === item.serviceId,
        ),
        403,
        "Atendimento atribuído a outro especialista.",
      );
      invariant(!isAppointmentReservedForAnother(actor, item), 409, "Esta senha está reservada para outro atendente. A fila foi atualizada.");
    }
  }
  visible(actor: PublicUser, item: Appointment) {
    return (
      (actor.role === "master" ||
        item.municipalityId === actor.municipalityId) &&
      (actor.role !== "receptionist" || item.unitId === actor.unitId) &&
      (actor.role !== "coordinator" || item.unitId === actor.unitId) &&
      (actor.role !== "attendant" ||
        (item.specialtyId ? item.specialtyId === actor.specialtyId && item.unitId === actor.unitId : item.specialistId ? item.specialistId === actor.id : actor.assignments.some(
          (a) => a.unitId === item.unitId && a.serviceId === item.serviceId,
        )))
    );
  }
}
