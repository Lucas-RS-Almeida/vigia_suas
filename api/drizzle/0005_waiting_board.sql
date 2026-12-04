ALTER TYPE "public"."appointment_status" ADD VALUE 'called' BEFORE 'in_progress';
--> statement-breakpoint
ALTER TYPE "public"."appointment_status" ADD VALUE 'no_show' BEFORE 'in_progress';
--> statement-breakpoint
CREATE TABLE "queue_calls" (
	"id" uuid PRIMARY KEY NOT NULL,
	"appointment_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"ticket" integer NOT NULL,
	"destination" text NOT NULL,
	"called_by" uuid NOT NULL,
	"called_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"result" text NOT NULL,
	CONSTRAINT "queue_call_result" CHECK ("queue_calls"."result" IN ('called', 'arrived', 'missed', 'recalled'))
);

--> statement-breakpoint
ALTER TABLE "units" ADD COLUMN "waiting_key" text;
--> statement-breakpoint
ALTER TABLE "queue_calls" ADD CONSTRAINT "queue_calls_appointment_id_appointments_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "public"."appointments"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "queue_calls" ADD CONSTRAINT "queue_calls_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "queue_calls" ADD CONSTRAINT "queue_calls_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "queue_calls" ADD CONSTRAINT "queue_calls_called_by_users_id_fk" FOREIGN KEY ("called_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "queue_calls_unit_time" ON "queue_calls" USING btree ("unit_id","called_at");
--> statement-breakpoint
ALTER TABLE "units" ADD CONSTRAINT "units_waiting_key_unique" UNIQUE("waiting_key");
