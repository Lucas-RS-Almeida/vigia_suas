import { createHash, randomBytes } from "node:crypto";
import { v4 as uuid } from "uuid";
import { invitationSchema, isMunicipalStaff, type PublicUser } from "@vigia/contracts";
import type { Store } from "../ports/store.js";
import { invariant } from "../../domain/errors.js";
import { AccessPolicy } from "./access-policy.js";

export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
export class InvitationService {
  constructor(private store: Store) {}
  async valid(token: string, store = this.store, lock = false) {
    invariant(/^[a-f0-9]{64}$/.test(token), 410, "Convite inválido, expirado ou já utilizado.");
    const found = (await store.find("invitations", { tokenHash: tokenHash(token) }))[0];
    const invitation = found ? await store.get("invitations", found.id, lock) : undefined;
    invariant(invitation && !invitation.usedAt && !invitation.revokedAt &&
      new Date(invitation.expiresAt).getTime() > Date.now(), 410, "Convite inválido, expirado ou já utilizado.");
    const creator = await store.get("users", invitation.createdBy);
    invariant(creator?.active && creator.role === "master", 410, "O responsável pelo convite não está mais ativo.");
    return invitation;
  }
  async details(token: string) {
    const invite = await this.valid(token);
    const admin = invite.adminId ? await this.store.get("users", invite.adminId) : undefined;
    if (isMunicipalStaff(invite.role)) invariant(admin?.active && admin.role === "admin", 410, "Administrador do convite indisponível.");
    const unit = invite.unitId ? await this.store.get("units", invite.unitId) : undefined;
    if (invite.role === "receptionist") invariant(unit?.active && unit.municipalityId === admin?.municipalityId, 410, "A unidade da recepção precisa ser definida em um novo convite.");
    return {
      unit: unit ?? null,
      email: invite.email, role: invite.role, expiresAt: invite.expiresAt,
      municipality: admin?.municipalityId ? (await this.store.get("municipalities", admin.municipalityId)) ?? null : null,
    };
  }
  async list(actor: PublicUser) {
    new AccessPolicy(this.store).master(actor);
    return (await this.store.find("invitations")).map(({ tokenHash: _, ...invite }) => invite)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async create(actor: PublicUser, input: unknown) {
    new AccessPolicy(this.store).master(actor);
    const data = invitationSchema.parse(input);
    invariant(!(await this.store.find("users", { email: data.email })).length, 409, "Este e-mail já possui usuário cadastrado.");
    if (isMunicipalStaff(data.role)) {
      const admin = await this.store.get("users", data.adminId!);
      invariant(admin?.active && admin.role === "admin", 400, "Selecione um administrador ativo.");
      if (data.role === "receptionist") {
        const unit = data.unitId ? await this.store.get("units", data.unitId) : undefined;
        invariant(unit?.active && unit.municipalityId === admin.municipalityId, 400, "Selecione uma unidade ativa do município do administrador.");
      }
    }
    const token = randomBytes(32).toString("hex");
    const invite = await this.store.insert("invitations", {
      unitId: data.role === "receptionist" ? data.unitId! : null,
      id: uuid(), tokenHash: tokenHash(token), email: data.email, role: data.role,
      adminId: isMunicipalStaff(data.role) ? data.adminId! : null,
      createdBy: actor.id, createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + data.validHours * 3600000).toISOString(), usedAt: null, revokedAt: null,
    });
    const { tokenHash: _, ...safe } = invite;
    return { invitation: safe, token };
  }
  async revoke(actor: PublicUser, id: string) {
    new AccessPolicy(this.store).master(actor);
    return this.store.transaction(async (tx) => {
      const invite = await tx.get("invitations", id, true);
      invariant(invite, 404, "Convite não encontrado.");
      invariant(!invite.usedAt, 409, "O convite já foi utilizado.");
      await tx.update("invitations", id, { revokedAt: new Date().toISOString() });
      return { ok: true };
    });
  }
}
