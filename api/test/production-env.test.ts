import { test } from "node:test";
import assert from "node:assert/strict";
import { envSchema } from "../src/config/env.js";

const base = {
  DATABASE_URL: "postgresql://test:test@localhost/test",
  JWT_SECRET: "test-only-secret-with-more-than-32-characters",
};

test("production supports secure cookies across Vercel and Render domains", () => {
  const config = envSchema.parse({ ...base, NODE_ENV: "production", WEB_ORIGIN: "https://frontend.vercel.app", COOKIE_SECURE: "true", COOKIE_SAME_SITE: "none", TRUST_PROXY: "true" });
  assert.equal(config.COOKIE_SAME_SITE, "none");
  assert.equal(config.COOKIE_SECURE, true);
  assert.equal(config.TRUST_PROXY, true);
});

test("cross-site cookies require HTTPS cookie protection, while local defaults stay lax", () => {
  assert.equal(envSchema.parse(base).COOKIE_SAME_SITE, "lax");
  assert.equal(envSchema.safeParse({ ...base, COOKIE_SAME_SITE: "none", COOKIE_SECURE: "false" }).success, false);
  assert.equal(envSchema.safeParse({ ...base, NODE_ENV: "production", WEB_ORIGIN: "http://localhost:5173", COOKIE_SECURE: "true" }).success, false);
});
