ALTER TABLE "units" ADD COLUMN "priority_groups" text[] NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "priority_group" text;
