import type {
  Appointment,
  Catalog,
  Event,
  Notification,
  PublicUser,
  Referral,
  Report,
  RegistrationInput,
  WaitingBoard,
  QueueCallHistoryItem,
  SpecialistOption,
  Specialty,
  Invitation, InvitationDetails, InvitationInput, IbgeState, IbgeMunicipality,
} from "@vigia/contracts";
export type ReferralView = Referral & {
  originLabel?: string;
  destinationLabel?: string;
  origin: Appointment;
  canReceive: boolean;
};
export interface CareDetail {
  appointment: Appointment;
  specialist?: Pick<PublicUser, "id" | "name" | "specialty"> | null;
  events: Event[];
  referrals: Referral[];
}
export interface Gateway {
  specialists(unitId: string): Promise<SpecialistOption[]>;
  queueCallHistory(): Promise<QueueCallHistoryItem[]>;
  waitingBoard(key: string): Promise<WaitingBoard>;
  waitingLink(unitId: string, rotate?: boolean): Promise<{ path: string }>;
  call(id: string, destination: string): Promise<Appointment>;
  callNext(serviceId: string, destination: string): Promise<Appointment | null>;
  callNextForSpecialist(destination: string): Promise<Appointment | null>;
  noShow(id: string, destination: string): Promise<{ missed: Appointment; next: Appointment | null }>;
  states(): Promise<IbgeState[]>;
  municipalitiesByState(state: string): Promise<IbgeMunicipality[]>;
  invitation(token: string): Promise<InvitationDetails>;
  invitations(): Promise<Invitation[]>;
  invitationLink(id: string): Promise<{ token: string }>;
  renewInvitationLink(id: string): Promise<{ token: string }>;
  createInvitation(data: InvitationInput): Promise<{ invitation: Invitation; token: string }>;
  revokeInvitation(id: string): Promise<unknown>;
  register(data: RegistrationInput): Promise<{ message: string }>;
  me(): Promise<PublicUser>;
  updateProfile(data: import("@vigia/contracts").ProfileInput): Promise<PublicUser>;
  changePassword(data: import("@vigia/contracts").ChangePasswordInput): Promise<void>;
  deleteAccount(data: import("@vigia/contracts").DeleteAccountInput): Promise<void>;
  login(data: {
    email: string;
    password: string;
    remember: boolean;
  }): Promise<PublicUser>;
  logout(): Promise<void>;
  catalog(): Promise<Catalog>;
  users(): Promise<PublicUser[]>;
  deleteDirectory(resource: "municipalities" | "units", id: string, confirmation: string): Promise<{ deletedUsers: number; deletedAppointments: number }>;
  manageUser(id: string, action: "delete" | "block" | "unblock"): Promise<{ affected: number }>;
  save(
    resource: "users" | "municipalities" | "units" | "services",
    body: unknown,
    id?: string,
  ): Promise<unknown>;
  saveSpecialty(body: unknown, id?: string): Promise<Specialty>;
  appointments(): Promise<Appointment[]>;
  deleteAppointment(id: string): Promise<void>;
  createAppointment(data: unknown): Promise<Appointment>;
  detail(id: string): Promise<CareDetail>;
  start(id: string): Promise<Appointment>;
  finish(id: string, data: unknown): Promise<Appointment>;
  referrals(): Promise<ReferralView[]>;
  referralHistory(id: string): Promise<Event[]>;
  accept(id: string): Promise<Appointment>;
  notifications(): Promise<Notification[]>;
  read(id: string): Promise<void>;
  readAllNotifications(): Promise<{ ids: string[]; readAt: string }>;
  report(filters: Record<string, string>): Promise<Report>;
}
