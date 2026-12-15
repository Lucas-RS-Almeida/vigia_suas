import type { AppointmentReservation } from "@vigia/contracts";

export interface Passwords {
  hash(value: string): Promise<string>;
  verify(hash: string, value: string): Promise<boolean>;
}
export interface Tokens {
  sign(sessionId: string, userId: string, expiresIn: number): string;
  verify(value: string): { sessionId: string; userId: string };
}
export interface Realtime {
  appointmentCalled?(reservation: AppointmentReservation, userIds: string[]): void;
  unitChanged?(unitId: string): void;
  notificationCreated?(notifications: { id: string; userId: string }[]): void;
  changed(userIds: string[]): void;
  revoke(userIds: string[]): void;
  endSession?(sessionId: string): void;
}
