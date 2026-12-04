import "dotenv/config";
import { z } from "zod";
import { connect } from "./connection.js";
import { DrizzleStore } from "../repositories/drizzle-store.js";
import { seedDemo } from "./seed-demo.js";

const data = z
  .object({
    DATABASE_URL: z.string().min(1),
    DEMO_PASSWORD: z.string().min(10).max(128),
  })
  .parse(process.env);
const { db, pool } = connect(data.DATABASE_URL);
try {
  await seedDemo(new DrizzleStore(db), data.DEMO_PASSWORD, {
    changed() {},
    revoke() {},
  });
  console.log(
    "Demonstração criada. Contas: admin@demo.local, recepcao@demo.local, atendente@demo.local e destino@demo.local. Senha definida em DEMO_PASSWORD.",
  );
} finally {
  await pool.end();
}
