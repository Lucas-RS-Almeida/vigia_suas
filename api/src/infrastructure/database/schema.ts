import {
  pgTable,
  text,
  uuid,
  boolean,
  integer,
  timestamp,
  date,
  pgEnum,
  uniqueIndex,
  index,
  check,
  foreignKey,
  unique,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const roles = pgEnum("user_role", ["master", "admin", "attendant", "receptionist", "coordinator"]);
export const states = pgEnum("appointment_status", [
  "waiting",
  "called",
  "no_show",
  "in_progress",
  "completed",
  "referred",
]);
export const outcomes = pgEnum("appointment_outcome", [
  "resolved",
  "partial",
  "unresolved",
]);
export const priorities = pgEnum("priority", ["standard", "priority"]);
const time = (name: string) =>
  timestamp(name, { mode: "string", withTimezone: true });

export const municipalities = pgTable("municipalities", {
  id: uuid().primaryKey(),
  name: text().notNull(),
  state: text().notNull(),
  active: boolean().notNull().default(true),
  ticketCounter: integer().notNull().default(0),
  ticketCounterDate: date("ticket_counter_date", { mode: "string" }),
  ibgeCode: text("ibge_code").unique(),
  accessStartsOn: date("access_starts_on", { mode: "string" }),
  accessEndsOn: date("access_ends_on", { mode: "string" }),
}, (t) => [check("municipality_access_period", sql`${t.accessStartsOn} IS NULL OR ${t.accessEndsOn} IS NULL OR ${t.accessStartsOn} <= ${t.accessEndsOn}`)]);

export const invitations = pgTable("invitations", {
  unitId: uuid("unit_id").references(() => units.id),
  id: uuid().primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  tokenCiphertext: text("token_ciphertext"),
  email: text().notNull(),
  role: roles().notNull(),
  adminId: uuid("admin_id").references(() => users.id),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: time("created_at").notNull(),
  expiresAt: time("expires_at").notNull(),
  usedAt: time("used_at"),
  revokedAt: time("revoked_at"),
}, (t) => [check("invitation_role", sql`${t.role}::text IN ('master', 'admin', 'attendant', 'receptionist', 'coordinator')`)]);
export const users = pgTable(
  "users",
  {
    unitId: uuid("unit_id"),
    id: uuid().primaryKey(),
    name: text().notNull(),
    email: text().notNull(),
    passwordHash: text("password_hash").notNull(),
    deletedAt: time("deleted_at"),
    role: roles().notNull(),
    specialty: text(),
    specialtyId: uuid("specialty_id"),
    room: text(),
    municipalityId: uuid("municipality_id").references(() => municipalities.id),
    adminId: uuid("admin_id"),
    active: boolean().notNull().default(true),
  },
  (t) => [
    uniqueIndex("users_email_unique").on(t.email),
    foreignKey({ columns: [t.unitId, t.municipalityId], foreignColumns: [units.id, units.municipalityId] }),
    foreignKey({ name: "users_specialty_id_unit_id_municipality_id_fk", columns: [t.specialtyId, t.unitId, t.municipalityId], foreignColumns: [specialties.id, specialties.unitId, specialties.municipalityId] }),
    unique("users_id_municipality").on(t.id, t.municipalityId),
    foreignKey({
      columns: [t.adminId, t.municipalityId],
      foreignColumns: [t.id, t.municipalityId],
    }),
    check(
      "role_scope",
      sql`(${t.role} = 'master' AND ${t.municipalityId} IS NULL AND ${t.adminId} IS NULL) OR (${t.role} = 'admin' AND ${t.municipalityId} IS NOT NULL AND ${t.adminId} IS NULL) OR (${t.role}::text IN ('attendant', 'receptionist') AND ${t.municipalityId} IS NOT NULL AND ${t.adminId} IS NOT NULL) OR (${t.role}::text = 'coordinator' AND ${t.municipalityId} IS NOT NULL AND ${t.adminId} IS NOT NULL AND ${t.unitId} IS NOT NULL) OR (${t.role} = 'attendant' AND ${t.active} = false AND ${t.municipalityId} IS NULL AND ${t.adminId} IS NULL)`,
    ),
  ],
);
export const units = pgTable(
  "units",
  {
    waitingKey: text("waiting_key").unique(),
    id: uuid().primaryKey(),
    municipalityId: uuid("municipality_id")
      .notNull()
      .references(() => municipalities.id),
    name: text().notNull(),
    address: text().notNull().default(""),
    priorityGroups: text("priority_groups").array().notNull().default([]),
    active: boolean().notNull().default(true),
  },
  (t) => [unique("units_scope").on(t.id, t.municipalityId)],
);
export const specialties = pgTable("specialties", {
  id: uuid().primaryKey(),
  municipalityId: uuid("municipality_id").notNull(),
  unitId: uuid("unit_id").notNull(),
  name: text().notNull(),
  rooms: text("rooms").array().notNull().default([]),
  active: boolean().notNull().default(true),
}, (t) => [
  foreignKey({ name: "specialties_unit_municipality_fk", columns: [t.unitId, t.municipalityId], foreignColumns: [units.id, units.municipalityId] }),
  unique("specialties_scope").on(t.id, t.unitId, t.municipalityId),
  uniqueIndex("specialty_unit_name_unique").on(t.unitId, t.name),
]);
export const services = pgTable(
  "services",
  {
    id: uuid().primaryKey(),
    municipalityId: uuid("municipality_id").notNull(),
    unitId: uuid("unit_id").notNull(),
    name: text().notNull(),
    specialtyId: uuid("specialty_id"),
    room: text(),
    active: boolean().notNull().default(true),
  },
  (t) => [
    foreignKey({
      columns: [t.unitId, t.municipalityId],
      foreignColumns: [units.id, units.municipalityId],
    }),
    foreignKey({ name: "services_specialty_id_unit_id_municipality_id_fk", columns: [t.specialtyId, t.unitId, t.municipalityId], foreignColumns: [specialties.id, specialties.unitId, specialties.municipalityId] }),
    unique("services_scope").on(t.id, t.unitId, t.municipalityId),
    unique("services_municipality").on(t.id, t.municipalityId),
  ],
);
export const assignments = pgTable(
  "assignments",
  {
    id: uuid().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    unitId: uuid("unit_id")
      .notNull()
      .references(() => units.id),
    serviceId: uuid("service_id")
      .notNull()
      .references(() => services.id),
  },
  (t) => [uniqueIndex("assignment_unique").on(t.userId, t.serviceId)],
);
export const sessions = pgTable(
  "sessions",
  {
    id: uuid().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    expiresAt: time("expires_at").notNull(),
    createdAt: time("created_at").notNull(),
  },
  (t) => [index("sessions_user_index").on(t.userId)],
);
export const appointments = pgTable(
  "appointments",
  {
    id: uuid().primaryKey(),
    municipalityId: uuid("municipality_id")
      .notNull()
      .references(() => municipalities.id),
    caseId: uuid("case_id").notNull(),
    requestId: uuid("request_id").notNull(),
    protocol: text().notNull(),
    ticket: integer().notNull(),
    citizenName: text("citizen_name").notNull(),
    cpf: text().notNull(),
    demand: text().notNull(),
    description: text().notNull(),
    unitId: uuid("unit_id").notNull(),
    serviceId: uuid("service_id"),
    specialtyId: uuid("specialty_id").references(() => specialties.id),
    specialistId: uuid("specialist_id").references(() => users.id),
    room: text(),
    status: states().notNull().default("waiting"),
    priority: priorities().notNull().default("standard"),
    priorityGroup: text("priority_group"),
    assignedTo: uuid("assigned_to"),
    createdBy: uuid("created_by").notNull(),
    outcome: outcomes(),
    notes: text(),
    createdAt: time("created_at").notNull(),
    startedAt: time("started_at"),
    closedAt: time("closed_at"),
  },
  (t) => [
    uniqueIndex("appointment_request_unique").on(t.createdBy, t.requestId),
    unique("appointments_scope").on(t.id, t.municipalityId),
    foreignKey({
      columns: [t.serviceId, t.unitId, t.municipalityId],
      foreignColumns: [services.id, services.unitId, services.municipalityId],
    }),
    foreignKey({ columns: [t.createdBy], foreignColumns: [users.id] }),
    foreignKey({ columns: [t.assignedTo], foreignColumns: [users.id] }),
    index("appointments_queue_index").on(
      t.municipalityId,
      t.serviceId,
      t.status,
    ),
    index("appointments_specialist_queue_index").on(t.specialistId, t.status),
    index("appointments_case_index").on(t.caseId),
  ],
);
export const referrals = pgTable(
  "referrals",
  {
    id: uuid().primaryKey(),
    municipalityId: uuid("municipality_id").notNull(),
    appointmentId: uuid("appointment_id").notNull(),
    destinationServiceId: uuid("destination_service_id"),
    destinationSpecialtyId: uuid("destination_specialty_id").references(() => specialties.id),
    reason: text().notNull(),
    status: text().$type<"pending" | "accepted">().notNull().default("pending"),
    acceptedBy: uuid("accepted_by").references(() => users.id),
    nextAppointmentId: uuid("next_appointment_id").references(
      () => appointments.id,
    ),
    createdAt: time("created_at").notNull(),
    acceptedAt: time("accepted_at"),
  },
  (t) => [
    uniqueIndex("referral_origin_unique").on(t.appointmentId),
    foreignKey({
      columns: [t.appointmentId, t.municipalityId],
      foreignColumns: [appointments.id, appointments.municipalityId],
    }),
    foreignKey({
      columns: [t.destinationServiceId, t.municipalityId],
      foreignColumns: [services.id, services.municipalityId],
    }),
    check("referral_destination_required", sql`${t.destinationServiceId} IS NOT NULL OR ${t.destinationSpecialtyId} IS NOT NULL`),
    check("referral_status", sql`${t.status} IN ('pending', 'accepted')`),
  ],
);
export const notifications = pgTable(
  "notifications",
  {
    unitId: uuid("unit_id").references(() => units.id),
    id: uuid().primaryKey(),
    municipalityId: uuid("municipality_id")
      .notNull()
      .references(() => municipalities.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    title: text().notNull(),
    message: text().notNull(),
    appointmentId: uuid("appointment_id").references(() => appointments.id),
    readAt: time("read_at"),
    createdAt: time("created_at").notNull(),
  },
  (t) => [index("notifications_user_index").on(t.userId, t.createdAt)],
);
export const events = pgTable(
  "events",
  {
    id: uuid().primaryKey(),
    municipalityId: uuid("municipality_id")
      .notNull()
      .references(() => municipalities.id),
    caseId: uuid("case_id").notNull(),
    appointmentId: uuid("appointment_id")
      .notNull()
      .references(() => appointments.id),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => users.id),
    title: text().notNull(),
    detail: text().notNull(),
    createdAt: time("created_at").notNull(),
  },
  (t) => [index("events_case_index").on(t.caseId)],
);
export const queueCalls = pgTable("queue_calls", {
  id: uuid().primaryKey(),
  appointmentId: uuid("appointment_id").notNull().references(() => appointments.id),
  unitId: uuid("unit_id").notNull().references(() => units.id),
  serviceId: uuid("service_id").references(() => services.id),
  specialtyId: uuid("specialty_id").references(() => specialties.id),
  specialistId: uuid("specialist_id").references(() => users.id),
  ticket: integer().notNull(),
  destination: text().notNull(),
  calledBy: uuid("called_by").notNull().references(() => users.id),
  calledAt: time("called_at").notNull(),
  closedAt: time("closed_at"),
  result: text().$type<"called" | "arrived" | "missed" | "recalled">().notNull(),
}, (t) => [index("queue_calls_unit_time").on(t.unitId, t.calledAt),
  check("queue_call_result", sql`${t.result} IN ('called', 'arrived', 'missed', 'recalled')`)]);

