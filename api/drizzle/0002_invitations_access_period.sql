CREATE TABLE "invitations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"email" text NOT NULL,
	"role" "user_role" NOT NULL,
	"admin_id" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "invitations_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "invitation_role" CHECK ("invitations"."role" IN ('admin', 'attendant'))
);

--> statement-breakpoint
ALTER TABLE "municipalities" ADD COLUMN "ibge_code" text;
--> statement-breakpoint
ALTER TABLE "municipalities" ADD COLUMN "access_starts_on" date;
--> statement-breakpoint
ALTER TABLE "municipalities" ADD COLUMN "access_ends_on" date;
--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_admin_id_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "municipalities" ADD CONSTRAINT "municipalities_ibge_code_unique" UNIQUE("ibge_code");
--> statement-breakpoint
ALTER TABLE "municipalities" ADD CONSTRAINT "municipality_access_period" CHECK ("municipalities"."access_starts_on" IS NULL OR "municipalities"."access_ends_on" IS NULL OR "municipalities"."access_starts_on" <= "municipalities"."access_ends_on");
