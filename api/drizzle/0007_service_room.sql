ALTER TABLE "services" ADD COLUMN "room" text;
--> statement-breakpoint
UPDATE "services" AS service
SET "room" = latest."room"
FROM (
  SELECT DISTINCT ON ("service_id") "service_id", "room"
  FROM "appointments"
  WHERE "room" IS NOT NULL AND btrim("room") <> ''
  ORDER BY "service_id", "created_at" DESC
) AS latest
WHERE service."id" = latest."service_id";
