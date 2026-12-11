import type {
  Municipality,
  Unit,
  Service,
  Specialty,
  PublicUser,
  Appointment,
  Referral,
  Notification,
  Event,
  Invitation,
  QueueCall,
} from "@vigia/contracts";

export interface User extends Omit<PublicUser, "assignments"> {
  passwordHash: string;
  deletedAt?: string | null;
}
export interface UserAssignment {
  id: string;
  userId: string;
  unitId: string;
  serviceId: string;
}
export interface Session {
  id: string;
  userId: string;
  expiresAt: string;
  createdAt: string;
}
export interface Entities {
  invitations: Invitation & { tokenHash: string; tokenCiphertext?: string | null };
  municipalities: Municipality;
  units: Unit & { waitingKey?: string | null };
  queueCalls: QueueCall;
  services: Service;
  specialties: Specialty;
  users: User;
  assignments: UserAssignment;
  sessions: Session;
  appointments: Appointment;
  referrals: Referral;
  notifications: Notification;
  events: Event;
}
export type EntityName = keyof Entities;
