ALTER TYPE "public"."user_role" ADD VALUE 'receptionist';
--> statement-breakpoint
ALTER TABLE "invitations" DROP CONSTRAINT "invitation_role";
--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "role_scope";
--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitation_role" CHECK ("invitations"."role"::text IN ('admin', 'attendant', 'receptionist'));
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "role_scope" CHECK (("users"."role" = 'master' AND "users"."municipality_id" IS NULL AND "users"."admin_id" IS NULL) OR ("users"."role" = 'admin' AND "users"."municipality_id" IS NOT NULL AND "users"."admin_id" IS NULL) OR ("users"."role"::text IN ('attendant', 'receptionist') AND "users"."municipality_id" IS NOT NULL AND "users"."admin_id" IS NOT NULL) OR ("users"."role" = 'attendant' AND "users"."active" = false AND "users"."municipality_id" IS NULL AND "users"."admin_id" IS NULL));
