import { z } from "zod";

export const roleSchema = z.enum(["master", "admin", "attendant", "receptionist", "coordinator"]);
export type Role = z.infer<typeof roleSchema>;
export const profileSchema = z.object({
  firstName: z.string().trim().min(1).max(75),
  lastName: z.string().trim().min(1).max(74),
  email: z.email().max(254).transform((value) => value.toLowerCase()),
  currentPassword: z.string().max(128).optional(),
}).strict();
export type ProfileInput = z.infer<typeof profileSchema>;
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(10).max(128),
  confirmPassword: z.string().min(1).max(128),
}).strict().refine((value) => value.newPassword === value.confirmPassword, "A confirmação não corresponde à nova senha.")
  .refine((value) => value.currentPassword !== value.newPassword, "Escolha uma senha diferente da atual.");
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export const deleteAccountSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  confirmation: z.literal("EXCLUIR"),
}).strict();
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;
export const canCreateAppointment = (role?: Role) => role === "receptionist";
export const canManageUsers = (role?: Role) => role === "master" || role === "admin";
export const canProvideCare = (role?: Role) => role === "admin" || role === "attendant";
export const isMunicipalStaff = (role: Role) => role === "attendant" || role === "receptionist" || role === "coordinator";
export const statusSchema = z.enum([
  "waiting",
  "called",
  "no_show",
  "in_progress",
  "completed",
  "referred",
]);
export const outcomeSchema = z.enum(["resolved", "partial", "unresolved"]);
export type Status = z.infer<typeof statusSchema>;
export type Outcome = z.infer<typeof outcomeSchema>;
const id = z.uuid();
const name = z.string().trim().min(2).max(150);
const optionalText = z.string().trim().max(1500).default("");
export const loginSchema = z.object({
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  password: z.string().min(1).max(128),
  remember: z.boolean().default(true),
});
export const registrationSchema = z.object({
  name,
  email: z.email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(10).max(128),
  token: z.string().regex(/^[a-f0-9]{64}$/),
  state: z.string().regex(/^[A-Z]{2}$/).optional(),
  ibgeCode: z.string().regex(/^\d{7}$/).optional(),
}).strict();
export type RegistrationInput = z.infer<typeof registrationSchema>;
export const invitationSchema = z.object({
  email: z.email().max(254).transform((v) => v.toLowerCase()),
  role: z.enum(["master", "admin", "attendant", "receptionist", "coordinator"]).default("admin"),
  adminId: id.nullish(),
  unitId: id.nullish(),
  validHours: z.number().int().min(1).max(720).default(72),
}).refine((v) => !isMunicipalStaff(v.role) || !!v.adminId, "Selecione o administrador responsável.")
  .refine((v) => !isMunicipalStaff(v.role) || !!v.unitId, "Selecione a unidade do usuário.");
export type InvitationInput = z.infer<typeof invitationSchema>;
export interface Invitation {
  canRecoverLink?: boolean;
  unitId?: string | null;
  id: string;
  email: string;
  role: Role;
  adminId: string | null;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
}
export interface InvitationDetails {
  unit?: Unit | null;
  email: string;
  role: Role;
  expiresAt: string;
  municipality: Municipality | null;
}
export interface IbgeState { id: number; sigla: string; nome: string }
export interface IbgeMunicipality { id: number; nome: string }
export function todayInBrazil(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}
export function municipalityAccess(m: Municipality, _today?: string) {
  if (!m.active) return "inactive";
  return "active";
}
export const municipalitySchema = z.object({
  name,
  state: z
    .string()
    .trim()
    .regex(/^[A-Z]{2}$/),
  active: z.boolean().default(true),
  ibgeCode: z.string().regex(/^\d{7}$/).nullish(),
});
export const unitSchema = z.object({
  name,
  address: z.string().trim().max(250).default(""),
  priorityGroups: z.array(z.string().trim().min(2).max(80)).max(20).default([])
    .refine((groups) => new Set(groups.map((group) => group.toLocaleLowerCase("pt-BR"))).size === groups.length, "Não repita grupos prioritários."),
  municipalityId: id.optional(),
  active: z.boolean().default(true),
});
export const serviceSchema = z.object({
  name,
  unitId: id,
  specialtyId: id.nullish(),
  room: z.string().trim().max(80).nullable().default(null),
  active: z.boolean().default(true),
});
export const specialtySchema = z.object({
  name,
  unitId: id,
  rooms: z.array(z.string().trim().min(1).max(80)).min(1).max(50),
  active: z.boolean().default(true),
  services: z.array(z.object({ id: id.optional(), name, active: z.boolean().default(true) })).min(1).max(100),
}).refine((value) => new Set(value.rooms.map((room) => room.toLocaleLowerCase("pt-BR"))).size === value.rooms.length, "Não repita salas nesta especialidade.");
export const assignmentSchema = z.object({ unitId: id, serviceId: id });
export const userSchema = z.object({
  unitId: id.nullish(),
  specialtyId: id.nullish(),
  specialty: z.string().trim().max(100).nullish(),
  room: z.string().trim().max(80).nullish(),
  name,
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  password: z.string().min(10).max(128).optional(),
  role: roleSchema,
  municipalityId: id.nullish(),
  state: z.string().regex(/^[A-Z]{2}$/).optional(),
  ibgeCode: z.string().regex(/^\d{7}$/).optional(),
  adminId: id.nullish(),
  active: z.boolean().default(true),
  assignments: z.array(assignmentSchema).max(100).default([]),
}).refine((v) => isMunicipalStaff(v.role) ? !!v.unitId : true, "Selecione a unidade do usuário.");
export function formatDocument(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 14);
  if (digits.length <= 11) return digits
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3}\.\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  return digits
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2}\.\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1/$2")
    .replace(/(\d{4})(\d{1,2})$/, "$1-$2");
}
export const appointmentSchema = z.object({
  citizenName: name,
  cpf: z
    .string()
    .transform((v) => v.replace(/\D/g, ""))
    .refine((v) => /^(?:\d{11}|\d{14})$/.test(v), "Informe os 11 dígitos do CPF ou os 14 dígitos do CNPJ."),
  demand: z.string().trim().min(3).max(180),
  description: z.string().trim().min(5).max(3000),
  unitId: id,
  specialtyId: id.nullish(),
  specialistId: id.nullish(),
  serviceId: id.nullish(),
  priority: z.enum(["standard", "priority"]).default("standard"),
  priorityGroup: z.string().trim().min(2).max(80).nullish(),
  requestId: id,
}).refine((value) => !!value.specialtyId || !!value.specialistId || !!value.serviceId, "Selecione a especialidade.");
export const resultSchema = z
  .object({
    outcome: outcomeSchema,
    notes: z.string().trim().min(5).max(5000),
    providedServiceId: id.optional(),
    action: z.enum(["complete", "refer"]).default("complete"),
    destinationSpecialtyId: id.optional(),
    destinationServiceId: id.optional(),
    referralReason: z.string().trim().min(5).max(3000).optional(),
  })
  .superRefine((v, ctx) => {
    if (
      v.action === "refer" &&
      (!(v.destinationSpecialtyId || v.destinationServiceId) || !v.referralReason)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Selecione a especialidade de destino e informe o motivo.",
      });
    }
  });
export const periodSchema = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    municipalityId: id.optional(),
    unitId: id.optional(),
    serviceId: id.optional(),
  })
  .refine(
    (v) => !v.from || !v.to || v.from <= v.to,
    "O início precisa ser anterior ao fim.",
  );
export type Assignment = z.infer<typeof assignmentSchema>;
export interface PublicUser {
  unitId?: string | null;
  specialtyId?: string | null;
  specialty?: string | null;
  room?: string | null;
  id: string;
  name: string;
  email: string;
  role: Role;
  municipalityId: string | null;
  adminId: string | null;
  active: boolean;
  assignments: Assignment[];
}
export interface Municipality {
  id: string;
  name: string;
  state: string;
  active: boolean;
  ibgeCode?: string | null;
  accessStartsOn?: string | null;
  accessEndsOn?: string | null;
}
export interface Unit {
  priorityGroups?: string[];
  id: string;
  name: string;
  municipalityId: string;
  address: string;
  active: boolean;
}
export interface Service {
  id: string;
  name: string;
  municipalityId: string;
  unitId: string;
  specialtyId?: string | null;
  room?: string | null;
  active: boolean;
}
export interface Specialty {
  id: string;
  name: string;
  unitId: string;
  municipalityId: string;
  rooms: string[];
  active: boolean;
}
export interface SpecialistOption {
  id: string;
  name: string;
}
export interface Appointment {
  priorityGroup?: string | null;
  id: string;
  municipalityId: string;
  caseId: string;
  requestId: string;
  protocol: string;
  ticket: number;
  citizenName: string;
  cpf: string;
  demand: string;
  description: string;
  unitId: string;
  serviceId: string | null;
  specialtyId?: string | null;
  specialistId?: string | null;
  room?: string | null;
  status: Status;
  priority: "standard" | "priority";
  assignedTo: string | null;
  createdBy: string;
  outcome: Outcome | null;
  notes: string | null;
  createdAt: string;
  startedAt: string | null;
  closedAt: string | null;
}
export interface AppointmentReservation {
  id: string;
  status: "called";
  assignedTo: string;
}
export function isAppointmentReservedForAnother(actor: Pick<PublicUser, "id" | "role"> | null | undefined, item: Pick<Appointment, "status" | "assignedTo">) {
  return actor?.role === "attendant" && ["called", "in_progress"].includes(item.status) && item.assignedTo !== actor.id;
}
export interface Referral {
  id: string;
  municipalityId: string;
  appointmentId: string;
  destinationSpecialtyId?: string | null;
  destinationServiceId: string | null;
  reason: string;
  status: "pending" | "accepted";
  acceptedBy: string | null;
  nextAppointmentId: string | null;
  createdAt: string;
  acceptedAt: string | null;
}
export interface Notification {
  unitId?: string | null;
  id: string;
  municipalityId: string;
  userId: string;
  title: string;
  message: string;
  appointmentId: string | null;
  readAt: string | null;
  createdAt: string;
}
export interface Event {
  id: string;
  municipalityId: string;
  caseId: string;
  appointmentId: string;
  actorId: string;
  title: string;
  detail: string;
  createdAt: string;
}
export interface QueueCall {
  id: string;
  appointmentId: string;
  unitId: string;
  serviceId: string | null;
  specialtyId?: string | null;
  specialistId?: string | null;
  ticket: number;
  destination: string;
  calledBy: string;
  calledAt: string;
  closedAt: string | null;
  result: "called" | "arrived" | "missed" | "recalled";
}
export interface BoardCall {
  id: string; ticket: number; serviceName: string; destination: string; calledAt: string;
  result: QueueCall["result"];
}
export interface QueueCallHistoryItem {
  id: string;
  appointmentId: string;
  ticket: number;
  serviceId: string | null;
  specialistId?: string | null;
  serviceName: string;
  destination: string;
  calledAt: string;
  result: QueueCall["result"];
}
export interface WaitingBoard {
  unit: { id: string; name: string; municipality: string };
  updatedAt: string;
  current: BoardCall[];
  history: BoardCall[];
  queue: { ticket: number; serviceId: string | null; specialistId?: string | null; serviceName: string; position: number; priority: "standard" | "priority" }[];
}
export const callSchema = z.object({ destination: z.string().trim().min(1).max(80).default("Recepção") });
export const noShowSchema = callSchema.extend({ callNext: z.boolean().default(true) });
export const compareQueue = (a: Pick<Appointment, "priority" | "createdAt" | "ticket">, b: Pick<Appointment, "priority" | "createdAt" | "ticket">) =>
  Number(b.priority === "priority") - Number(a.priority === "priority") || a.createdAt.localeCompare(b.createdAt) || a.ticket - b.ticket;
export interface Catalog {
  municipalities: Municipality[];
  units: Unit[];
  services: Service[];
  specialties: Specialty[];
}
export interface Report {
  total: number;
  withResult: number;
  waiting: number;
  inProgress: number;
  referrals: number;
  units: {
    name: string;
    total: number;
    withResult: number;
    referrals: number;
  }[];
  outcomes: { name: string; total: number }[];
  demands: { name: string; total: number }[];
  period: { from?: string; to?: string };
}
export const roleLabels: Record<Role, string> = {
  receptionist: "Recepcionista",
  coordinator: "Coordenador",
  master: "Master",
  admin: "Admin municipal",
  attendant: "Atendente",
};
export const statusLabels: Record<Status, string> = {
  called: "Senha chamada",
  no_show: "Não compareceu",
  waiting: "Aguardando",
  in_progress: "Em atendimento",
  completed: "Concluído",
  referred: "Encaminhado",
};
export const outcomeLabels: Record<Outcome, string> = {
  resolved: "Resolvido",
  partial: "Parcialmente atendido",
  unresolved: "Não atendido",
};
