import { v4 as uuid } from "uuid";
import {
  municipalitySchema,
  unitSchema,
  serviceSchema,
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

export class DirectoryService {
  constructor(
    private store: Store,
    private passwords: Passwords,
    private realtime: Realtime,
    private localities: Localities,
  ) {}
  async catalog(actor: PublicUser) {
    const filter =
      actor.role === "master" ? {} : { municipalityId: actor.municipalityId! };
    const allMunicipalities = await this.store.find("municipalities");
    return {
      municipalities: allMunicipalities.filter(
        (m) => actor.role === "master" || m.id === actor.municipalityId,
      ),
      units: (await this.store.find("units", filter)).filter((u) => actor.role !== "receptionist" || u.id === actor.unitId)
        .map(({ waitingKey: _, ...unit }) => unit),
      services: (await this.store.find("services", filter)).filter((s) => actor.role !== "receptionist" || s.unitId === actor.unitId),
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
      users.map(async ({ passwordHash: _, ...u }) => ({
        ...u,
        assignments: (
          await this.store.find("assignments", { userId: u.id })
        ).map(({ unitId, serviceId }) => ({ unitId, serviceId })),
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
          "Município não encontrado.",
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
    const data = unitSchema.parse(input);
    return this.store.transaction(async (tx) => {
      const previous = id ? await tx.get("units", id, true) : undefined;
      if (id) invariant(previous, 404, "Unidade não encontrada.");
      const municipalityId =
        previous?.municipalityId ??
        (actor.role === "master" ? data.municipalityId : actor.municipalityId);
      invariant(municipalityId, 400, "Selecione o município.");
      policy.municipality(actor, municipalityId);
      invariant(
        (await tx.get("municipalities", municipalityId))?.active,
        400,
        "Município inativo.",
      );
      const values = {
        name: data.name,
        address: data.address,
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
    const data = serviceSchema.parse(input);
    return this.store.transaction(async (tx) => {
      const unit = await tx.get("units", data.unitId);
      invariant(unit?.active, 400, "Selecione uma unidade ativa.");
      policy.municipality(actor, unit.municipalityId);
      const previous = id ? await tx.get("services", id, true) : undefined;
      if (id) invariant(previous, 404, "Serviço não encontrado.");
      if (previous)
        invariant(
          previous.unitId === unit.id,
          400,
          "O serviço permanece vinculado à unidade de criação.",
        );
      const values = { ...data, municipalityId: unit.municipalityId };
      return previous
        ? tx.update("services", previous.id, values)
        : tx.insert("services", { ...values, id: uuid() });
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
      await tx.get("users", actor.id, true);
      const previous = id
        ? await tx.get("users", id, id !== actor.id)
        : undefined;
      if (id) invariant(previous, 404, "Usuário não encontrado.");
      if (actor.role === "admin") {
        invariant(
          isMunicipalStaff(data.role) &&
            (!previous ||
              (isMunicipalStaff(previous.role) && previous.adminId === actor.id)),
          403,
          "Você pode gerenciar atendentes e recepcionistas vinculados a você.",
        );
      }
      const selectedMunicipality = location ? await resolveMunicipality(tx, location) : null;
      if (selectedMunicipality && data.municipalityId)
        invariant(selectedMunicipality.id === data.municipalityId, 400, "O município informado não corresponde à seleção do IBGE.");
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
          "Nível e município são definidos na criação. Desative o acesso anterior e crie o novo vínculo.",
        );
      }
      invariant(
        id !== actor.id || data.active,
        400,
        "Você precisa manter seu próprio acesso ativo.",
      );
      if (municipalityId) {
        const municipality = await tx.get("municipalities", municipalityId);
        invariant(
          municipality && (municipality.active || previous || (selectedMunicipality && actor.role === "master")),
          400,
          "Selecione um município ativo.",
        );
      }
      if (data.role !== "master")
        invariant(municipalityId, 400, "Selecione o município.");
      if (isMunicipalStaff(data.role)) {
        const admin = adminId ? await tx.get("users", adminId) : undefined;
        invariant(
          admin &&
            admin.role === "admin" &&
            admin.municipalityId === municipalityId &&
            (admin.active || previous?.adminId === admin.id),
          400,
          "Selecione um admin ativo do município.",
        );
        invariant(
          data.role === "receptionist" || data.assignments.length,
          400,
          "Vincule ao menos uma unidade e serviço.",
        );
      }
      const duplicate = (await tx.find("users", { email: data.email }))[0];
      if (data.role === "receptionist") {
        const unit = data.unitId ? await tx.get("units", data.unitId) : undefined;
        invariant(unit?.active && unit.municipalityId === municipalityId, 400, "Selecione uma unidade ativa do município para a recepção.");
      }
      invariant(
        !duplicate || duplicate.id === id,
        409,
        "Este e-mail já está cadastrado.",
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
            service.unitId === unit.id &&
            service.municipalityId === municipalityId &&
            ((service.active && unit.active) ||
              previousAssignments.some(
                (a) => a.serviceId === service.id && a.unitId === unit.id,
              )),
          400,
          "Há um vínculo de unidade/serviço inválido.",
        );
      }
      invariant(
        previous || passwordHash,
        400,
        "Informe uma senha com ao menos 10 caracteres.",
      );
      const values = {
        unitId: data.role === "receptionist" ? data.unitId! : null,
        name: data.name,
        email: data.email,
        role: data.role,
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
      for (const assignment of data.role === "attendant"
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
      if (previous) await tx.remove("sessions", { userId: user.id });
      const { passwordHash: _, ...safe } = user;
      return {
        ...safe,
        assignments: data.role === "attendant" ? data.assignments : [],
      };
    });
    if (id) {
      const dependants = await this.store.find("users", { adminId: id });
      this.realtime.revoke([id, ...dependants.map((u) => u.id)]);
    }
    return saved;
  }
}
