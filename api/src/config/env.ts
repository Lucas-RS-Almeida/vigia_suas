import "dotenv/config";
import { z } from "zod";

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3333),
    HOST: z.string().default("0.0.0.0"),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32),
    WEB_ORIGIN: z.url().default("http://localhost:5173"),
    COOKIE_SECURE: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    COOKIE_SAME_SITE: z.enum(["lax", "strict", "none"]).default("lax"),
    TRUST_PROXY: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
  })
  .refine(
    (v) =>
      v.NODE_ENV !== "production" ||
      (v.COOKIE_SECURE && v.WEB_ORIGIN.startsWith("https://")),
    "Em produção use HTTPS e COOKIE_SECURE=true.",
  )
  .refine((value) => value.COOKIE_SAME_SITE !== "none" || value.COOKIE_SECURE, "Cookies entre domínios exigem COOKIE_SECURE=true.");
export type Env = z.infer<typeof envSchema>;
export const readEnv = () => envSchema.parse(process.env);
