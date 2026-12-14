import { v4 as uuid } from "uuid";
import {
  municipalitySchema,
  unitSchema,
  serviceSchema,
  specialtySchema,
  userSchema,
  isMunicipalStaff,
  type PublicUser,
} from "@vigia/contracts";
import type { Store } from "../ports/store.js";
import type { Passwords, Realtime } from "../ports/security.js";
import { AccessPolicy } from "./access-policy.js";
import { invariant } from "../../domain/errors.js";
import type { Localities } from "../ports/localities.js";
import { resolveMunicipality, validateLocation } from "./municipality-resolver.js";
import { changeUserAccess, deleteUserAccounts } from "./user-lifecycle.js";
import { deleteDirectoryScope } from "./directory-deletion.js";

export class DirectoryService {
  constructor(
    private store: Store,
    private passwords: Passwords,
    private realtime: Realtime,
    private localities: Localities,
  ) {}
  async delete(actor: PublicUser, resource: "municipalities" | "units", id: string, confirmation: string) {
    invariant(confirmation === "EXCLUIR", 400, "Digite EXCLUIR para confirmar.");
    const result = await this.store.transaction(async (tx) => {
      const current = await tx.get("users", actor.id, true);
      invariant(current?.active && !current.deletedAt && current.role === actor.role, 401, "Entre novamente para continuar.");
      return deleteDirectoryScope(tx, actor, resource, id);
    });
    this.realtime.revoke(result.userIds);
    for (const unitId of result.unitIds) this.realtime.unitChanged?.(unitId);
    this.realtime.changed((await this.store.find("users", { active: true })).map((user) => user.id));
    return { deletedUsers: result.userIds.length, deletedAppointments: result.deletedAppointments };
  }
  async manageUser(actor: PublicUser, id: string, action: "delete" | "block" | "unblock") {
    new AccessPolicy(this.store).master(actor);
    invariant(actor.id !== id, 400, "Gerencie sua pr�pria conta em Minha conta.");
    const affected = await this.store.transaction(async (tx) => {
      const current = await tx.get("users", actor.id, true);
      invariant(current?.active && !current.deletedAt && current.role === "master", 403, "Acesso exclusivo ao master ativo.");
      const target = await tx.get("users", id, true);
      invariant(target && !target.deletedAt, 404, "Usu�rio n�o encontrado.");
      return action === "delete" ? deleteUserAccounts(tx, target) : changeUserAccess(tx, target, action === "unblock");
    });
    this.realtime.revoke(affected);
    this.realtime.changed((await this.store.find("users", { active: true })).map((user) => user.id));
    return { affected: affected.length };
  }
  async catalog(actor: PublicUser) {
    const filter =
      actor.role === "master" ? {} : { municipalityId: actor.municipalityId! };
    const allMunicipalities = await this.store.find("municipalities");
    return {
      municipalities: allMunicipalities.filter(
        (m) => actor.role === "master" || m.id === actor.municipalityId,
      ),
      units: (await this.store.find("units", filter)).filter((u) => !["receptionist", "coordinator"].includes(actor.role) || u.id === actor.unitId)
        .map(({ waitingKey: _, ...unit }) => unit),
      services: (await this.store.find("services", filter)).filter((s) => !["receptionist", "coordinator"].includes(actor.role) || s.unitId === actor.unitId),
      specialties: (await this.store.find("specialties", filter)).filter((s) => !["receptionist", "coordinator"].includes(actor.role) || s.unitId === actor.unitId),
    };
  }
  async users(actor: PublicUser) {
    new AccessPolicy(this.store).manager(actor);
    const filter =
      actor.role === "master"
        ? {}
        : { municipalityId: actor.municipalityId!, adminId: actor.id };
    const users = await this.store.find("users", filter);
    return Promise.all(
      users.filter((u) => !u.deletedAt).map(async ({ passwordHash: _, deletedAt: __, ...u }) => ({
        ...u,
        assignments: (u.specialtyId
          ? (await this.store.find("services", { specialtyId: u.specialtyId })).map((service) => ({ unitId: service.unitId, serviceId: service.id }))
          : await this.store.find("assignments", { userId: u.id }))
          .map(({ unitId, serviceId }) => ({ unitId, serviceId })),
      })),
    );
  }
  async saveMunicipality(actor: PublicUser, input: unknown, id?: string) {
    new AccessPolicy(this.store).master(actor);
    const data = municipalitySchema.parse(input);
    const location = data.ibgeCode ? await validateLocation(this.localities, data.state, data.ibgeCode) : null;
    const result = await this.store.transaction(async (tx) => {
      if (id)
        invariant(
          await tx.get("municipalities", id, true),
          404,
          "Munic�pio n�o encontrado.",
        );
      const values = { ...data, ...(location ?? {}) };
      return id
        ? tx.update("municipalities", id, values)
        : tx.insert("municipalities", { ...values, id: uuid() });
    });
    const affected = await this.store.find("users", {
      municipalityId: result.id,
    });
    if (!result.active) this.realtime.revoke(affected.map((u) => u.id));
    this.realtime.changed(affected.map((u) => u.id));
    return result;
  }
  async saveUnit(actor: PublicUser, input: unknown, id?: string) {
    const policy = new AccessPolicy(this.store);
    policy.manager(actor);
    invariant(actor.role === "admin", 403, "Somente o administrador municipal pode gerenciar unidades.");
    const data = unitSchema.parse(input);
    return this.store.transaction(async (tx) => {
      const previous = id ? await tx.get("units", id, true) : undefined;
      if (id) invariant(previous, 404, "Unidade n�o encontrada.");
      const municipalityId =
        previous?.municipalityId ??
        (actor.role === "master" ? data.municipalityId : actor.municipalityId);
      invariant(municipalityId, 400, "Selecione o munic�pio.");
      policy.municipality(actor, municipalityId);
      invariant(
        (await tx.get("municipalities", municipalityId))?.active,
        400,
        "Munic�pio inativo.",
      );
      const values = {
        name: data.name,
        address: data.address,
        priorityGroups: data.priorityGroups,
        active: data.active,
        municipalityId,
      };
      return previous
        ? tx.update("units", previous.id, values)
        : tx.insert("units", { ...values, id: uuid() });
    });
  }
  async saveService(actor: PublicUser, input: unknown, id?: string) {
    const policy = new AccessPolicy(this.store);
    policy.manager(actor);
    invariant(actor.role === "admin", 403, "Somente o administrador municipal pode gerenciar servi�os.");
    const data = serviceSchema.parse(input);
    return this.store.transaction(async (tx) => {
      const unit = await tx.get("units", data.unitId);
      invariant(unit?.active, 400, "Selecione uma unidade ativa.");
      policy.municipality(actor, unit.municipalityId);
      const previous = id ? await tx.get("services", id, true) : undefined;
      if (id) invariant(previous, 404, "Servi�o n�o encontrado.");
      if (previous)
        invariant(
          previous.unitId === unit.id,
          400,
          "O servi�o permanece vinculado � unidade de cria��o.",
        );
      const values = { ...data, municipalityId: unit.municipalityId };
      return previous
        ? tx.update("services", previous.id, values)
        : tx.insert("services", { ...values, id: uuid() });
    });
  }
  async saveSpecialty(actor: PublicUser, input: unknown, id?: string) {
    const policy = new AccessPolicy(this.store);
    policy.manager(actor);
    invariant(actor.role === "admin", 403, "Somente o administrador municipal pode gerenciar especialidades.");
    const data = specialtySchema.parse(input);
    const uniqueNames = new Set(data.services.map((service) => service.name.toLocaleLowerCase("pt-BR")));
    invariant(uniqueNames.size === data.services.length, 400, "N�o repita o nome de um servi�o nesta especialidade.");
    return this.store.transaction(async (tx) => {
      const unit = await tx.get("units", data.unitId);
      invariant(unit?.active, 400, "Selecione uma unidade ativa.");
      policy.municipality(actor, unit.municipalityId);
      const previous = id ? await tx.get("specialties", id, true) : undefined;
      if (id) invariant(previous, 404, "Especialidade n�o encontrada.");
      if (previous) invariant(previous.unitId === unit.id, 400, "A especialidade permanece vinculada � unidade de cria��o.");
      const duplicate = (await tx.find("specialties", { unitId: unit.id, name: data.name })).find((item) => item.id !== id);
      invariant(!duplicate, 409, "J� existe uma especialidade com este nome nesta unidade.");
      const specialty = previous
        ? await tx.update("specialties", previous.id, { name: data.name, rooms: data.rooms, active: data.active })
        : await tx.insert("specialties", { id: uuid(), municipalityId: unit.municipalityId, unitId: unit.id, name: data.name, rooms: data.rooms, active: data.active });
      const linkedAttendants = await tx.find("users", { specialtyId: specialty.id });
      invariant(linkedAttendants.every((attendant) => !attendant.room || data.rooms.includes(attendant.room)), 409, "Uma ou mais salas est�o vinculadas a atendentes. Altere o v�nculo desses atendentes antes de remover a sala.");
      const existingServices = await tx.find("services", { specialtyId: specialty.id });
      const retained = new Set(data.services.flatMap((service) => service.id ? [service.id] : []));
      for (const old of existingServices) if (!retained.has(old.id)) await tx.update("services", old.id, { active: false });
      for (const entry of data.services) {
        if (entry.id) {
          const service = existingServices.find((item) => item.id === entry.id);
          invariant(service, 400, "Um dos servi�os n�o pertence a esta especialidade.");
          await tx.update("services", service.id, { name: entry.name, active: entry.active, room: null });
        } else {
          await tx.insert("services", { id: uuid(), municipalityId: unit.municipalityId, unitId: unit.id, specialtyId: specialty.id, name: entry.name, room: null, active: entry.active });
        }
      }
      return { ...specialty, services: await tx.find("services", { specialtyId: specialty.id }) };
    });
  }
  async saveUser(actor: PublicUser, input: unknown, id?: string) {
    const policy = new AccessPolicy(this.store);
    policy.manager(actor);
    const data = userSchema.parse(input);
    const location = data.role !== "master" && actor.role === "master" && data.ibgeCode
      ? await validateLocation(this.localities, data.state ?? "", data.ibgeCode) : null;
    const passwordHash = data.password
      ? await this.passwords.hash(data.password)
      : undefined;
    const saved = await this.store.transaction(async (tx) => {
      const currentActor = await tx.get("users", actor.id, true);
      invariant(currentActor?.active && !currentActor.deletedAt, 401, "Sua conta n�o est� mais dispon�vel.");
      const previous = id
        ? await tx.get("users", id, id !== actor.id)
        : undefined;
      if (id) invariant(previous && !previous.deletedAt, 404, "Usu�rio n�o encontrado.");
      if (actor.role === "admin") {
        invariant(
          isMunicipalStaff(data.role) &&
            (!previous ||
              (isMunicipalStaff(previous.role) && previous.adminId === actor.id)),
          403,
          "Voc� pode gerenciar os usu�rios municipais vinculados a voc�.",
        );
      }
      const selectedMunicipality = location ? await resolveMunicipality(tx, location) : null;
      if (selectedMunicipality && data.municipalityId)
        invariant(selectedMunicipality.id === data.municipalityId, 400, "O munic�pio informado n�o corresponde � sele��o do IBGE.");
      const municipalityId =
        data.role === "master"
          ? null
          : actor.role === "admin"
            ? actor.municipalityId
            : (selectedMunicipality?.id ?? data.municipalityId ?? null);
      const adminId =
          isMunicipalStaff(data.role)
          ? actor.role === "admin"
            ? actor.id
            : (data.adminId ?? null)
          : null;
      if (previous) {
        invariant(
          previous.role === data.role &&
            previous.municipalityId === municipalityId,
          400,
          "N�vel e munic�pio s�o definidos na cria��o. Desative o acesso anterior e crie o novo v�nculo.",
        );
      }
      invariant(
        id !== actor.id || data.active,
        400,
        "Voc� precisa manter seu pr�prio acesso ativo.",
      );
      if (municipalityId) {
        const municipality = await tx.get("municipalities", municipalityId);
        invariant(
          municipality && (municipality.active || previous || (selectedMunicipality && actor.role === "master")),
          400,
          "Selecione um munic�pio ativo.",
        );
      }
      if (data.role !== "master")
        invariant(municipalityId, 400, "Selecione o munic�pio.");
      if (isMunicipalStaff(data.role)) {
        const admin = adminId ? await tx.get("users", adminId) : undefined;
        invariant(
          admin &&
            admin.role === "admin" &&
            admin.municipalityId === municipalityId &&
            (admin.active || previous?.adminId === admin.id),
          400,
          "Selecione um admin ativo do munic�pio.",
        );
        invariant(
          data.role === "receptionist" || data.role === "coordinator" || !!data.specialtyId || !!previous?.specialtyId,
          400,
          "Vincule o atendente a uma especialidade.",
        );
      }
      const duplicate = (await tx.find("users", { email: data.email }))[0];
      if (data.role === "attendant" || data.role === "receptionist" || data.role === "coordinator") {
        const unit = data.unitId ? await tx.get("units", data.unitId) : undefined;
        invariant(unit?.active && unit.municipalityId === municipalityId, 400, "Selecione uma unidade ativa do munic�pio.");
      }
      const selectedSpecialtyId = data.role === "attendant" ? data.specialtyId ?? previous?.specialtyId ?? null : null;
      const selectedRoom = data.role === "attendant" ? (data.room !== undefined ? data.room : previous?.room ?? null) : null;
      if (selectedSpecialtyId) {
        const specialty = await tx.get("specialties", selectedSpecialtyId);
        invariant(specialty && specialty.unitId === data.unitId && specialty.municipalityId === municipalityId && (specialty.active || previous?.specialtyId === specialty.id), 400, "Selecione uma especialidade ativa da unidade do atendente.");
        invariant(selectedRoom && specialty.rooms.includes(selectedRoom), 400, "Selecione uma sala cadastrada nesta especialidade.");
      }
      invariant(
        !duplicate || duplicate.id === id,
        409,
        "Este e-mail j� est� cadastrado.",
      );
      const previousAssignments = previous
        ? await tx.find("assignments", { userId: previous.id })
        : [];
      for (const assignment of data.role === "attendant"
        ? data.assignments
        : []) {
        const service = await tx.get("services", assignment.serviceId);
        const unit = await tx.get("units", assignment.unitId);
        invariant(
          service &&
            unit &&
            unit.id === data.unitId &&
            service.unitId === unit.id &&
            service.municipalityId === municipalityId &&
            ((service.active && unit.active) ||
              previousAssignments.some(
                (a) => a.serviceId === service.id && a.unitId === unit.id,
              )),
          400,
          "H� um v�nculo de unidade/servi�o inv�lido.",
        );
      }
      invariant(
        previous || passwordHash,
        400,
        "Informe uma senha com ao menos 10 caracteres.",
      );
      const values = {
        name: data.name,
        email: data.email,
        role: data.role,
        specialtyId: selectedSpecialtyId,
        room: selectedRoom,
        unitId: isMunicipalStaff(data.role) ? data.unitId! : null,
        municipalityId,
        adminId,
        active: data.active,
      };
      const user = previous
        ? await tx.update("users", previous.id, {
            ...values,
            ...(passwordHash ? { passwordHash } : {}),
          })
        : await tx.insert("users", {
            ...values,
            passwordHash: passwordHash!,
            id: uuid(),
          });
      await tx.remove("assignments", { userId: user.id });
      const uniqueServices = new Set<string>();
      for (const assignment of data.role === "attendant" && !selectedSpecialtyId
        ? data.assignments
        : []) {
        if (uniqueServices.has(assignment.serviceId)) continue;
        uniqueServices.add(assignment.serviceId);
        await tx.insert("assignments", {
          ...assignment,
          id: uuid(),
          userId: user.id,
        });
      }
      if (previous && previous.active !== data.active) await changeUserAccess(tx, user, data.active);
      else if (previous) await tx.remove("sessions", { userId: user.id });
      const { passwordHash: _, ...safe } = user;
      const assignments = user.specialtyId
        ? (await tx.find("services", { specialtyId: user.specialtyId })).map((service) => ({ unitId: service.unitId, serviceId: service.id }))
        : data.assignments;
      return {
        ...safe,
        assignments: data.role === "attendant" ? assignments : [],
      };
    });
    if (id) {
      const dependants = saved.role === "admin"
        ? await this.store.find("users", { municipalityId: saved.municipalityId! })
        : await this.store.find("users", { adminId: id });
      this.realtime.revoke([id, ...dependants.map((u) => u.id)]);
    }
    return saved;
  }
}
