ALTER TABLE "users" DROP CONSTRAINT "role_scope";
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "role_scope" CHECK (
  ("role" = 'master' AND "municipality_id" IS NULL AND "admin_id" IS NULL)
  OR ("role" = 'admin' AND "municipality_id" IS NOT NULL AND "admin_id" IS NULL)
  OR ("role" = 'attendant' AND "municipality_id" IS NOT NULL AND "admin_id" IS NOT NULL)
  OR ("role" = 'attendant' AND "active" = false AND "municipality_id" IS NULL AND "admin_id" IS NULL)
);
