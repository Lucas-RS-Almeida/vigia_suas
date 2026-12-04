ALTER TABLE "invitations" ADD COLUMN "unit_id" uuid;
--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "unit_id" uuid;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "unit_id" uuid;
--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_unit_id_municipality_id_units_id_municipality_id_fk" FOREIGN KEY ("unit_id","municipality_id") REFERENCES "public"."units"("id","municipality_id") ON DELETE no action ON UPDATE no action;
