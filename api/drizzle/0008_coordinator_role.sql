ALTER TYPE "user_role" ADD VALUE 'coordinator';
--> statement-breakpoint
ALTER TABLE "invitations" DROP CONSTRAINT "invitation_role";
--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitation_role" CHECK ("role"::text IN ('admin', 'attendant', 'receptionist', 'coordinator'));
--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "role_scope";
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "role_scope" CHECK (
  ("role" = 'master' AND "municipality_id" IS NULL AND "admin_id" IS NULL) OR
  ("role" = 'admin' AND "municipality_id" IS NOT NULL AND "admin_id" IS NULL) OR
  ("role"::text IN ('attendant', 'receptionist') AND "municipality_id" IS NOT NULL AND "admin_id" IS NOT NULL) OR
  ("role"::text = 'coordinator' AND "municipality_id" IS NOT NULL AND "admin_id" IS NOT NULL AND "unit_id" IS NOT NULL) OR
  ("role" = 'attendant' AND "active" = false AND "municipality_id" IS NULL AND "admin_id" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "specialty" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "room" text;
--> statement-breakpoint
ALTER TABLE "appointments" ALTER COLUMN "service_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "specialist_id" uuid;
--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_specialist_id_users_id_fk" FOREIGN KEY ("specialist_id") REFERENCES "users"("id");
--> statement-breakpoint
UPDATE "appointments" AS a SET "specialist_id" = a."assigned_to"
FROM "users" AS u
WHERE a."specialist_id" IS NULL AND a."assigned_to" = u."id" AND u."role"::text = 'attendant';
--> statement-breakpoint
UPDATE "appointments" AS a SET "specialist_id" = assigned."user_id"
FROM (
  SELECT ass."service_id", ass."unit_id", MIN(ass."user_id"::text)::uuid AS "user_id"
  FROM "assignments" AS ass
  JOIN "users" AS u ON u."id" = ass."user_id" AND u."role"::text = 'attendant' AND u."active" = true
  JOIN "services" AS s ON s."id" = ass."service_id" AND s."unit_id" = ass."unit_id" AND s."active" = true
  GROUP BY ass."service_id", ass."unit_id"
  HAVING COUNT(DISTINCT ass."user_id") = 1
) AS assigned
WHERE a."specialist_id" IS NULL AND a."service_id" = assigned."service_id" AND a."unit_id" = assigned."unit_id";
--> statement-breakpoint
CREATE INDEX "appointments_specialist_queue_index" ON "appointments" USING btree ("specialist_id", "status");
--> statement-breakpoint
ALTER TABLE "queue_calls" ALTER COLUMN "service_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "queue_calls" ADD COLUMN "specialist_id" uuid;
--> statement-breakpoint
ALTER TABLE "queue_calls" ADD CONSTRAINT "queue_calls_specialist_id_users_id_fk" FOREIGN KEY ("specialist_id") REFERENCES "users"("id");
--> statement-breakpoint
UPDATE "queue_calls" AS q SET "specialist_id" = q."called_by"
FROM "users" AS u
WHERE q."specialist_id" IS NULL AND q."called_by" = u."id" AND u."role"::text = 'attendant';
