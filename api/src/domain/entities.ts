import type {
  Municipality,
  Unit,
  Service,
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
  invitations: Invitation & { tokenHash: string };
  municipalities: Municipality;
  units: Unit & { waitingKey?: string | null };
  queueCalls: QueueCall;
  services: Service;
  users: User;
  assignments: UserAssignment;
  sessions: Session;
  appointments: Appointment;
  referrals: Referral;
  notifications: Notification;
  events: Event;
}
export type EntityName = keyof Entities;
