import { v4 as uuid } from "uuid";
import { loginSchema, registrationSchema, isMunicipalStaff, profileSchema, changePasswordSchema, deleteAccountSchema, type PublicUser } from "@vigia/contracts";
import type { Store } from "../ports/store.js";
import type { Passwords, Tokens, Realtime } from "../ports/security.js";
import { AccessPolicy } from "./access-policy.js";
import { invariant } from "../../domain/errors.js";
import type { Localities } from "../ports/localities.js";
import { InvitationService } from "./invitation-service.js";
import { resolveMunicipality, validateLocation } from "./municipality-resolver.js";

import { deleteUserAccounts } from "./user-lifecycle.js";

export class AuthService {
  constructor(
    private store: Store,
    private passwords: Passwords,
    private tokens: Tokens,
    private realtime: Realtime,
    private localities: Localities,
  ) {}
  async deleteAccount(actor: PublicUser, sessionId: string, input: unknown) {
    const data = deleteAccountSchema.parse(input);
    const deleted = await this.store.transaction(async (tx) => {
      const current = await tx.get("users", actor.id, true);
      const session = await tx.get("sessions", sessionId);
      invariant(current?.active && !current.deletedAt && session?.userId === actor.id && Date.parse(session.expiresAt) > Date.now(), 401, "Entre novamente para excluir sua conta.");
      invariant(await this.passwords.verify(current.passwordHash, data.currentPassword), 400, "A senha atual est� incorreta.");
      return deleteUserAccounts(tx, current);
    });
    this.realtime.revoke(deleted);
    const managers = (await this.store.find("users", { active: true })).filter((item) => item.role === "master" || (actor.municipalityId && item.municipalityId === actor.municipalityId));
    this.realtime.changed(managers.map((item) => item.id));
  }
  async updateProfile(actor: PublicUser, sessionId: string, input: unknown) {
    const data = profileSchema.parse(input);
    const revoked = await this.store.transaction(async (tx) => {
      const current = await tx.get("users", actor.id, true);
      const session = await tx.get("sessions", sessionId);
      invariant(current?.active && session?.userId === actor.id && Date.parse(session.expiresAt) > Date.now(), 401, "Entre novamente para atualizar sua conta.");
      const emailChanged = data.email !== current.email;
      if (emailChanged) invariant(data.currentPassword && await this.passwords.verify(current.passwordHash, data.currentPassword), 400, "Informe a senha atual para alterar o e-mail.");
      invariant(!(await tx.find("users", { email: data.email })).some((item) => item.id !== actor.id), 409, "Este e-mail j� est� em uso.");
      await tx.update("users", actor.id, { name: `${data.firstName} ${data.lastName}`, email: data.email });
      const sessions = emailChanged ? (await tx.find("sessions", { userId: actor.id })).filter((item) => item.id !== sessionId) : [];
      for (const item of sessions) await tx.remove("sessions", { id: item.id });
      return sessions;
    });
    for (const session of revoked) this.realtime.endSession?.(session.id);
    this.realtime.changed([actor.id]);
    return new AccessPolicy(this.store).principal(actor.id);
  }
  async changePassword(actor: PublicUser, sessionId: string, input: unknown) {
    const data = changePasswordSchema.parse(input);
    const revoked = await this.store.transaction(async (tx) => {
      const current = await tx.get("users", actor.id, true);
      const session = await tx.get("sessions", sessionId);
      invariant(current?.active && session?.userId === actor.id && Date.parse(session.expiresAt) > Date.now(), 401, "Entre novamente para alterar sua senha.");
      invariant(await this.passwords.verify(current.passwordHash, data.currentPassword), 400, "A senha atual est� incorreta.");
      await tx.update("users", actor.id, { passwordHash: await this.passwords.hash(data.newPassword) });
      const sessions = (await tx.find("sessions", { userId: actor.id })).filter((item) => item.id !== sessionId);
      for (const item of sessions) await tx.remove("sessions", { id: item.id });
      return sessions;
    });
    for (const session of revoked) this.realtime.endSession?.(session.id);
  }
  async register(input: unknown) {
    const data = registrationSchema.parse(input);
    const invitations = new InvitationService(this.store);
    const invitation = await invitations.valid(data.token);
    invariant(invitation.email === data.email, 400, "Use o e-mail para o qual o convite foi criado.");
    if (invitation.role !== "master")
      invariant(data.state && data.ibgeCode, 400, "Selecione o estado e o munic�pio.");
    const location = invitation.role === "master" ? null
      : await validateLocation(this.localities, data.state!, data.ibgeCode!);
    const passwordHash = await this.passwords.hash(data.password);
    await this.store.transaction(async (tx) => {
      // Serialize registrations from this issuer and consume the token under a row lock.
      await tx.get("users", invitation.createdBy, true);
      const current = await invitations.valid(data.token, tx, true);
      invariant(!(await tx.find("users", { email: data.email })).length, 409, "Este e-mail j� possui cadastro.");
      const municipality = current.role === "master" ? null : await resolveMunicipality(tx, location!);
      if (isMunicipalStaff(current.role)) {
        invariant(municipality, 400, "Selecione o munic�pio.");
        const admin = current.adminId ? await tx.get("users", current.adminId) : undefined;
        invariant(admin?.active && admin.role === "admin" && admin.municipalityId === municipality.id,
          400, "Selecione o munic�pio do administrador respons�vel pelo convite.");
      }
      if (isMunicipalStaff(current.role)) {
        invariant(municipality, 400, "Selecione o munic�pio.");
        const unit = current.unitId ? await tx.get("units", current.unitId) : undefined;
        invariant(unit?.active && unit.municipalityId === municipality.id, 400, "O convite precisa de uma unidade ativa neste munic�pio. Solicite um novo convite.");
      }
      await tx.insert("users", {
        // The unit is fixed by the invitation, never selected by the invitee.
        unitId: isMunicipalStaff(current.role) ? current.unitId : null,
        id: uuid(), name: data.name, email: data.email, passwordHash,
        role: current.role, active: true, municipalityId: municipality?.id ?? null, adminId: current.role === "master" ? null : current.adminId,
      });
      await tx.update("invitations", current.id, { usedAt: new Date().toISOString() });
    });
    return { message: invitation.role === "master" ? "Cadastro master conclu�do. Acesse o sistema com seu e-mail e senha."
      : "Cadastro conclu�do. O convite foi encerrado. O acesso depende da libera��o e do per�odo contratado do munic�pio; atendentes precisam dos v�nculos de servi�o." };
  }
  async login(input: unknown) {
    const data = loginSchema.parse(input);
    const user = (await this.store.find("users", { email: data.email }))[0];
    invariant(
      user?.active &&
        (await this.passwords.verify(user.passwordHash, data.password)),
      401,
      "E-mail ou senha inv�lidos.",
    );
    const actor = await new AccessPolicy(this.store).principal(user.id);
    const seconds = data.remember ? 7 * 86400 : 12 * 3600;
    const session = {
      id: uuid(),
      userId: user.id,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + seconds * 1000).toISOString(),
    };
    await this.store.transaction(async (tx) => {
      await tx.get("users", user.id, true);
      // Revalidate after obtaining the lock in case a concurrent administrator revoked access.
      const current = await tx.get("users", user.id);
      invariant(
        current?.active && current.passwordHash === user.passwordHash,
        401,
        "Acesso atualizado. Entre novamente.",
      );
      for (const prior of await tx.find("sessions", { userId: user.id })) {
        if (new Date(prior.expiresAt).getTime() < Date.now())
          await tx.remove("sessions", { id: prior.id });
      }
      await tx.insert("sessions", session);
    });
    return {
      user: actor,
      token: this.tokens.sign(session.id, user.id, seconds),
      maxAge: data.remember ? seconds : undefined,
    };
  }
  async authenticate(token?: string) {
    invariant(token, 401, "Entre para continuar.");
    let claims: { sessionId: string; userId: string };
    try {
      claims = this.tokens.verify(token);
    } catch {
      invariant(false, 401, "Sua sess�o expirou. Entre novamente.");
    }
    const session = await this.store.get("sessions", claims.sessionId);
    invariant(
      session &&
        session.userId === claims.userId &&
        new Date(session.expiresAt).getTime() > Date.now(),
      401,
      "Sua sess�o expirou. Entre novamente.",
    );
    return {
      user: await new AccessPolicy(this.store).principal(session.userId),
      sessionId: session.id,
    };
  }
  async logout(sessionId: string, userId: string) {
    await this.store.remove("sessions", { id: sessionId, userId });
    this.realtime.endSession?.(sessionId);
  }
}
