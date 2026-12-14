ALTER TABLE "invitations" DROP CONSTRAINT "invitation_role";
--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitation_role"
  CHECK ("role"::text IN ('master', 'admin', 'attendant', 'receptionist', 'coordinator'));
