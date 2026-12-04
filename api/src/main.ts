import { readEnv } from "./config/env.js";
import { connect } from "./infrastructure/database/connection.js";
import { DrizzleStore } from "./infrastructure/repositories/drizzle-store.js";
import { createApp } from "./presentation/http/app.js";

const env = readEnv();
const { pool, db } = connect(env.DATABASE_URL);
const { app } = await createApp(new DrizzleStore(db), env);
app.addHook("onClose", async () => pool.end());
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, () =>
    app.close().catch((error) => {
      console.error(error);
      process.exitCode = 1;
    }),
  );
try {
  await pool.query("SELECT 1");
  await app.listen({ host: env.HOST, port: env.PORT });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
