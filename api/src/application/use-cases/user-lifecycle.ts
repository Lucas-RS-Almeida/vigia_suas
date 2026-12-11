import { v4 as uuid } from "uuid";
import type { Store } from "../ports/store.js";
import type { User } from "../../domain/entities.js";
import { invariant } from "../../domain/errors.js";

async function targets(store: Store, target: User) {
  invariant(target.role !== "admin" || target.municipalityId, 403, "Administrador sem município vinculado.");
  return (target.role === "admin" ? await store.find("users", { municipalityId: target.municipalityId! }) : [target])
    .filter((user) => !user.deletedAt).sort((a, b) => a.id.localeCompare(b.id));
}

export async function changeUserAccess(store: Store, target: User, active: boolean) {
  const users = await targets(store, target);
  for (const user of users) {
    await store.get("users", user.id, true);
    await store.update("users", user.id, { active });
    await store.remove("sessions", { userId: user.id });
  }
  return users.map((user) => user.id);
}

export async function deleteUserAccounts(store: Store, target: User) {
  const users = await targets(store, target);
  const ids = new Set(users.map((user) => user.id));
  const emails = new Set(users.map((user) => user.email));
  const deletedAt = new Date().toISOString();
  // Preserve anonymous references required by care history and foreign keys.
  for (const id of ids) {
    await store.get("users", id, true);
    await store.remove("sessions", { userId: id });
    await store.remove("assignments", { userId: id });
    await store.remove("notifications", { userId: id });
    await store.update("users", id, {
      name: "Conta excluída", email: `deleted-${id}@deleted.invalid`, passwordHash: "deleted:" + uuid(),
      active: false, deletedAt, specialty: null, specialtyId: null, room: null,
    });
  }
  for (const invitation of await store.find("invitations")) {
    if (ids.has(invitation.createdBy) || (invitation.adminId && ids.has(invitation.adminId)) || emails.has(invitation.email))
      await store.update("invitations", invitation.id, { revokedAt: deletedAt, email: `deleted-${invitation.id}@deleted.invalid` });
  }
  return [...ids];
}
