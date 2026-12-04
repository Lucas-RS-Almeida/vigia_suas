import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema.js";

export function connect(connectionString: string) {
  const pool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });
  pool.on("error", (error) =>
    console.error("Conexão PostgreSQL indisponível:", error.message),
  );
  return { pool, db: drizzle(pool, { schema }) };
}
