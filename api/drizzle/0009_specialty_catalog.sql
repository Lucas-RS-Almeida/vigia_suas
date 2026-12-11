CREATE TABLE "specialties" (
  "id" uuid PRIMARY KEY NOT NULL,
  "municipality_id" uuid NOT NULL,
  "unit_id" uuid NOT NULL,
  "name" text NOT NULL,
  "room" text,
  "active" boolean DEFAULT true NOT NULL,
  CONSTRAINT "specialties_unit_municipality_fk" FOREIGN KEY ("unit_id", "municipality_id") REFERENCES "units"("id", "municipality_id"),
  CONSTRAINT "specialties_scope" UNIQUE ("id", "unit_id", "municipality_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "specialty_unit_name_unique" ON "specialties" USING btree ("unit_id", "name");
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "specialty_id" uuid;
--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "specialty_id" uuid;
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_specialty_id_unit_id_municipality_id_fk" FOREIGN KEY ("specialty_id", "unit_id", "municipality_id") REFERENCES "specialties"("id", "unit_id", "municipality_id");
--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_specialty_id_unit_id_municipality_id_fk" FOREIGN KEY ("specialty_id", "unit_id", "municipality_id") REFERENCES "specialties"("id", "unit_id", "municipality_id");
--> statement-breakpoint
INSERT INTO "specialties" ("id", "municipality_id", "unit_id", "name", "room", "active")
SELECT gen_random_uuid(), candidates."municipality_id", candidates."unit_id", candidates."specialty", candidates."room", candidates."active"
FROM (
  SELECT DISTINCT ON (u."unit_id", lower(btrim(u."specialty"))) u."municipality_id", u."unit_id", btrim(u."specialty") AS "specialty", u."room", u."active"
  FROM "users" AS u
  WHERE u."role"::text = 'attendant' AND u."unit_id" IS NOT NULL AND NULLIF(btrim(u."specialty"), '') IS NOT NULL
  ORDER BY u."unit_id", lower(btrim(u."specialty")), u."active" DESC, u."id"
) AS candidates;
--> statement-breakpoint
UPDATE "users" AS u SET "specialty_id" = s."id"
FROM "specialties" AS s
WHERE u."role"::text = 'attendant' AND u."unit_id" = s."unit_id" AND lower(btrim(u."specialty")) = lower(s."name");
--> statement-breakpoint
UPDATE "services" AS svc SET "specialty_id" = linkage."specialty_id"
FROM (
  SELECT a."service_id", MIN(u."specialty_id"::text)::uuid AS "specialty_id"
  FROM "assignments" AS a
  JOIN "users" AS u ON u."id" = a."user_id" AND u."specialty_id" IS NOT NULL
  JOIN "services" AS svc ON svc."id" = a."service_id"
  JOIN "specialties" AS sp ON sp."id" = u."specialty_id" AND sp."unit_id" = svc."unit_id" AND sp."municipality_id" = svc."municipality_id"
  GROUP BY a."service_id"
  HAVING COUNT(DISTINCT u."specialty_id") = 1
) AS linkage
WHERE svc."id" = linkage."service_id";
