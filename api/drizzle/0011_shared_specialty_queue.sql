ALTER TABLE "appointments"
  ADD COLUMN "specialty_id" uuid REFERENCES "specialties"("id");

CREATE INDEX "appointments_specialty_queue_index"
  ON "appointments" ("specialty_id", "status");

ALTER TABLE "queue_calls"
  ADD COLUMN "specialty_id" uuid REFERENCES "specialties"("id");
