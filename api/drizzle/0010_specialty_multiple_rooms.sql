ALTER TABLE "specialties" ADD COLUMN "rooms" text[] DEFAULT '{}' NOT NULL;
--> statement-breakpoint
UPDATE "specialties" AS s
SET "rooms" = COALESCE(
  (SELECT array_agg(DISTINCT NULLIF(btrim(u."room"), '')) FILTER (WHERE NULLIF(btrim(u."room"), '') IS NOT NULL)
   FROM "users" AS u WHERE u."specialty_id" = s."id"),
  CASE WHEN NULLIF(btrim(s."room"), '') IS NOT NULL THEN ARRAY[btrim(s."room")]
       ELSE ARRAY['Sala de atendimento'] END
);
