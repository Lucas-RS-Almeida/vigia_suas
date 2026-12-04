var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};

// src/config/env.ts
import "dotenv/config";
import { z } from "zod";
var envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3333),
  HOST: z.string().default("0.0.0.0"),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  WEB_ORIGIN: z.url().default("http://localhost:5173"),
  COOKIE_SECURE: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  TRUST_PROXY: z.enum(["true", "false"]).default("false").transform((v) => v === "true")
}).refine(
  (v) => v.NODE_ENV !== "production" || v.COOKIE_SECURE && v.WEB_ORIGIN.startsWith("https://"),
  "Em produ\xE7\xE3o use HTTPS e COOKIE_SECURE=true."
);
var readEnv = () => envSchema.parse(process.env);

// src/infrastructure/database/connection.ts
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";

// src/infrastructure/database/schema.ts
var schema_exports = {};
__export(schema_exports, {
  appointments: () => appointments,
  assignments: () => assignments,
  events: () => events,
  invitations: () => invitations,
  municipalities: () => municipalities,
  notifications: () => notifications,
  outcomes: () => outcomes,
  priorities: () => priorities,
  queueCalls: () => queueCalls,
  referrals: () => referrals,
  roles: () => roles,
  services: () => services,
  sessions: () => sessions,
  states: () => states,
  units: () => units,
  users: () => users
});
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
  unique
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
var roles = pgEnum("user_role", ["master", "admin", "attendant", "receptionist"]);
var states = pgEnum("appointment_status", [
  "waiting",
  "called",
  "no_show",
  "in_progress",
  "completed",
  "referred"
]);
var outcomes = pgEnum("appointment_outcome", [
  "resolved",
  "partial",
  "unresolved"
]);
var priorities = pgEnum("priority", ["standard", "priority"]);
var time = (name2) => timestamp(name2, { mode: "string", withTimezone: true });
var municipalities = pgTable("municipalities", {
  id: uuid().primaryKey(),
  name: text().notNull(),
  state: text().notNull(),
  active: boolean().notNull().default(true),
  ticketCounter: integer().notNull().default(0),
  ibgeCode: text("ibge_code").unique(),
  accessStartsOn: date("access_starts_on", { mode: "string" }),
  accessEndsOn: date("access_ends_on", { mode: "string" })
}, (t) => [check("municipality_access_period", sql`${t.accessStartsOn} IS NULL OR ${t.accessEndsOn} IS NULL OR ${t.accessStartsOn} <= ${t.accessEndsOn}`)]);
var invitations = pgTable("invitations", {
  unitId: uuid("unit_id").references(() => units.id),
  id: uuid().primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  email: text().notNull(),
  role: roles().$type().notNull(),
  adminId: uuid("admin_id").references(() => users.id),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: time("created_at").notNull(),
  expiresAt: time("expires_at").notNull(),
  usedAt: time("used_at"),
  revokedAt: time("revoked_at")
}, (t) => [check("invitation_role", sql`${t.role}::text IN ('admin', 'attendant', 'receptionist')`)]);
var users = pgTable(
  "users",
  {
    unitId: uuid("unit_id"),
    id: uuid().primaryKey(),
    name: text().notNull(),
    email: text().notNull(),
    passwordHash: text("password_hash").notNull(),
    role: roles().notNull(),
    municipalityId: uuid("municipality_id").references(() => municipalities.id),
    adminId: uuid("admin_id"),
    active: boolean().notNull().default(true)
  },
  (t) => [
    uniqueIndex("users_email_unique").on(t.email),
    foreignKey({ columns: [t.unitId, t.municipalityId], foreignColumns: [units.id, units.municipalityId] }),
    unique("users_id_municipality").on(t.id, t.municipalityId),
    foreignKey({
      columns: [t.adminId, t.municipalityId],
      foreignColumns: [t.id, t.municipalityId]
    }),
    check(
      "role_scope",
      sql`(${t.role} = 'master' AND ${t.municipalityId} IS NULL AND ${t.adminId} IS NULL) OR (${t.role} = 'admin' AND ${t.municipalityId} IS NOT NULL AND ${t.adminId} IS NULL) OR (${t.role}::text IN ('attendant', 'receptionist') AND ${t.municipalityId} IS NOT NULL AND ${t.adminId} IS NOT NULL) OR (${t.role} = 'attendant' AND ${t.active} = false AND ${t.municipalityId} IS NULL AND ${t.adminId} IS NULL)`
    )
  ]
);
var units = pgTable(
  "units",
  {
    waitingKey: text("waiting_key").unique(),
    id: uuid().primaryKey(),
    municipalityId: uuid("municipality_id").notNull().references(() => municipalities.id),
    name: text().notNull(),
    address: text().notNull().default(""),
    active: boolean().notNull().default(true)
  },
  (t) => [unique("units_scope").on(t.id, t.municipalityId)]
);
var services = pgTable(
  "services",
  {
    id: uuid().primaryKey(),
    municipalityId: uuid("municipality_id").notNull(),
    unitId: uuid("unit_id").notNull(),
    name: text().notNull(),
    active: boolean().notNull().default(true)
  },
  (t) => [
    foreignKey({
      columns: [t.unitId, t.municipalityId],
      foreignColumns: [units.id, units.municipalityId]
    }),
    unique("services_scope").on(t.id, t.unitId, t.municipalityId),
    unique("services_municipality").on(t.id, t.municipalityId)
  ]
);
var assignments = pgTable(
  "assignments",
  {
    id: uuid().primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id),
    unitId: uuid("unit_id").notNull().references(() => units.id),
    serviceId: uuid("service_id").notNull().references(() => services.id)
  },
  (t) => [uniqueIndex("assignment_unique").on(t.userId, t.serviceId)]
);
var sessions = pgTable(
  "sessions",
  {
    id: uuid().primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id),
    expiresAt: time("expires_at").notNull(),
    createdAt: time("created_at").notNull()
  },
  (t) => [index("sessions_user_index").on(t.userId)]
);
var appointments = pgTable(
  "appointments",
  {
    id: uuid().primaryKey(),
    municipalityId: uuid("municipality_id").notNull().references(() => municipalities.id),
    caseId: uuid("case_id").notNull(),
    requestId: uuid("request_id").notNull(),
    protocol: text().notNull(),
    ticket: integer().notNull(),
    citizenName: text("citizen_name").notNull(),
    cpf: text().notNull(),
    demand: text().notNull(),
    description: text().notNull(),
    unitId: uuid("unit_id").notNull(),
    serviceId: uuid("service_id").notNull(),
    status: states().notNull().default("waiting"),
    priority: priorities().notNull().default("standard"),
    assignedTo: uuid("assigned_to"),
    createdBy: uuid("created_by").notNull(),
    outcome: outcomes(),
    notes: text(),
    createdAt: time("created_at").notNull(),
    startedAt: time("started_at"),
    closedAt: time("closed_at")
  },
  (t) => [
    uniqueIndex("appointment_request_unique").on(t.createdBy, t.requestId),
    unique("appointments_scope").on(t.id, t.municipalityId),
    foreignKey({
      columns: [t.serviceId, t.unitId, t.municipalityId],
      foreignColumns: [services.id, services.unitId, services.municipalityId]
    }),
    foreignKey({ columns: [t.createdBy], foreignColumns: [users.id] }),
    foreignKey({ columns: [t.assignedTo], foreignColumns: [users.id] }),
    index("appointments_queue_index").on(
      t.municipalityId,
      t.serviceId,
      t.status
    ),
    index("appointments_case_index").on(t.caseId)
  ]
);
var referrals = pgTable(
  "referrals",
  {
    id: uuid().primaryKey(),
    municipalityId: uuid("municipality_id").notNull(),
    appointmentId: uuid("appointment_id").notNull(),
    destinationServiceId: uuid("destination_service_id").notNull(),
    reason: text().notNull(),
    status: text().$type().notNull().default("pending"),
    acceptedBy: uuid("accepted_by").references(() => users.id),
    nextAppointmentId: uuid("next_appointment_id").references(
      () => appointments.id
    ),
    createdAt: time("created_at").notNull(),
    acceptedAt: time("accepted_at")
  },
  (t) => [
    uniqueIndex("referral_origin_unique").on(t.appointmentId),
    foreignKey({
      columns: [t.appointmentId, t.municipalityId],
      foreignColumns: [appointments.id, appointments.municipalityId]
    }),
    foreignKey({
      columns: [t.destinationServiceId, t.municipalityId],
      foreignColumns: [services.id, services.municipalityId]
    }),
    check("referral_status", sql`${t.status} IN ('pending', 'accepted')`)
  ]
);
var notifications = pgTable(
  "notifications",
  {
    unitId: uuid("unit_id").references(() => units.id),
    id: uuid().primaryKey(),
    municipalityId: uuid("municipality_id").notNull().references(() => municipalities.id),
    userId: uuid("user_id").notNull().references(() => users.id),
    title: text().notNull(),
    message: text().notNull(),
    appointmentId: uuid("appointment_id").references(() => appointments.id),
    readAt: time("read_at"),
    createdAt: time("created_at").notNull()
  },
  (t) => [index("notifications_user_index").on(t.userId, t.createdAt)]
);
var events = pgTable(
  "events",
  {
    id: uuid().primaryKey(),
    municipalityId: uuid("municipality_id").notNull().references(() => municipalities.id),
    caseId: uuid("case_id").notNull(),
    appointmentId: uuid("appointment_id").notNull().references(() => appointments.id),
    actorId: uuid("actor_id").notNull().references(() => users.id),
    title: text().notNull(),
    detail: text().notNull(),
    createdAt: time("created_at").notNull()
  },
  (t) => [index("events_case_index").on(t.caseId)]
);
var queueCalls = pgTable("queue_calls", {
  id: uuid().primaryKey(),
  appointmentId: uuid("appointment_id").notNull().references(() => appointments.id),
  unitId: uuid("unit_id").notNull().references(() => units.id),
  serviceId: uuid("service_id").notNull().references(() => services.id),
  ticket: integer().notNull(),
  destination: text().notNull(),
  calledBy: uuid("called_by").notNull().references(() => users.id),
  calledAt: time("called_at").notNull(),
  closedAt: time("closed_at"),
  result: text().$type().notNull()
}, (t) => [
  index("queue_calls_unit_time").on(t.unitId, t.calledAt),
  check("queue_call_result", sql`${t.result} IN ('called', 'arrived', 'missed', 'recalled')`)
]);

// src/infrastructure/database/connection.ts
function connect(connectionString) {
  const pool2 = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 3e4,
    connectionTimeoutMillis: 5e3
  });
  pool2.on(
    "error",
    (error) => console.error("Conex\xE3o PostgreSQL indispon\xEDvel:", error.message)
  );
  return { pool: pool2, db: drizzle(pool2, { schema: schema_exports }) };
}

// src/infrastructure/repositories/drizzle-store.ts
import {
  and,
  eq,
  isNull,
  sql as sql2,
  getTableColumns
} from "drizzle-orm";
var tables = {
  queueCalls,
  invitations,
  municipalities,
  units,
  services,
  users,
  assignments,
  sessions,
  appointments,
  referrals,
  notifications,
  events
};
var DrizzleStore = class _DrizzleStore {
  constructor(db2) {
    this.db = db2;
  }
  db;
  entity(row) {
    const entity = { ...row };
    for (const field of [
      "createdAt",
      "expiresAt",
      "startedAt",
      "closedAt",
      "acceptedAt",
      "readAt",
      "usedAt",
      "revokedAt",
      "calledAt"
    ]) {
      const value = entity[field];
      if (typeof value === "string")
        entity[field] = new Date(value).toISOString();
    }
    return entity;
  }
  where(name2, filter) {
    const columns = getTableColumns(tables[name2]);
    return and(
      ...Object.entries(filter).map(([key, value]) => {
        const column = columns[key];
        if (!column) throw new Error("Campo de filtro desconhecido.");
        return value === null ? isNull(column) : eq(column, value);
      })
    );
  }
  async find(name2, filter = {}) {
    const table = tables[name2];
    const rows = await this.db.select().from(table).where(this.where(name2, filter));
    return rows.map((row) => this.entity(row));
  }
  async get(name2, id2, lock = false) {
    const table = tables[name2];
    const query = this.db.select().from(table).where(eq(tables[name2].id, id2));
    const rows = await (lock ? query.for("update") : query);
    return rows[0] ? this.entity(rows[0]) : void 0;
  }
  async insert(name2, entity) {
    const table = tables[name2];
    const rows = await this.db.insert(table).values(entity).returning();
    return this.entity(rows[0]);
  }
  async update(name2, id2, changes) {
    const table = tables[name2];
    const rows = await this.db.update(table).set(changes).where(eq(tables[name2].id, id2)).returning();
    if (!rows[0])
      throw new Error("Registro n\xE3o encontrado durante atualiza\xE7\xE3o.");
    return this.entity(rows[0]);
  }
  async remove(name2, filter) {
    if (!Object.keys(filter).length)
      throw new Error("Exclus\xE3o requer um filtro.");
    await this.db.delete(tables[name2]).where(this.where(name2, filter));
  }
  async nextTicket(municipalityId) {
    const rows = await this.db.update(municipalities).set({ ticketCounter: sql2`${municipalities.ticketCounter} + 1` }).where(eq(municipalities.id, municipalityId)).returning({ ticket: municipalities.ticketCounter });
    if (!rows[0]) throw new Error("Munic\xEDpio inexistente.");
    return rows[0].ticket;
  }
  async transaction(operation) {
    return this.db.transaction(
      async (tx) => operation(new _DrizzleStore(tx))
    );
  }
};

// src/presentation/http/app.ts
import Fastify from "fastify";
import middie from "@fastify/middie";
import rateLimit from "@fastify/rate-limit";
import cookieParser2 from "cookie-parser";
import cors from "cors";
import { serialize } from "cookie";
import { ZodError, z as z4 } from "zod";

// src/domain/errors.ts
var AppError = class extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.name = "AppError";
  }
  status;
};
function invariant(value, status, message) {
  if (!value) throw new AppError(status, message);
}

// src/infrastructure/security/adapters.ts
import argon2 from "argon2";
import jwt from "jsonwebtoken";
var ArgonPasswords = class {
  hash(value) {
    return argon2.hash(value, { type: argon2.argon2id });
  }
  verify(hash, value) {
    return argon2.verify(hash, value);
  }
};
var JwtTokens = class {
  constructor(secret) {
    this.secret = secret;
  }
  secret;
  sign(sessionId, userId, seconds) {
    return jwt.sign({ sid: sessionId }, this.secret, {
      subject: userId,
      expiresIn: seconds,
      issuer: "vigia-suas",
      audience: "vigia-web",
      algorithm: "HS256"
    });
  }
  verify(value) {
    const decoded = jwt.verify(value, this.secret, {
      algorithms: ["HS256"],
      issuer: "vigia-suas",
      audience: "vigia-web"
    });
    if (typeof decoded === "string" || typeof decoded.sid !== "string" || !decoded.sub)
      throw new Error("Token inv\xE1lido.");
    return { sessionId: decoded.sid, userId: decoded.sub };
  }
};

// src/application/use-cases/auth-service.ts
import { v4 as uuid4 } from "uuid";

// ../../packages/contracts/src/index.ts
import { z as z2 } from "zod";
var roleSchema = z2.enum(["master", "admin", "attendant", "receptionist"]);
var canCreateAppointment = (role) => role === "master" || role === "admin" || role === "receptionist";
var canManageUsers = (role) => role === "master" || role === "admin";
var canProvideCare = (role) => role === "master" || role === "admin" || role === "attendant";
var isMunicipalStaff = (role) => role === "attendant" || role === "receptionist";
var statusSchema = z2.enum([
  "waiting",
  "called",
  "no_show",
  "in_progress",
  "completed",
  "referred"
]);
var outcomeSchema = z2.enum(["resolved", "partial", "unresolved"]);
var id = z2.uuid();
var name = z2.string().trim().min(2).max(150);
var optionalText = z2.string().trim().max(1500).default("");
var loginSchema = z2.object({
  email: z2.email().max(254).transform((v) => v.toLowerCase()),
  password: z2.string().min(1).max(128),
  remember: z2.boolean().default(true)
});
var registrationSchema = z2.object({
  name,
  email: z2.email().max(254).transform((value) => value.toLowerCase()),
  password: z2.string().min(10).max(128),
  token: z2.string().regex(/^[a-f0-9]{64}$/),
  state: z2.string().regex(/^[A-Z]{2}$/),
  ibgeCode: z2.string().regex(/^\d{7}$/)
}).strict();
var invitationSchema = z2.object({
  email: z2.email().max(254).transform((v) => v.toLowerCase()),
  role: z2.enum(["admin", "attendant", "receptionist"]).default("admin"),
  adminId: id.nullish(),
  unitId: id.nullish(),
  validHours: z2.number().int().min(1).max(720).default(72)
}).refine((v) => !isMunicipalStaff(v.role) || !!v.adminId, "Selecione o administrador respons\xE1vel.").refine((v) => v.role !== "receptionist" || !!v.unitId, "Selecione a unidade da recep\xE7\xE3o.");
function todayInBrazil(now2 = /* @__PURE__ */ new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now2);
}
function municipalityAccess(m, today = todayInBrazil()) {
  if (!m.active) return "inactive";
  if (m.accessStartsOn && today < m.accessStartsOn) return "scheduled";
  if (m.accessEndsOn && today > m.accessEndsOn) return "expired";
  return "active";
}
var municipalitySchema = z2.object({
  name,
  state: z2.string().trim().regex(/^[A-Z]{2}$/),
  active: z2.boolean().default(true),
  ibgeCode: z2.string().regex(/^\d{7}$/).nullish(),
  accessStartsOn: z2.iso.date().nullish(),
  accessEndsOn: z2.iso.date().nullish()
}).refine(
  (v) => !v.accessStartsOn || !v.accessEndsOn || v.accessStartsOn <= v.accessEndsOn,
  "A data inicial deve ser anterior ou igual \xE0 data final."
);
var unitSchema = z2.object({
  name,
  address: z2.string().trim().max(250).default(""),
  municipalityId: id.optional(),
  active: z2.boolean().default(true)
});
var serviceSchema = z2.object({
  name,
  unitId: id,
  active: z2.boolean().default(true)
});
var assignmentSchema = z2.object({ unitId: id, serviceId: id });
var userSchema = z2.object({
  unitId: id.nullish(),
  name,
  email: z2.email().max(254).transform((v) => v.toLowerCase()),
  password: z2.string().min(10).max(128).optional(),
  role: roleSchema,
  municipalityId: id.nullish(),
  state: z2.string().regex(/^[A-Z]{2}$/).optional(),
  ibgeCode: z2.string().regex(/^\d{7}$/).optional(),
  adminId: id.nullish(),
  active: z2.boolean().default(true),
  assignments: z2.array(assignmentSchema).max(100).default([])
});
var appointmentSchema = z2.object({
  citizenName: name,
  cpf: z2.string().transform((v) => v.replace(/\D/g, "")).refine((v) => /^\d{11}$/.test(v), "Informe os 11 d\xEDgitos do CPF."),
  demand: z2.string().trim().min(3).max(180),
  description: z2.string().trim().min(5).max(3e3),
  unitId: id,
  serviceId: id,
  priority: z2.enum(["standard", "priority"]).default("standard"),
  requestId: id
});
var resultSchema = z2.object({
  outcome: outcomeSchema,
  notes: z2.string().trim().min(5).max(5e3),
  action: z2.enum(["complete", "refer"]).default("complete"),
  destinationServiceId: id.optional(),
  referralReason: z2.string().trim().min(5).max(3e3).optional()
}).superRefine((v, ctx) => {
  if (v.action === "refer" && (!v.destinationServiceId || !v.referralReason)) {
    ctx.addIssue({
      code: "custom",
      message: "Selecione o servi\xE7o de destino e informe o motivo."
    });
  }
});
var periodSchema = z2.object({
  from: z2.iso.date().optional(),
  to: z2.iso.date().optional(),
  unitId: id.optional(),
  serviceId: id.optional()
}).refine(
  (v) => !v.from || !v.to || v.from <= v.to,
  "O in\xEDcio precisa ser anterior ao fim."
);
var callSchema = z2.object({ destination: z2.string().trim().min(1).max(80).default("Recep\xE7\xE3o") });
var noShowSchema = callSchema.extend({ callNext: z2.boolean().default(true) });
var compareQueue = (a, b) => Number(b.priority === "priority") - Number(a.priority === "priority") || a.createdAt.localeCompare(b.createdAt) || a.ticket - b.ticket;
var outcomeLabels = {
  resolved: "Resolvido",
  partial: "Parcialmente atendido",
  unresolved: "N\xE3o atendido"
};

// src/application/use-cases/access-policy.ts
var AccessPolicy = class {
  constructor(store) {
    this.store = store;
  }
  store;
  async principal(userId) {
    const user = await this.store.get("users", userId);
    invariant(user?.active, 401, "Sua sess\xE3o expirou. Entre novamente.");
    if (user.municipalityId) {
      const municipality = await this.store.get(
        "municipalities",
        user.municipalityId
      );
      invariant(municipality?.active, 403, "Munic\xEDpio desativado.");
      const access = municipalityAccess(municipality);
      invariant(access !== "scheduled", 403, "O per\xEDodo de acesso do munic\xEDpio ainda n\xE3o come\xE7ou. Procure o master.");
      invariant(access !== "expired", 403, "O per\xEDodo de acesso do munic\xEDpio venceu. Procure o master para renovar.");
    }
    if (isMunicipalStaff(user.role)) {
      const admin = user.adminId ? await this.store.get("users", user.adminId) : void 0;
      invariant(
        admin?.active && admin.role === "admin" && admin.municipalityId === user.municipalityId,
        403,
        "Administrador respons\xE1vel indispon\xEDvel."
      );
    }
    if (user.role === "receptionist") {
      const unit = user.unitId ? await this.store.get("units", user.unitId) : void 0;
      invariant(
        unit?.active && unit.municipalityId === user.municipalityId,
        403,
        "A recep\xE7\xE3o precisa estar vinculada a uma unidade ativa. Procure o administrador."
      );
    }
    const { passwordHash: _, ...safe } = user;
    const assignments2 = await this.store.find("assignments", {
      userId: user.id
    });
    return {
      ...safe,
      assignments: assignments2.map(({ unitId, serviceId }) => ({
        unitId,
        serviceId
      }))
    };
  }
  manager(actor) {
    invariant(
      canManageUsers(actor.role),
      403,
      "Acesso restrito \xE0 administra\xE7\xE3o."
    );
  }
  reception(actor) {
    invariant(canCreateAppointment(actor.role), 403, "Somente a recep\xE7\xE3o e a administra\xE7\xE3o podem registrar novos atendimentos.");
  }
  professional(actor) {
    invariant(canProvideCare(actor.role), 403, "O recepcionista pode acompanhar a fila, mas n\xE3o realizar ou concluir atendimentos nem aceitar encaminhamentos.");
  }
  master(actor) {
    invariant(actor.role === "master", 403, "Acesso exclusivo ao master.");
  }
  municipality(actor, municipalityId) {
    invariant(
      actor.role === "master" || actor.municipalityId === municipalityId,
      403,
      "Acesso fora do seu munic\xEDpio."
    );
  }
  service(actor, service) {
    this.municipality(actor, service.municipalityId);
    if (actor.role === "receptionist")
      invariant(actor.unitId === service.unitId, 403, "Servi\xE7o fora da unidade da recep\xE7\xE3o.");
    if (actor.role === "attendant") {
      invariant(
        actor.assignments.some(
          (a) => a.unitId === service.unitId && a.serviceId === service.id
        ),
        403,
        "Voc\xEA n\xE3o est\xE1 vinculado a este servi\xE7o e unidade."
      );
    }
  }
  appointment(actor, item) {
    this.municipality(actor, item.municipalityId);
    if (actor.role === "receptionist")
      invariant(actor.unitId === item.unitId, 403, "Atendimento fora da unidade da recep\xE7\xE3o.");
    if (actor.role === "attendant") {
      invariant(
        actor.assignments.some(
          (a) => a.unitId === item.unitId && a.serviceId === item.serviceId
        ),
        403,
        "Atendimento fora dos seus v\xEDnculos."
      );
    }
  }
  visible(actor, item) {
    return (actor.role === "master" || item.municipalityId === actor.municipalityId) && (actor.role !== "receptionist" || item.unitId === actor.unitId) && (actor.role !== "attendant" || actor.assignments.some(
      (a) => a.unitId === item.unitId && a.serviceId === item.serviceId
    ));
  }
};

// src/application/use-cases/invitation-service.ts
import { createHash, randomBytes } from "crypto";
import { v4 as uuid2 } from "uuid";
var tokenHash = (token) => createHash("sha256").update(token).digest("hex");
var InvitationService = class {
  constructor(store) {
    this.store = store;
  }
  store;
  async valid(token, store = this.store, lock = false) {
    invariant(/^[a-f0-9]{64}$/.test(token), 410, "Convite inv\xE1lido, expirado ou j\xE1 utilizado.");
    const found = (await store.find("invitations", { tokenHash: tokenHash(token) }))[0];
    const invitation = found ? await store.get("invitations", found.id, lock) : void 0;
    invariant(invitation && !invitation.usedAt && !invitation.revokedAt && new Date(invitation.expiresAt).getTime() > Date.now(), 410, "Convite inv\xE1lido, expirado ou j\xE1 utilizado.");
    const creator = await store.get("users", invitation.createdBy);
    invariant(creator?.active && creator.role === "master", 410, "O respons\xE1vel pelo convite n\xE3o est\xE1 mais ativo.");
    return invitation;
  }
  async details(token) {
    const invite = await this.valid(token);
    const admin = invite.adminId ? await this.store.get("users", invite.adminId) : void 0;
    if (isMunicipalStaff(invite.role)) invariant(admin?.active && admin.role === "admin", 410, "Administrador do convite indispon\xEDvel.");
    const unit = invite.unitId ? await this.store.get("units", invite.unitId) : void 0;
    if (invite.role === "receptionist") invariant(unit?.active && unit.municipalityId === admin?.municipalityId, 410, "A unidade da recep\xE7\xE3o precisa ser definida em um novo convite.");
    return {
      unit: unit ?? null,
      email: invite.email,
      role: invite.role,
      expiresAt: invite.expiresAt,
      municipality: admin?.municipalityId ? await this.store.get("municipalities", admin.municipalityId) ?? null : null
    };
  }
  async list(actor) {
    new AccessPolicy(this.store).master(actor);
    return (await this.store.find("invitations")).map(({ tokenHash: _, ...invite }) => invite).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async create(actor, input) {
    new AccessPolicy(this.store).master(actor);
    const data = invitationSchema.parse(input);
    invariant(!(await this.store.find("users", { email: data.email })).length, 409, "Este e-mail j\xE1 possui usu\xE1rio cadastrado.");
    if (isMunicipalStaff(data.role)) {
      const admin = await this.store.get("users", data.adminId);
      invariant(admin?.active && admin.role === "admin", 400, "Selecione um administrador ativo.");
      if (data.role === "receptionist") {
        const unit = data.unitId ? await this.store.get("units", data.unitId) : void 0;
        invariant(unit?.active && unit.municipalityId === admin.municipalityId, 400, "Selecione uma unidade ativa do munic\xEDpio do administrador.");
      }
    }
    const token = randomBytes(32).toString("hex");
    const invite = await this.store.insert("invitations", {
      unitId: data.role === "receptionist" ? data.unitId : null,
      id: uuid2(),
      tokenHash: tokenHash(token),
      email: data.email,
      role: data.role,
      adminId: isMunicipalStaff(data.role) ? data.adminId : null,
      createdBy: actor.id,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      expiresAt: new Date(Date.now() + data.validHours * 36e5).toISOString(),
      usedAt: null,
      revokedAt: null
    });
    const { tokenHash: _, ...safe } = invite;
    return { invitation: safe, token };
  }
  async revoke(actor, id2) {
    new AccessPolicy(this.store).master(actor);
    return this.store.transaction(async (tx) => {
      const invite = await tx.get("invitations", id2, true);
      invariant(invite, 404, "Convite n\xE3o encontrado.");
      invariant(!invite.usedAt, 409, "O convite j\xE1 foi utilizado.");
      await tx.update("invitations", id2, { revokedAt: (/* @__PURE__ */ new Date()).toISOString() });
      return { ok: true };
    });
  }
};

// src/application/use-cases/municipality-resolver.ts
import { v4 as uuid3 } from "uuid";
async function validateLocation(localities, state, ibgeCode) {
  const city = (await localities.municipalities(state)).find((m) => String(m.id) === ibgeCode);
  invariant(city, 400, "O munic\xEDpio selecionado n\xE3o pertence ao estado informado.");
  return { name: city.nome, state, ibgeCode };
}
async function resolveMunicipality(store, location) {
  const normalize = (name2) => name2.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const existing = (await store.find("municipalities")).find((m) => m.ibgeCode === location.ibgeCode || m.state === location.state && normalize(m.name) === normalize(location.name));
  if (existing) {
    invariant(!existing.ibgeCode || existing.ibgeCode === location.ibgeCode, 409, "C\xF3digo IBGE diferente no cadastro existente.");
    return existing.ibgeCode ? existing : store.update("municipalities", existing.id, { ibgeCode: location.ibgeCode });
  }
  return store.insert("municipalities", {
    ...location,
    id: uuid3(),
    active: false,
    accessStartsOn: null,
    accessEndsOn: null
  });
}

// src/application/use-cases/auth-service.ts
var AuthService = class {
  constructor(store, passwords, tokens, realtime, localities) {
    this.store = store;
    this.passwords = passwords;
    this.tokens = tokens;
    this.realtime = realtime;
    this.localities = localities;
  }
  store;
  passwords;
  tokens;
  realtime;
  localities;
  async register(input) {
    const data = registrationSchema.parse(input);
    const invitations2 = new InvitationService(this.store);
    const invitation = await invitations2.valid(data.token);
    invariant(invitation.email === data.email, 400, "Use o e-mail para o qual o convite foi criado.");
    const location = await validateLocation(this.localities, data.state, data.ibgeCode);
    const passwordHash = await this.passwords.hash(data.password);
    await this.store.transaction(async (tx) => {
      await tx.get("users", invitation.createdBy, true);
      const current = await invitations2.valid(data.token, tx, true);
      invariant(!(await tx.find("users", { email: data.email })).length, 409, "Este e-mail j\xE1 possui cadastro.");
      const municipality = await resolveMunicipality(tx, location);
      if (isMunicipalStaff(current.role)) {
        const admin = current.adminId ? await tx.get("users", current.adminId) : void 0;
        invariant(
          admin?.active && admin.role === "admin" && admin.municipalityId === municipality.id,
          400,
          "Selecione o munic\xEDpio do administrador respons\xE1vel pelo convite."
        );
      }
      if (current.role === "receptionist") {
        const unit = current.unitId ? await tx.get("units", current.unitId) : void 0;
        invariant(unit?.active && unit.municipalityId === municipality.id, 400, "O convite precisa de uma unidade ativa neste munic\xEDpio. Solicite um novo convite.");
      }
      await tx.insert("users", {
        // The unit is fixed by the invitation, never selected by the invitee.
        unitId: current.role === "receptionist" ? current.unitId : null,
        id: uuid4(),
        name: data.name,
        email: data.email,
        passwordHash,
        role: current.role,
        active: true,
        municipalityId: municipality.id,
        adminId: current.adminId
      });
      await tx.update("invitations", current.id, { usedAt: (/* @__PURE__ */ new Date()).toISOString() });
    });
    return { message: "Cadastro conclu\xEDdo. O convite foi encerrado. O acesso depende da libera\xE7\xE3o e do per\xEDodo contratado do munic\xEDpio; atendentes precisam dos v\xEDnculos de servi\xE7o." };
  }
  async login(input) {
    const data = loginSchema.parse(input);
    const user = (await this.store.find("users", { email: data.email }))[0];
    invariant(
      user?.active && await this.passwords.verify(user.passwordHash, data.password),
      401,
      "E-mail ou senha inv\xE1lidos."
    );
    const actor = await new AccessPolicy(this.store).principal(user.id);
    const seconds = data.remember ? 7 * 86400 : 12 * 3600;
    const session = {
      id: uuid4(),
      userId: user.id,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      expiresAt: new Date(Date.now() + seconds * 1e3).toISOString()
    };
    await this.store.transaction(async (tx) => {
      await tx.get("users", user.id, true);
      const current = await tx.get("users", user.id);
      invariant(
        current?.active && current.passwordHash === user.passwordHash,
        401,
        "Acesso atualizado. Entre novamente."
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
      maxAge: data.remember ? seconds : void 0
    };
  }
  async authenticate(token) {
    invariant(token, 401, "Entre para continuar.");
    let claims;
    try {
      claims = this.tokens.verify(token);
    } catch {
      invariant(false, 401, "Sua sess\xE3o expirou. Entre novamente.");
    }
    const session = await this.store.get("sessions", claims.sessionId);
    invariant(
      session && session.userId === claims.userId && new Date(session.expiresAt).getTime() > Date.now(),
      401,
      "Sua sess\xE3o expirou. Entre novamente."
    );
    return {
      user: await new AccessPolicy(this.store).principal(session.userId),
      sessionId: session.id
    };
  }
  async logout(sessionId, userId) {
    await this.store.remove("sessions", { id: sessionId, userId });
    this.realtime.endSession?.(sessionId);
  }
};

// src/application/use-cases/directory-service.ts
import { v4 as uuid5 } from "uuid";
var DirectoryService = class {
  constructor(store, passwords, realtime, localities) {
    this.store = store;
    this.passwords = passwords;
    this.realtime = realtime;
    this.localities = localities;
  }
  store;
  passwords;
  realtime;
  localities;
  async catalog(actor) {
    const filter = actor.role === "master" ? {} : { municipalityId: actor.municipalityId };
    const allMunicipalities = await this.store.find("municipalities");
    return {
      municipalities: allMunicipalities.filter(
        (m) => actor.role === "master" || m.id === actor.municipalityId
      ),
      units: (await this.store.find("units", filter)).filter((u) => actor.role !== "receptionist" || u.id === actor.unitId).map(({ waitingKey: _, ...unit }) => unit),
      services: (await this.store.find("services", filter)).filter((s) => actor.role !== "receptionist" || s.unitId === actor.unitId)
    };
  }
  async users(actor) {
    new AccessPolicy(this.store).manager(actor);
    const filter = actor.role === "master" ? {} : { municipalityId: actor.municipalityId, adminId: actor.id };
    const users2 = await this.store.find("users", filter);
    return Promise.all(
      users2.map(async ({ passwordHash: _, ...u }) => ({
        ...u,
        assignments: (await this.store.find("assignments", { userId: u.id })).map(({ unitId, serviceId }) => ({ unitId, serviceId }))
      }))
    );
  }
  async saveMunicipality(actor, input, id2) {
    new AccessPolicy(this.store).master(actor);
    const data = municipalitySchema.parse(input);
    const location = data.ibgeCode ? await validateLocation(this.localities, data.state, data.ibgeCode) : null;
    invariant(
      !data.active || !data.ibgeCode || data.accessStartsOn && data.accessEndsOn,
      400,
      "Defina as datas inicial e final para liberar este munic\xEDpio."
    );
    const result = await this.store.transaction(async (tx) => {
      if (id2)
        invariant(
          await tx.get("municipalities", id2, true),
          404,
          "Munic\xEDpio n\xE3o encontrado."
        );
      const values = { ...data, ...location ?? {} };
      return id2 ? tx.update("municipalities", id2, values) : tx.insert("municipalities", { ...values, id: uuid5() });
    });
    const affected = await this.store.find("users", {
      municipalityId: result.id
    });
    if (municipalityAccess(result) !== "active") this.realtime.revoke(affected.map((u) => u.id));
    this.realtime.changed(affected.map((u) => u.id));
    return result;
  }
  async saveUnit(actor, input, id2) {
    const policy = new AccessPolicy(this.store);
    policy.manager(actor);
    const data = unitSchema.parse(input);
    return this.store.transaction(async (tx) => {
      const previous = id2 ? await tx.get("units", id2, true) : void 0;
      if (id2) invariant(previous, 404, "Unidade n\xE3o encontrada.");
      const municipalityId = previous?.municipalityId ?? (actor.role === "master" ? data.municipalityId : actor.municipalityId);
      invariant(municipalityId, 400, "Selecione o munic\xEDpio.");
      policy.municipality(actor, municipalityId);
      invariant(
        (await tx.get("municipalities", municipalityId))?.active,
        400,
        "Munic\xEDpio inativo."
      );
      const values = {
        name: data.name,
        address: data.address,
        active: data.active,
        municipalityId
      };
      return previous ? tx.update("units", previous.id, values) : tx.insert("units", { ...values, id: uuid5() });
    });
  }
  async saveService(actor, input, id2) {
    const policy = new AccessPolicy(this.store);
    policy.manager(actor);
    const data = serviceSchema.parse(input);
    return this.store.transaction(async (tx) => {
      const unit = await tx.get("units", data.unitId);
      invariant(unit?.active, 400, "Selecione uma unidade ativa.");
      policy.municipality(actor, unit.municipalityId);
      const previous = id2 ? await tx.get("services", id2, true) : void 0;
      if (id2) invariant(previous, 404, "Servi\xE7o n\xE3o encontrado.");
      if (previous)
        invariant(
          previous.unitId === unit.id,
          400,
          "O servi\xE7o permanece vinculado \xE0 unidade de cria\xE7\xE3o."
        );
      const values = { ...data, municipalityId: unit.municipalityId };
      return previous ? tx.update("services", previous.id, values) : tx.insert("services", { ...values, id: uuid5() });
    });
  }
  async saveUser(actor, input, id2) {
    const policy = new AccessPolicy(this.store);
    policy.manager(actor);
    const data = userSchema.parse(input);
    const location = data.role !== "master" && actor.role === "master" && data.ibgeCode ? await validateLocation(this.localities, data.state ?? "", data.ibgeCode) : null;
    const passwordHash = data.password ? await this.passwords.hash(data.password) : void 0;
    const saved = await this.store.transaction(async (tx) => {
      await tx.get("users", actor.id, true);
      const previous = id2 ? await tx.get("users", id2, id2 !== actor.id) : void 0;
      if (id2) invariant(previous, 404, "Usu\xE1rio n\xE3o encontrado.");
      if (actor.role === "admin") {
        invariant(
          isMunicipalStaff(data.role) && (!previous || isMunicipalStaff(previous.role) && previous.adminId === actor.id),
          403,
          "Voc\xEA pode gerenciar atendentes e recepcionistas vinculados a voc\xEA."
        );
      }
      const selectedMunicipality = location ? await resolveMunicipality(tx, location) : null;
      if (selectedMunicipality && data.municipalityId)
        invariant(selectedMunicipality.id === data.municipalityId, 400, "O munic\xEDpio informado n\xE3o corresponde \xE0 sele\xE7\xE3o do IBGE.");
      const municipalityId = data.role === "master" ? null : actor.role === "admin" ? actor.municipalityId : selectedMunicipality?.id ?? data.municipalityId ?? null;
      const adminId = isMunicipalStaff(data.role) ? actor.role === "admin" ? actor.id : data.adminId ?? null : null;
      if (previous) {
        invariant(
          previous.role === data.role && previous.municipalityId === municipalityId,
          400,
          "N\xEDvel e munic\xEDpio s\xE3o definidos na cria\xE7\xE3o. Desative o acesso anterior e crie o novo v\xEDnculo."
        );
      }
      invariant(
        id2 !== actor.id || data.active,
        400,
        "Voc\xEA precisa manter seu pr\xF3prio acesso ativo."
      );
      if (municipalityId) {
        const municipality = await tx.get("municipalities", municipalityId);
        invariant(
          municipality && (municipality.active || previous || selectedMunicipality && actor.role === "master"),
          400,
          "Selecione um munic\xEDpio ativo."
        );
      }
      if (data.role !== "master")
        invariant(municipalityId, 400, "Selecione o munic\xEDpio.");
      if (isMunicipalStaff(data.role)) {
        const admin = adminId ? await tx.get("users", adminId) : void 0;
        invariant(
          admin && admin.role === "admin" && admin.municipalityId === municipalityId && (admin.active || previous?.adminId === admin.id),
          400,
          "Selecione um admin ativo do munic\xEDpio."
        );
        invariant(
          data.role === "receptionist" || data.assignments.length,
          400,
          "Vincule ao menos uma unidade e servi\xE7o."
        );
      }
      const duplicate = (await tx.find("users", { email: data.email }))[0];
      if (data.role === "receptionist") {
        const unit = data.unitId ? await tx.get("units", data.unitId) : void 0;
        invariant(unit?.active && unit.municipalityId === municipalityId, 400, "Selecione uma unidade ativa do munic\xEDpio para a recep\xE7\xE3o.");
      }
      invariant(
        !duplicate || duplicate.id === id2,
        409,
        "Este e-mail j\xE1 est\xE1 cadastrado."
      );
      const previousAssignments = previous ? await tx.find("assignments", { userId: previous.id }) : [];
      for (const assignment of data.role === "attendant" ? data.assignments : []) {
        const service = await tx.get("services", assignment.serviceId);
        const unit = await tx.get("units", assignment.unitId);
        invariant(
          service && unit && service.unitId === unit.id && service.municipalityId === municipalityId && (service.active && unit.active || previousAssignments.some(
            (a) => a.serviceId === service.id && a.unitId === unit.id
          )),
          400,
          "H\xE1 um v\xEDnculo de unidade/servi\xE7o inv\xE1lido."
        );
      }
      invariant(
        previous || passwordHash,
        400,
        "Informe uma senha com ao menos 10 caracteres."
      );
      const values = {
        unitId: data.role === "receptionist" ? data.unitId : null,
        name: data.name,
        email: data.email,
        role: data.role,
        municipalityId,
        adminId,
        active: data.active
      };
      const user = previous ? await tx.update("users", previous.id, {
        ...values,
        ...passwordHash ? { passwordHash } : {}
      }) : await tx.insert("users", {
        ...values,
        passwordHash,
        id: uuid5()
      });
      await tx.remove("assignments", { userId: user.id });
      const uniqueServices = /* @__PURE__ */ new Set();
      for (const assignment of data.role === "attendant" ? data.assignments : []) {
        if (uniqueServices.has(assignment.serviceId)) continue;
        uniqueServices.add(assignment.serviceId);
        await tx.insert("assignments", {
          ...assignment,
          id: uuid5(),
          userId: user.id
        });
      }
      if (previous) await tx.remove("sessions", { userId: user.id });
      const { passwordHash: _, ...safe } = user;
      return {
        ...safe,
        assignments: data.role === "attendant" ? data.assignments : []
      };
    });
    if (id2) {
      const dependants = await this.store.find("users", { adminId: id2 });
      this.realtime.revoke([id2, ...dependants.map((u) => u.id)]);
    }
    return saved;
  }
};

// src/application/use-cases/care-service.ts
import { v4 as uuid6 } from "uuid";
var now = () => (/* @__PURE__ */ new Date()).toISOString();
var CareService = class {
  constructor(store, realtime) {
    this.store = store;
    this.realtime = realtime;
  }
  store;
  realtime;
  async activeService(tx, actor, id2, requireAssignment = true) {
    const service = await tx.get("services", id2);
    invariant(service?.active, 400, "Servi\xE7o indispon\xEDvel.");
    const unit = await tx.get("units", service.unitId);
    invariant(unit?.active, 400, "Unidade indispon\xEDvel.");
    const policy = new AccessPolicy(tx);
    if (requireAssignment) policy.service(actor, service);
    else policy.municipality(actor, service.municipalityId);
    return service;
  }
  async audience(tx, service) {
    const users2 = await tx.find("users", {
      municipalityId: service.municipalityId,
      active: true
    });
    const assignments2 = await tx.find("assignments", { serviceId: service.id });
    const masters = await tx.find("users", { role: "master", active: true });
    return [
      ...masters.map((u) => u.id),
      ...users2.filter(
        (u) => u.role === "admin" || u.role === "receptionist" && u.unitId === service.unitId || u.role === "attendant" && assignments2.some(
          (a) => a.userId === u.id && a.unitId === service.unitId
        )
      ).map((u) => u.id)
    ];
  }
  async notify(tx, service, title, message, appointmentId, recipients) {
    const audience = recipients ?? await this.audience(tx, service);
    const notifications2 = [];
    for (const userId of audience) {
      const notification = await tx.insert("notifications", {
        unitId: service.unitId,
        id: uuid6(),
        userId,
        municipalityId: service.municipalityId,
        title,
        message,
        appointmentId,
        readAt: null,
        createdAt: now()
      });
      notifications2.push({ id: notification.id, userId });
    }
    return { audience, notifications: notifications2 };
  }
  async event(tx, item, actor, title, detail) {
    await tx.insert("events", {
      id: uuid6(),
      municipalityId: item.municipalityId,
      caseId: item.caseId,
      appointmentId: item.id,
      actorId: actor.id,
      title,
      detail,
      createdAt: now()
    });
  }
  async list(actor) {
    const data = await this.store.find(
      "appointments",
      actor.role === "master" ? {} : { municipalityId: actor.municipalityId }
    );
    const policy = new AccessPolicy(this.store);
    return data.filter((a) => policy.visible(actor, a)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async detail(actor, id2) {
    const item = await this.store.get("appointments", id2);
    invariant(item, 404, "Atendimento n\xE3o encontrado.");
    new AccessPolicy(this.store).appointment(actor, item);
    const events2 = await this.store.find("events", { caseId: item.caseId });
    const referrals2 = await this.store.find("referrals", {
      appointmentId: item.id
    });
    return {
      appointment: item,
      events: events2.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      referrals: referrals2
    };
  }
  async create(actor, input) {
    new AccessPolicy(this.store).reception(actor);
    const data = appointmentSchema.parse(input);
    const result = await this.store.transaction(async (tx) => {
      await tx.get("users", actor.id, true);
      const existing = (await tx.find("appointments", {
        createdBy: actor.id,
        requestId: data.requestId
      }))[0];
      if (existing) {
        new AccessPolicy(tx).appointment(actor, existing);
        return { item: existing, audience: [], notifications: [] };
      }
      const service = await this.activeService(tx, actor, data.serviceId);
      invariant(
        service.unitId === data.unitId,
        400,
        "O servi\xE7o pertence a outra unidade."
      );
      const ticket = await tx.nextTicket(service.municipalityId);
      const { requestId, citizenName, cpf, demand, description, priority } = data;
      const item = await tx.insert("appointments", {
        id: uuid6(),
        caseId: uuid6(),
        requestId,
        protocol: `AT-${(/* @__PURE__ */ new Date()).getFullYear()}-${ticket.toString().padStart(6, "0")}`,
        ticket,
        municipalityId: service.municipalityId,
        citizenName,
        cpf,
        demand,
        description,
        priority,
        unitId: service.unitId,
        serviceId: service.id,
        status: "waiting",
        assignedTo: null,
        createdBy: actor.id,
        outcome: null,
        notes: null,
        createdAt: now(),
        startedAt: null,
        closedAt: null
      });
      await this.event(
        tx,
        item,
        actor,
        "Atendimento registrado",
        `Entrada na fila de ${service.name}.`
      );
      return {
        item,
        ...await this.notify(
          tx,
          service,
          "Novo atendimento na fila",
          `Senha ${ticket} \xB7 ${service.name}`,
          item.id
        )
      };
    });
    this.realtime.changed(result.audience);
    this.realtime.notificationCreated?.(result.notifications);
    this.realtime.unitChanged?.(result.item.unitId);
    return result.item;
  }
  async start(actor, id2) {
    new AccessPolicy(this.store).professional(actor);
    const result = await this.store.transaction(async (tx) => {
      const item = await tx.get("appointments", id2, true);
      invariant(item, 404, "Atendimento n\xE3o encontrado.");
      new AccessPolicy(tx).appointment(actor, item);
      const service = await this.activeService(tx, actor, item.serviceId);
      if (item.status === "in_progress" && item.assignedTo === actor.id)
        return { item, audience: [], notifications: [] };
      invariant(
        item.status === "waiting" || item.status === "called",
        409,
        "Este atendimento j\xE1 foi assumido ou encerrado."
      );
      invariant(item.status !== "called" || item.assignedTo === actor.id || actor.role !== "attendant", 403, "Esta senha foi chamada por outro profissional.");
      const updated = await tx.update("appointments", id2, {
        status: "in_progress",
        assignedTo: actor.id,
        startedAt: now()
      });
      for (const call of await tx.find("queueCalls", { appointmentId: id2, result: "called" }))
        await tx.update("queueCalls", call.id, { result: "arrived", closedAt: now() });
      await this.event(
        tx,
        updated,
        actor,
        "Atendimento iniciado",
        `Respons\xE1vel: ${actor.name}.`
      );
      const recipients = (await tx.find("users", { municipalityId: item.municipalityId, active: true })).filter((u) => u.role === "admin" || u.role === "receptionist" && u.unitId === item.unitId).map((u) => u.id);
      return {
        item: updated,
        ...await this.notify(
          tx,
          service,
          "Atendimento iniciado",
          `Senha ${item.ticket} \xB7 ${actor.name}`,
          item.id,
          recipients
        ),
        // Everyone in the service still needs the queue state, without an attendant alert.
        audience: await this.audience(tx, service)
      };
    });
    this.realtime.changed(result.audience);
    this.realtime.notificationCreated?.(result.notifications);
    this.realtime.unitChanged?.(result.item.unitId);
    return result.item;
  }
  async finish(actor, id2, input) {
    new AccessPolicy(this.store).professional(actor);
    const data = resultSchema.parse(input);
    const result = await this.store.transaction(async (tx) => {
      const item = await tx.get("appointments", id2, true);
      invariant(item, 404, "Atendimento n\xE3o encontrado.");
      new AccessPolicy(tx).appointment(actor, item);
      invariant(
        item.status === "in_progress",
        409,
        "O atendimento precisa estar em andamento."
      );
      invariant(
        actor.role !== "attendant" || item.assignedTo === actor.id,
        403,
        "Somente o profissional respons\xE1vel pode concluir."
      );
      let destination;
      if (data.action === "refer") {
        destination = await this.activeService(
          tx,
          actor,
          data.destinationServiceId,
          false
        );
        invariant(
          destination.municipalityId === item.municipalityId && destination.unitId !== item.unitId,
          400,
          "Selecione um servi\xE7o de outra unidade do mesmo munic\xEDpio."
        );
      }
      const updated = await tx.update("appointments", id2, {
        status: destination ? "referred" : "completed",
        outcome: data.outcome,
        notes: data.notes,
        closedAt: now()
      });
      await this.event(tx, updated, actor, "Resultado registrado", data.notes);
      const origin = await tx.get("services", item.serviceId);
      let audience = origin ? await this.audience(tx, origin) : [];
      let notifications2 = [];
      if (destination) {
        await tx.insert("referrals", {
          id: uuid6(),
          municipalityId: item.municipalityId,
          appointmentId: id2,
          destinationServiceId: destination.id,
          reason: data.referralReason,
          status: "pending",
          acceptedBy: null,
          nextAppointmentId: null,
          createdAt: now(),
          acceptedAt: null
        });
        await this.event(
          tx,
          updated,
          actor,
          "Encaminhamento enviado",
          `${destination.name}. ${data.referralReason}`
        );
        const notification = await this.notify(
          tx,
          destination,
          "Encaminhamento recebido",
          `${item.protocol} \xB7 ${destination.name}`,
          null
        );
        audience = [...audience, ...notification.audience];
        notifications2 = notification.notifications;
      }
      return { item: updated, audience, notifications: notifications2 };
    });
    this.realtime.changed(result.audience);
    this.realtime.notificationCreated?.(result.notifications);
    this.realtime.unitChanged?.(result.item.unitId);
    return result.item;
  }
  async referrals(actor) {
    const referrals2 = await this.store.find(
      "referrals",
      actor.role === "master" ? {} : { municipalityId: actor.municipalityId }
    );
    const appointments2 = await this.list(actor);
    const allowed = new Set(appointments2.map((a) => a.id));
    return (await Promise.all(
      referrals2.map(async (referral) => {
        const service = await this.store.get(
          "services",
          referral.destinationServiceId
        );
        const canReceive = actor.role !== "receptionist" && service && (actor.role !== "attendant" || actor.assignments.some(
          (a) => a.serviceId === service.id && a.unitId === service.unitId
        ));
        const receptionDestination = actor.role === "receptionist" && service?.unitId === actor.unitId;
        if (!allowed.has(referral.appointmentId) && !canReceive && !receptionDestination) return null;
        const appointment = await this.store.get(
          "appointments",
          referral.appointmentId
        );
        const originService = appointment ? await this.store.get("services", appointment.serviceId) : void 0;
        const originUnit = originService ? await this.store.get("units", originService.unitId) : void 0;
        const destinationUnit = service ? await this.store.get("units", service.unitId) : void 0;
        return {
          ...referral,
          origin: appointment,
          canReceive: !!canReceive,
          originLabel: `${originUnit?.name ?? "Unidade de origem"} \xB7 ${originService?.name ?? "Servi\xE7o de origem"}`,
          destinationLabel: `${destinationUnit?.name ?? "Unidade de destino"} \xB7 ${service?.name ?? "Servi\xE7o de destino"}`
        };
      })
    )).filter((x) => x !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async referralHistory(actor, id2) {
    const referral = (await this.referrals(actor)).find((r) => r.id === id2);
    invariant(referral?.origin, 404, "Encaminhamento n\xE3o encontrado.");
    return (await this.store.find("events", { caseId: referral.origin.caseId })).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async accept(actor, id2) {
    new AccessPolicy(this.store).professional(actor);
    const result = await this.store.transaction(async (tx) => {
      const referral = await tx.get("referrals", id2, true);
      invariant(referral, 404, "Encaminhamento n\xE3o encontrado.");
      const destination = await this.activeService(
        tx,
        actor,
        referral.destinationServiceId
      );
      if (referral.status === "accepted") {
        const item2 = await tx.get("appointments", referral.nextAppointmentId);
        invariant(item2, 409, "Atendimento de continuidade indispon\xEDvel.");
        return { item: item2, audience: [], notifications: [] };
      }
      const origin = await tx.get("appointments", referral.appointmentId);
      invariant(origin, 404, "Atendimento de origem n\xE3o encontrado.");
      const ticket = await tx.nextTicket(origin.municipalityId);
      const item = await tx.insert("appointments", {
        ...origin,
        id: uuid6(),
        requestId: uuid6(),
        ticket,
        unitId: destination.unitId,
        serviceId: destination.id,
        createdBy: actor.id,
        status: "waiting",
        assignedTo: null,
        outcome: null,
        notes: null,
        createdAt: now(),
        startedAt: null,
        closedAt: null,
        description: `Continuidade do protocolo ${origin.protocol}. ${referral.reason}`
      });
      await tx.update("referrals", id2, {
        status: "accepted",
        acceptedBy: actor.id,
        acceptedAt: now(),
        nextAppointmentId: item.id
      });
      await this.event(
        tx,
        item,
        actor,
        "Continuidade recebida",
        `Entrada na fila de ${destination.name}.`
      );
      const originService = await tx.get("services", origin.serviceId);
      const notification = await this.notify(
        tx,
        destination,
        "Continuidade na fila",
        `${item.protocol} \xB7 senha ${ticket}`,
        item.id
      );
      return {
        item,
        notifications: notification.notifications,
        audience: [
          ...notification.audience,
          ...originService ? await this.audience(tx, originService) : []
        ]
      };
    });
    this.realtime.changed(result.audience);
    this.realtime.notificationCreated?.(result.notifications);
    this.realtime.unitChanged?.(result.item.unitId);
    return result.item;
  }
  async notifications(actor) {
    return (await this.store.find("notifications", { userId: actor.id })).filter((n) => actor.role !== "attendant" || n.title !== "Atendimento iniciado").filter((n) => actor.role !== "receptionist" || n.unitId === actor.unitId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200);
  }
  async readNotification(actor, id2) {
    const item = await this.store.get("notifications", id2);
    invariant(item?.userId === actor.id, 404, "Notifica\xE7\xE3o n\xE3o encontrada.");
    invariant(actor.role !== "receptionist" || item.unitId === actor.unitId, 404, "Notifica\xE7\xE3o fora da unidade da recep\xE7\xE3o.");
    await this.store.update("notifications", id2, {
      readAt: item.readAt ?? now()
    });
    this.realtime.changed([actor.id]);
  }
};

// src/application/use-cases/report-service.ts
var ReportService = class {
  constructor(store, care) {
    this.store = store;
    this.care = care;
  }
  store;
  care;
  async generate(actor, input) {
    const filters = periodSchema.parse(input);
    const from = filters.from ? Date.parse(filters.from + "T00:00:00-03:00") : -Infinity;
    const to = filters.to ? Date.parse(filters.to + "T23:59:59.999-03:00") : Infinity;
    const appointments2 = (await this.care.list(actor)).filter(
      (a) => Date.parse(a.createdAt) >= from && Date.parse(a.createdAt) <= to && (!filters.unitId || a.unitId === filters.unitId) && (!filters.serviceId || a.serviceId === filters.serviceId)
    );
    const ids = new Set(appointments2.map((a) => a.id));
    const referrals2 = (await this.store.find(
      "referrals",
      actor.role === "master" ? {} : { municipalityId: actor.municipalityId }
    )).filter((r) => ids.has(r.appointmentId));
    const units2 = await this.store.find(
      "units",
      actor.role === "master" ? {} : { municipalityId: actor.municipalityId }
    );
    const demands = /* @__PURE__ */ new Map();
    for (const item of appointments2)
      demands.set(item.demand, (demands.get(item.demand) ?? 0) + 1);
    return {
      total: appointments2.length,
      withResult: appointments2.filter((a) => a.outcome).length,
      waiting: appointments2.filter((a) => a.status === "waiting").length,
      inProgress: appointments2.filter((a) => a.status === "in_progress").length,
      referrals: referrals2.length,
      units: units2.map((u) => ({
        name: u.name,
        total: appointments2.filter((a) => a.unitId === u.id).length,
        withResult: appointments2.filter((a) => a.unitId === u.id && a.outcome).length,
        referrals: referrals2.filter(
          (r) => appointments2.find((a) => a.id === r.appointmentId)?.unitId === u.id
        ).length
      })).filter((u) => u.total > 0),
      outcomes: Object.keys(outcomeLabels).map((outcome) => ({
        name: outcomeLabels[outcome],
        total: appointments2.filter((a) => a.outcome === outcome).length
      })),
      demands: Array.from(demands, ([name2, total]) => ({ name: name2, total })).sort(
        (a, b) => b.total - a.total
      ),
      period: { from: filters.from, to: filters.to }
    };
  }
};

// src/infrastructure/realtime/socket-gateway.ts
import { Server } from "socket.io";
import cookieParser from "cookie-parser";
var SocketGateway = class {
  io;
  attach(server, auth, origin, waiting) {
    this.io = new Server(server, {
      cors: { origin, credentials: true },
      allowRequest: (request, callback) => callback(null, request.headers.origin === origin)
    });
    this.io.use(async (socket, next) => {
      try {
        const parsed = {
          headers: { cookie: socket.request.headers.cookie ?? "" }
        };
        cookieParser()(parsed, {}, () => {
        });
        const session = await auth.authenticate(parsed.cookies?.vigia_session);
        socket.data.userId = session.user.id;
        socket.data.token = parsed.cookies?.vigia_session;
        socket.data.sessionId = session.sessionId;
        await socket.join("user:" + session.user.id);
        await socket.join("session:" + session.sessionId);
        next();
      } catch {
        next(new Error("Sess\xE3o inv\xE1lida."));
      }
    });
    this.io.on("connection", (socket) => {
      const timer = setInterval(async () => {
        try {
          await auth.authenticate(socket.data.token);
        } catch {
          socket.emit("session:expired");
          socket.disconnect(true);
        }
      }, 3e4);
      timer.unref();
      socket.on("disconnect", () => clearInterval(timer));
    });
    const display = this.io.of("/waiting");
    display.use(async (socket, next) => {
      try {
        const key = socket.handshake.auth?.key;
        if (typeof key !== "string" || !waiting) throw new Error("Painel inv\xE1lido");
        const { unit } = await waiting.boardUnit(key);
        socket.data.unitId = unit.id;
        socket.data.waitingKey = key;
        await socket.join("unit:" + unit.id);
        next();
      } catch {
        next(new Error("Painel de espera indispon\xEDvel."));
      }
    });
    display.on("connection", (socket) => {
      const timer = setInterval(async () => {
        try {
          await waiting.boardUnit(socket.data.waitingKey);
        } catch {
          socket.emit("panel:unavailable");
          socket.disconnect(true);
        }
      }, 3e4);
      timer.unref();
      socket.on("disconnect", () => clearInterval(timer));
    });
  }
  changed(userIds) {
    for (const id2 of new Set(userIds))
      this.io?.to("user:" + id2).emit("data:changed");
  }
  notificationCreated(notifications2) {
    for (const { id: id2, userId } of notifications2)
      this.io?.to("user:" + userId).emit("notification:created", { id: id2 });
  }
  unitChanged(unitId) {
    this.io?.of("/waiting").to("unit:" + unitId).emit("queue:changed");
  }
  revoke(userIds) {
    for (const id2 of new Set(userIds)) {
      this.io?.to("user:" + id2).emit("session:expired");
      this.io?.in("user:" + id2).disconnectSockets(true);
    }
  }
  endSession(sessionId) {
    this.io?.to("session:" + sessionId).emit("session:expired");
    this.io?.in("session:" + sessionId).disconnectSockets(true);
  }
  async close() {
    await this.io?.close();
  }
};

// src/infrastructure/localities/ibge-localities.ts
import { z as z3 } from "zod";
var locality = z3.object({ id: z3.number().int(), nome: z3.string() });
var stateSchema = locality.extend({ sigla: z3.string().regex(/^[A-Z]{2}$/) });
var IbgeLocalities = class {
  cache = /* @__PURE__ */ new Map();
  async get(path, schema) {
    const cached = this.cache.get(path);
    if (cached && cached.expires > Date.now()) return cached.data;
    try {
      const response = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/${path}?orderBy=nome`, {
        signal: AbortSignal.timeout(1e4)
      });
      if (!response.ok) throw new Error("IBGE indispon\xEDvel");
      const data = schema.parse(await response.json());
      this.cache.set(path, { data, expires: Date.now() + 864e5 });
      return data;
    } catch {
      throw new AppError(503, "N\xE3o foi poss\xEDvel consultar o IBGE. Tente novamente em instantes.");
    }
  }
  states() {
    return this.get("estados", z3.array(stateSchema));
  }
  municipalities(state) {
    const valid = z3.string().regex(/^[A-Z]{2}$/).parse(state);
    return this.get(`estados/${valid}/municipios`, z3.array(locality));
  }
};

// src/application/use-cases/queue-service.ts
import { randomBytes as randomBytes2 } from "crypto";
import { v4 as uuid7 } from "uuid";
var QueueService = class {
  constructor(store, realtime) {
    this.store = store;
    this.realtime = realtime;
  }
  store;
  realtime;
  async callHistory(actor) {
    invariant(actor.role === "attendant", 403, "Apenas atendentes podem consultar o painel de chamadas.");
    const assignments2 = await this.store.find("assignments", { userId: actor.id });
    const services2 = await Promise.all(assignments2.map((a) => this.store.get("services", a.serviceId)));
    const validServices = services2.filter((s) => s?.active);
    const calls = (await Promise.all(validServices.map((s) => this.store.find("queueCalls", { serviceId: s.id })))).flat().sort((a, b) => b.calledAt.localeCompare(a.calledAt)).slice(0, 100);
    return calls.map((call) => ({
      id: call.id,
      appointmentId: call.appointmentId,
      ticket: call.ticket,
      serviceId: call.serviceId,
      serviceName: validServices.find((s) => s.id === call.serviceId)?.name ?? "Atendimento",
      destination: call.destination,
      calledAt: call.calledAt,
      result: call.result
    }));
  }
  requireAttendant(actor) {
    invariant(actor.role === "attendant", 403, "Apenas atendentes podem chamar senhas.");
  }
  async unitAccess(actor, unitId) {
    const policy = new AccessPolicy(this.store);
    policy.reception(actor);
    const unit = await this.store.get("units", unitId);
    invariant(unit?.active, 404, "Unidade indispon\xEDvel.");
    policy.municipality(actor, unit.municipalityId);
    invariant(actor.role !== "receptionist" || actor.unitId === unit.id, 403, "Painel de outra unidade.");
    return unit;
  }
  async link(actor, unitId, rotate = false) {
    await this.unitAccess(actor, unitId);
    if (rotate) new AccessPolicy(this.store).manager(actor);
    const unit = await this.store.transaction(async (tx) => {
      const unit2 = await tx.get("units", unitId, true);
      invariant(unit2, 404, "Unidade n\xE3o encontrada.");
      return unit2.waitingKey && !rotate ? unit2 : tx.update("units", unitId, { waitingKey: randomBytes2(32).toString("hex") });
    });
    this.realtime.unitChanged?.(unitId);
    return { path: `/espera/${unit.waitingKey}` };
  }
  async boardUnit(key) {
    invariant(/^[a-f0-9]{64}$/.test(key), 404, "Painel de espera indispon\xEDvel.");
    const unit = (await this.store.find("units", { waitingKey: key }))[0];
    invariant(unit?.active, 404, "Painel de espera indispon\xEDvel.");
    const municipality = await this.store.get("municipalities", unit.municipalityId);
    invariant(municipality && municipalityAccess(municipality) === "active", 403, "Painel temporariamente indispon\xEDvel.");
    return { unit, municipality };
  }
  async board(key) {
    const { unit, municipality } = await this.boardUnit(key);
    const services2 = await this.store.find("services", { unitId: unit.id });
    const appointments2 = await this.store.find("appointments", { unitId: unit.id });
    const today = todayInBrazil();
    const calls = (await this.store.find("queueCalls", { unitId: unit.id })).filter((c) => c.result === "called" || todayInBrazil(new Date(c.calledAt)) === today).sort((a, b) => b.calledAt.localeCompare(a.calledAt) || b.id.localeCompare(a.id));
    const safeCall = (call) => ({
      id: call.id,
      ticket: call.ticket,
      serviceName: services2.find((s) => s.id === call.serviceId)?.name ?? "Atendimento",
      destination: call.destination,
      calledAt: call.calledAt,
      result: call.result
    });
    const positions = /* @__PURE__ */ new Map();
    return {
      unit: { id: unit.id, name: unit.name, municipality: `${municipality.name} \xB7 ${municipality.state}` },
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      current: calls.filter((c) => c.result === "called").slice(0, 20).map(safeCall),
      history: calls.filter((c) => c.result !== "called").slice(0, 30).map(safeCall),
      queue: appointments2.filter((a) => a.status === "waiting").sort(compareQueue).map((a) => {
        const position = (positions.get(a.serviceId) ?? 0) + 1;
        positions.set(a.serviceId, position);
        return {
          ticket: a.ticket,
          serviceId: a.serviceId,
          serviceName: services2.find((s) => s.id === a.serviceId)?.name ?? "Atendimento",
          position,
          priority: a.priority
        };
      })
    };
  }
  async service(tx, actor, serviceId) {
    new AccessPolicy(tx).professional(actor);
    const service = await tx.get("services", serviceId, true);
    invariant(service?.active, 404, "Servi\xE7o indispon\xEDvel.");
    new AccessPolicy(tx).service(actor, service);
    invariant((await tx.get("units", service.unitId))?.active, 400, "Unidade indispon\xEDvel.");
    return service;
  }
  async recordCall(tx, actor, item, destination) {
    invariant(["waiting", "called", "no_show"].includes(item.status), 409, "Esta ficha n\xE3o est\xE1 dispon\xEDvel para chamada.");
    invariant(item.status !== "called" || item.assignedTo === actor.id || actor.role !== "attendant", 409, "A senha est\xE1 sendo chamada por outro profissional.");
    const outstanding = await tx.find("appointments", { serviceId: item.serviceId, assignedTo: actor.id, status: "called" });
    invariant(!outstanding.some((a) => a.id !== item.id), 409, "Confirme a chegada ou registre o n\xE3o comparecimento da senha anterior.");
    const at = (/* @__PURE__ */ new Date()).toISOString();
    for (const call of await tx.find("queueCalls", { appointmentId: item.id, result: "called" }))
      await tx.update("queueCalls", call.id, { result: "recalled", closedAt: at });
    await tx.insert("queueCalls", {
      id: uuid7(),
      appointmentId: item.id,
      unitId: item.unitId,
      serviceId: item.serviceId,
      ticket: item.ticket,
      destination,
      calledBy: actor.id,
      calledAt: at,
      closedAt: null,
      result: "called"
    });
    await tx.insert("events", {
      id: uuid7(),
      municipalityId: item.municipalityId,
      caseId: item.caseId,
      appointmentId: item.id,
      actorId: actor.id,
      title: "Senha chamada",
      detail: `Senha S-${item.ticket.toString().padStart(3, "0")} \xB7 ${destination}`,
      createdAt: at
    });
    return tx.update("appointments", item.id, { status: "called", assignedTo: actor.id });
  }
  async next(tx, actor, serviceId, destination) {
    const candidates = (await tx.find("appointments", { serviceId, status: "waiting" })).sort(compareQueue);
    if (!candidates[0]) return null;
    const item = await tx.get("appointments", candidates[0].id, true);
    invariant(item?.status === "waiting", 409, "A fila foi atualizada. Tente novamente.");
    return this.recordCall(tx, actor, item, destination);
  }
  async publish(unitId) {
    const unit = await this.store.get("units", unitId);
    if (!unit) return;
    const users2 = await this.store.find("users", { active: true });
    this.realtime.changed(users2.filter((u) => u.role === "master" || u.municipalityId === unit.municipalityId).map((u) => u.id));
    this.realtime.unitChanged?.(unitId);
  }
  async call(actor, id2, input) {
    this.requireAttendant(actor);
    const data = callSchema.parse(input ?? {});
    const previous = await this.store.get("appointments", id2);
    invariant(previous, 404, "Atendimento n\xE3o encontrado.");
    const result = await this.store.transaction(async (tx) => {
      await this.service(tx, actor, previous.serviceId);
      const item = await tx.get("appointments", id2, true);
      invariant(item, 404, "Atendimento n\xE3o encontrado.");
      return this.recordCall(tx, actor, item, data.destination);
    });
    await this.publish(result.unitId);
    return result;
  }
  async callNext(actor, serviceId, input) {
    this.requireAttendant(actor);
    const data = callSchema.parse(input ?? {});
    const result = await this.store.transaction(async (tx) => {
      const service = await this.service(tx, actor, serviceId);
      return { unitId: service.unitId, item: await this.next(tx, actor, serviceId, data.destination) };
    });
    await this.publish(result.unitId);
    return result.item;
  }
  async noShow(actor, id2, input) {
    this.requireAttendant(actor);
    const data = noShowSchema.parse(input ?? {});
    const previous = await this.store.get("appointments", id2);
    invariant(previous, 404, "Atendimento n\xE3o encontrado.");
    const result = await this.store.transaction(async (tx) => {
      await this.service(tx, actor, previous.serviceId);
      const item = await tx.get("appointments", id2, true);
      invariant(item?.status === "called", 409, "Somente uma senha chamada pode ser marcada como n\xE3o compareceu.");
      invariant(item.assignedTo === actor.id || actor.role !== "attendant", 403, "A chamada pertence a outro profissional.");
      const at = (/* @__PURE__ */ new Date()).toISOString();
      for (const call of await tx.find("queueCalls", { appointmentId: id2, result: "called" }))
        await tx.update("queueCalls", call.id, { result: "missed", closedAt: at });
      const missed = await tx.update("appointments", id2, { status: "no_show", assignedTo: null });
      await tx.insert("events", {
        id: uuid7(),
        municipalityId: item.municipalityId,
        caseId: item.caseId,
        appointmentId: id2,
        actorId: actor.id,
        title: "N\xE3o compareceu \xE0 chamada",
        detail: "Ficha mantida no hist\xF3rico para nova chamada.",
        createdAt: at
      });
      return { missed, next: data.callNext ? await this.next(tx, actor, item.serviceId, data.destination) : null };
    });
    await this.publish(result.missed.unitId);
    return result;
  }
};

// src/presentation/http/app.ts
async function createApp(store, env2, gateway = new SocketGateway(), localities = new IbgeLocalities()) {
  const app2 = Fastify({
    logger: env2.NODE_ENV !== "test" ? { redact: ["req.headers.cookie", "req.headers.authorization", "req.url"] } : false,
    trustProxy: env2.TRUST_PROXY,
    bodyLimit: 1e5
  });
  const passwords = new ArgonPasswords();
  const auth = new AuthService(
    store,
    passwords,
    new JwtTokens(env2.JWT_SECRET),
    gateway,
    localities
  );
  const directory = new DirectoryService(store, passwords, gateway, localities);
  const invitations2 = new InvitationService(store);
  const care = new CareService(store, gateway);
  const queue = new QueueService(store, gateway);
  const reports = new ReportService(store, care);
  const origin = new URL(env2.WEB_ORIGIN).origin;
  await app2.register(middie);
  app2.use(
    cors({
      origin,
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "OPTIONS"],
      allowedHeaders: ["Content-Type", "X-Vigia-Request"]
    })
  );
  const parseCookies = cookieParser2();
  app2.use((req, res, next) => parseCookies(req, res, next));
  await app2.register(rateLimit, { max: 300, timeWindow: "1 minute" });
  app2.decorateRequest("actor");
  app2.decorateRequest("sessionId", "");
  app2.addHook("onSend", async (_request, reply) => {
    reply.header("Cache-Control", "no-store").header("X-Content-Type-Options", "nosniff").header("Referrer-Policy", "same-origin");
  });
  app2.addHook("preHandler", async (request) => {
    if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
    invariant(
      request.headers.origin === origin && request.headers["x-vigia-request"] === "1",
      403,
      "Origem de requisi\xE7\xE3o inv\xE1lida."
    );
  });
  const authenticated = async (request) => {
    const parsed = request.raw;
    const session = await auth.authenticate(parsed.cookies?.vigia_session);
    request.actor = session.user;
    request.sessionId = session.sessionId;
  };
  const idOf = (request) => z4.object({ id: z4.uuid() }).parse(request.params).id;
  const cookieOptions = {
    httpOnly: true,
    secure: env2.COOKIE_SECURE,
    sameSite: "lax",
    path: "/api"
  };
  app2.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError)
      return reply.status(400).send({ message: error.issues[0]?.message ?? "Dados inv\xE1lidos." });
    if (error instanceof AppError)
      return reply.status(error.status).send({ message: error.message });
    const pgError = error;
    const code = pgError.cause?.code ?? pgError.code;
    if (code === "23505")
      return reply.status(409).send({
        message: "Este registro j\xE1 existe. Atualize a p\xE1gina e tente novamente."
      });
    if (code === "23503" || code === "23514")
      return reply.status(400).send({ message: "H\xE1 um v\xEDnculo inv\xE1lido neste cadastro." });
    if (pgError.statusCode && pgError.statusCode < 500)
      return reply.status(pgError.statusCode).send({ message: error.message });
    request.log.error({ err: error }, "Falha na requisi\xE7\xE3o");
    return reply.status(500).send({ message: "N\xE3o foi poss\xEDvel concluir. Tente novamente." });
  });
  app2.get("/api/health", async () => ({ status: "ok" }));
  app2.get("/api/waiting/:key", async (request, reply) => {
    reply.header("Referrer-Policy", "no-referrer");
    return queue.board(z4.object({ key: z4.string().max(128) }).parse(request.params).key);
  });
  app2.get("/api/locations/states", () => localities.states());
  app2.get("/api/locations/states/:state/municipalities", (request) => localities.municipalities(z4.object({ state: z4.string().regex(/^[A-Z]{2}$/) }).parse(request.params).state));
  app2.get("/api/auth/invitations/:token", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, (request) => invitations2.details(z4.object({ token: z4.string().max(128) }).parse(request.params).token));
  app2.post(
    "/api/auth/register",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => reply.code(201).send(await auth.register(request.body))
  );
  app2.post(
    "/api/auth/login",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const result = await auth.login(request.body);
      reply.header(
        "Set-Cookie",
        serialize("vigia_session", result.token, {
          ...cookieOptions,
          path: "/",
          maxAge: result.maxAge
        })
      );
      return { user: result.user };
    }
  );
  app2.get("/api/auth/me", { preHandler: authenticated }, async (request) => ({
    user: request.actor
  }));
  app2.post(
    "/api/auth/logout",
    { preHandler: authenticated },
    async (request, reply) => {
      await auth.logout(request.sessionId, request.actor.id);
      reply.header(
        "Set-Cookie",
        serialize("vigia_session", "", {
          ...cookieOptions,
          path: "/",
          maxAge: 0
        })
      );
      return { ok: true };
    }
  );
  await app2.register(
    async (protectedApp) => {
      protectedApp.addHook("preHandler", authenticated);
      protectedApp.post("/units/:id/waiting-link", (request) => queue.link(request.actor, idOf(request)));
      protectedApp.post("/units/:id/waiting-link/rotate", (request) => queue.link(request.actor, idOf(request), true));
      protectedApp.post("/appointments/:id/call", (request) => queue.call(request.actor, idOf(request), request.body));
      protectedApp.post("/appointments/:id/no-show", (request) => queue.noShow(request.actor, idOf(request), request.body));
      protectedApp.post("/services/:id/call-next", (request) => queue.callNext(request.actor, idOf(request), request.body));
      protectedApp.get("/queue/calls", (request) => queue.callHistory(request.actor));
      protectedApp.get("/invitations", (request) => invitations2.list(request.actor));
      protectedApp.post("/invitations", async (request, reply) => reply.code(201).send(await invitations2.create(request.actor, request.body)));
      protectedApp.post("/invitations/:id/revoke", (request) => invitations2.revoke(request.actor, idOf(request)));
      protectedApp.get(
        "/catalog",
        (request) => directory.catalog(request.actor)
      );
      protectedApp.get("/users", (request) => directory.users(request.actor));
      protectedApp.post(
        "/users",
        (request, reply) => directory.saveUser(request.actor, request.body).then((user) => reply.code(201).send(user))
      );
      protectedApp.put(
        "/users/:id",
        (request) => directory.saveUser(request.actor, request.body, idOf(request))
      );
      protectedApp.post(
        "/municipalities",
        (request) => directory.saveMunicipality(request.actor, request.body)
      );
      protectedApp.put(
        "/municipalities/:id",
        (request) => directory.saveMunicipality(request.actor, request.body, idOf(request))
      );
      protectedApp.post(
        "/units",
        (request) => directory.saveUnit(request.actor, request.body)
      );
      protectedApp.put(
        "/units/:id",
        (request) => directory.saveUnit(request.actor, request.body, idOf(request))
      );
      protectedApp.post(
        "/services",
        (request) => directory.saveService(request.actor, request.body)
      );
      protectedApp.put(
        "/services/:id",
        (request) => directory.saveService(request.actor, request.body, idOf(request))
      );
      protectedApp.get("/appointments", (request) => care.list(request.actor));
      protectedApp.post(
        "/appointments",
        async (request, reply) => reply.code(201).send(await care.create(request.actor, request.body))
      );
      protectedApp.get(
        "/appointments/:id",
        (request) => care.detail(request.actor, idOf(request))
      );
      protectedApp.post(
        "/appointments/:id/start",
        (request) => care.start(request.actor, idOf(request))
      );
      protectedApp.post(
        "/appointments/:id/result",
        (request) => care.finish(request.actor, idOf(request), request.body)
      );
      protectedApp.get(
        "/referrals",
        (request) => care.referrals(request.actor)
      );
      protectedApp.get(
        "/referrals/:id/history",
        (request) => care.referralHistory(request.actor, idOf(request))
      );
      protectedApp.post(
        "/referrals/:id/accept",
        (request) => care.accept(request.actor, idOf(request))
      );
      protectedApp.get(
        "/notifications",
        (request) => care.notifications(request.actor)
      );
      protectedApp.patch("/notifications/:id/read", async (request) => {
        await care.readNotification(request.actor, idOf(request));
        return { ok: true };
      });
      protectedApp.get(
        "/reports",
        (request) => reports.generate(request.actor, request.query)
      );
    },
    { prefix: "/api" }
  );
  gateway.attach(app2.server, auth, origin, queue);
  app2.addHook("onClose", async () => {
    await gateway.close();
  });
  return { app: app2, auth, directory, care, reports };
}

// src/main.ts
var env = readEnv();
var { pool, db } = connect(env.DATABASE_URL);
var { app } = await createApp(new DrizzleStore(db), env);
app.addHook("onClose", async () => pool.end());
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(
    signal,
    () => app.close().catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
  );
try {
  await pool.query("SELECT 1");
  await app.listen({ host: env.HOST, port: env.PORT });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
