import type { QueryClient } from "@tanstack/react-query";
import type { Appointment, AppointmentReservation } from "@vigia/contracts";
import type { CareDetail } from "../domain/gateway";

export async function applyAppointmentReservation(client: QueryClient, userId: string, reservation: AppointmentReservation) {
  const listKey = ["appointments", userId];
  const detailKey = ["appointment", reservation.id];
  // Discard responses started before the reservation was committed.
  await Promise.all([client.cancelQueries({ queryKey: listKey }), client.cancelQueries({ queryKey: detailKey })]);
  const reserve = (item: Appointment): Appointment => item.id === reservation.id && ["waiting", "called", "no_show"].includes(item.status)
    ? { ...item, status: "called", assignedTo: reservation.assignedTo } : item;
  client.setQueryData<Appointment[]>(listKey, (items) => items?.map(reserve));
  client.setQueryData<CareDetail>(detailKey, (detail) => detail ? { ...detail, appointment: reserve(detail.appointment) } : detail);
  await Promise.all([
    client.invalidateQueries({ queryKey: listKey }),
    client.invalidateQueries({ queryKey: detailKey }),
    client.invalidateQueries({ queryKey: ["queue-call-history", userId] }),
  ]);
}
