import {
  and,
  eq,
  isNull,
  sql,
  type SQL,
  getTableColumns,
  type Column,
} from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Store } from "../../application/ports/store.js";
import type { Entities, EntityName } from "../../domain/entities.js";
import * as schema from "../database/schema.js";

export type Database = NodePgDatabase<typeof schema>;
const tables = {
  queueCalls: schema.queueCalls,
  invitations: schema.invitations,
  municipalities: schema.municipalities,
  units: schema.units,
  services: schema.services,
  specialties: schema.specialties,
  users: schema.users,
  assignments: schema.assignments,
  sessions: schema.sessions,
  appointments: schema.appointments,
  referrals: schema.referrals,
  notifications: schema.notifications,
  events: schema.events,
};
export class DrizzleStore implements Store {
  constructor(private db: Database) {}
  private entity<K extends EntityName>(row: unknown): Entities[K] {
    const entity = { ...(row as Record<string, unknown>) };
    // PostgreSQL timestamp strings are normalized for browsers including Safari.
    for (const field of [
      "createdAt",
      "expiresAt",
      "startedAt",
      "closedAt",
      "acceptedAt",
      "readAt",
      "usedAt",
      "revokedAt",
      "calledAt",
      "deletedAt",
    ]) {
      const value = entity[field];
      if (typeof value === "string")
        entity[field] = new Date(value).toISOString();
    }
    return entity as unknown as Entities[K];
  }
  private where<K extends EntityName>(
    name: K,
    filter: Partial<Entities[K]>,
  ): SQL | undefined {
    const columns = getTableColumns(tables[name]) as Record<string, Column>;
    return and(
      ...Object.entries(filter).map(([key, value]) => {
        const column = columns[key];
        if (!column) throw new Error("Campo de filtro desconhecido.");
        return value === null ? isNull(column) : eq(column, value);
      }),
    );
  }
  async find<K extends EntityName>(
    name: K,
    filter: Partial<Entities[K]> = {},
  ): Promise<Entities[K][]> {
    const table: PgTable = tables[name];
    const rows = await this.db
      .select()
      .from(table)
      .where(this.where(name, filter));
    return rows.map((row) => this.entity<K>(row));
  }
  async get<K extends EntityName>(
    name: K,
    id: string,
    lock = false,
  ): Promise<Entities[K] | undefined> {
    const table: PgTable = tables[name];
    const query = this.db.select().from(table).where(eq(tables[name].id, id));
    const rows = await (lock ? query.for("update") : query);
    return rows[0] ? this.entity<K>(rows[0]) : undefined;
  }
  async insert<K extends EntityName>(
    name: K,
    entity: Entities[K],
  ): Promise<Entities[K]> {
    // The entity map and schema share field names. This boundary is the only dynamic SQL adapter.
    const table: PgTable = tables[name];
    const rows = await this.db
      .insert(table)
      .values(entity as unknown as Record<string, unknown>)
      .returning();
    return this.entity<K>(rows[0]);
  }
  async update<K extends EntityName>(
    name: K,
    id: string,
    changes: Partial<Entities[K]>,
  ): Promise<Entities[K]> {
    const table: PgTable = tables[name];
    const rows = await this.db
      .update(table)
      .set(changes as Record<string, unknown>)
      .where(eq(tables[name].id, id))
      .returning();
    if (!rows[0])
      throw new Error("Registro não encontrado durante atualização.");
    return this.entity<K>(rows[0]);
  }
  async remove<K extends EntityName>(name: K, filter: Partial<Entities[K]>) {
    if (!Object.keys(filter).length)
      throw new Error("Exclusão requer um filtro.");
    await this.db.delete(tables[name]).where(this.where(name, filter));
  }
  async nextTicket(municipalityId: string, issuedOn: string) {
    const rows = await this.db
      .update(schema.municipalities)
      .set({
        ticketCounter: sql`CASE WHEN ${schema.municipalities.ticketCounterDate} IS DISTINCT FROM ${issuedOn}::date THEN 1 ELSE ${schema.municipalities.ticketCounter} + 1 END`,
        ticketCounterDate: issuedOn,
      })
      .where(eq(schema.municipalities.id, municipalityId))
      .returning({ ticket: schema.municipalities.ticketCounter });
    if (!rows[0]) throw new Error("Município inexistente.");
    return rows[0].ticket;
  }
  async transaction<T>(operation: (store: Store) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) =>
      operation(new DrizzleStore(tx as unknown as Database)),
    );
  }
}
