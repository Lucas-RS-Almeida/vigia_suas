ALTER TABLE "referrals"
  ALTER COLUMN "destination_service_id" DROP NOT NULL,
  ADD COLUMN "destination_specialty_id" uuid REFERENCES "specialties"("id");

ALTER TABLE "referrals"
  ADD CONSTRAINT "referral_destination_required"
  CHECK ("destination_service_id" IS NOT NULL OR "destination_specialty_id" IS NOT NULL);
