import "dotenv/config";
import { z } from "zod";
import { v4 as uuid } from "uuid";
import { connect } from "./connection.js";
import { DrizzleStore } from "../repositories/drizzle-store.js";
import { ArgonPasswords } from "../security/adapters.js";

const data = z
  .object({
    DATABASE_URL: z.string().min(1),
    MASTER_EMAIL: z.email(),
    MASTER_PASSWORD: z.string().min(10).max(128),
    MASTER_NAME: z.string().min(2).default("Administrador master"),
  })
  .parse(process.env);
const { db, pool } = connect(data.DATABASE_URL);
try {
  const store = new DrizzleStore(db);
  const masters = await store.find("users", { role: "master" });
  if (masters.length)
    console.log(
      "O master já foi cadastrado. Use o painel para gerenciar usuários.",
    );
  else {
    await store.insert("users", {
      id: uuid(),
      name: data.MASTER_NAME,
      email: data.MASTER_EMAIL.toLowerCase(),
      passwordHash: await new ArgonPasswords().hash(data.MASTER_PASSWORD),
      role: "master",
      municipalityId: null,
      adminId: null,
      active: true,
    });
    console.log("Master cadastrado. Entre com o e-mail configurado.");
  }
} finally {
  await pool.end();
}
