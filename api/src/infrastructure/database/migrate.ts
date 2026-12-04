import "dotenv/config";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { connect } from "./connection.js";
if (!process.env.DATABASE_URL)
  throw new Error("Configure DATABASE_URL em apps/api/.env.");
const { db, pool } = connect(process.env.DATABASE_URL);
try {
  await migrate(db, {
    migrationsFolder: fileURLToPath(
      new URL("../../../drizzle", import.meta.url),
    ),
  });
  console.log("Migrações aplicadas.");
} finally {
  await pool.end();
}
