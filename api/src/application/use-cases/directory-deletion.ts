import type { PublicUser } from "@vigia/contracts";
import type { Store } from "../ports/store.js";
import { invariant } from "../../domain/errors.js";

// Called inside one transaction. Remove incoming references before their parents.
export async function deleteDirectoryScope(store: Store, actor: PublicUser, resource: "municipalities" | "units", id: string) {
  const target = await store.get(resource, id);
  invariant(target, 404, "Cadastro não encontrado.");
  const municipalityId = resource === "municipalities" ? id : (target as { municipalityId: string }).municipalityId;
  invariant(actor.role === "master" || (resource === "units" && actor.role === "admin" && actor.municipalityId === municipalityId), 403, "Você não pode excluir este cadastro.");
  await store.get("municipalities", municipalityId, true);
  const units = (await store.find("units", { municipalityId })).filter((row) => resource === "municipalities" || row.id === id).sort((a, b) => a.id.localeCompare(b.id));
  for (const unit of units) await store.get("units", unit.id, true);
  const unitIds = new Set(units.map((row) => row.id));
  const services = (await store.find("services", { municipalityId })).filter((row) => resource === "municipalities" || unitIds.has(row.unitId));
  const specialties = (await store.find("specialties", { municipalityId })).filter((row) => resource === "municipalities" || unitIds.has(row.unitId));
  const serviceIds = new Set(services.map((row) => row.id));
  const specialtyIds = new Set(specialties.map((row) => row.id));
  const cityUsers = await store.find("users", { municipalityId });
  const userIds = new Set(cityUsers.filter((row) => resource === "municipalities" || (row.unitId && unitIds.has(row.unitId)) || (row.specialtyId && specialtyIds.has(row.specialtyId))).map((row) => row.id));
  // Include dependants of a linked administrator, including inactive accounts.
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const user of cityUsers) if (user.adminId && userIds.has(user.adminId) && !userIds.has(user.id)) { userIds.add(user.id); expanded = true; }
  }
  invariant(!userIds.has(actor.id), 400, "Este cadastro contém sua conta. Solicite a exclusão a outro master.");
  const users = cityUsers.filter((row) => userIds.has(row.id));
  for (const user of users.sort((a, b) => a.id.localeCompare(b.id))) await store.get("users", user.id, true);
  const has = (set: Set<string>, value: string | null | undefined) => !!value && set.has(value);
  const cityAppointments = await store.find("appointments", { municipalityId });
  const referrals = await store.find("referrals", { municipalityId });
  const linkedAppointments = new Set(cityAppointments.filter((row) => resource === "municipalities" || unitIds.has(row.unitId) || has(serviceIds, row.serviceId) || has(specialtyIds, row.specialtyId) || userIds.has(row.createdBy) || has(userIds, row.assignedTo) || has(userIds, row.specialistId)).map((row) => row.id));
  for (const row of referrals) if (has(serviceIds, row.destinationServiceId) || has(specialtyIds, row.destinationSpecialtyId) || has(userIds, row.acceptedBy)) {
    linkedAppointments.add(row.appointmentId);
    if (row.nextAppointmentId) linkedAppointments.add(row.nextAppointmentId);
  }
  // Remove the complete related case so transfers cannot leave broken histories.
  const cases = new Set(cityAppointments.filter((row) => linkedAppointments.has(row.id)).map((row) => row.caseId));
  const appointments = cityAppointments.filter((row) => cases.has(row.caseId));
  const appointmentIds = new Set(appointments.map((row) => row.id));
  for (const row of referrals)
    if (resource === "municipalities" || appointmentIds.has(row.appointmentId) || has(appointmentIds, row.nextAppointmentId) || has(serviceIds, row.destinationServiceId) || has(specialtyIds, row.destinationSpecialtyId) || has(userIds, row.acceptedBy)) await store.remove("referrals", { id: row.id });
  for (const row of await store.find("notifications", { municipalityId }))
    if (resource === "municipalities" || has(unitIds, row.unitId) || has(appointmentIds, row.appointmentId) || userIds.has(row.userId)) await store.remove("notifications", { id: row.id });
  for (const row of await store.find("events", { municipalityId }))
    if (resource === "municipalities" || appointmentIds.has(row.appointmentId) || userIds.has(row.actorId)) await store.remove("events", { id: row.id });
  for (const row of await store.find("queueCalls"))
    if (unitIds.has(row.unitId) || appointmentIds.has(row.appointmentId) || has(serviceIds, row.serviceId) || has(specialtyIds, row.specialtyId) || userIds.has(row.calledBy) || has(userIds, row.specialistId)) await store.remove("queueCalls", { id: row.id });
  for (const row of appointments) await store.remove("appointments", { id: row.id });
  const emails = new Set(users.map((row) => row.email));
  for (const row of await store.find("invitations"))
    if (has(unitIds, row.unitId) || userIds.has(row.createdBy) || has(userIds, row.adminId) || emails.has(row.email)) await store.remove("invitations", { id: row.id });
  for (const row of await store.find("assignments"))
    if (unitIds.has(row.unitId) || serviceIds.has(row.serviceId) || userIds.has(row.userId)) await store.remove("assignments", { id: row.id });
  for (const user of users) await store.remove("sessions", { userId: user.id });
  // Remove municipal staff first, then administrators referenced by admin_id.
  for (const user of [...users].sort((a, b) => Number(a.role === "admin") - Number(b.role === "admin"))) await store.remove("users", { id: user.id });
  for (const row of services) await store.remove("services", { id: row.id });
  for (const row of specialties) await store.remove("specialties", { id: row.id });
  for (const row of units) await store.remove("units", { id: row.id });
  if (resource === "municipalities") await store.remove("municipalities", { id });
  return { userIds: [...userIds], unitIds: [...unitIds], deletedAppointments: appointments.length };
}
