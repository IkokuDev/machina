-- Workstream J — low-bandwidth / offline daily check-in.
-- Additive only: every new column has a default or is nullable, so existing
-- check-ins (captured online before this migration) keep their current meaning:
--   clientSubmittedAt = NULL  -> "captured online, no device timestamp"
--   lateSync          = false -> "not flagged for review"
--   sourceChannel     = 'API' -> "entered through the API, not a sync batch"

-- AlterTable
ALTER TABLE "daily_check_in"
  ADD COLUMN "clientSubmittedAt" TIMESTAMP(3),
  ADD COLUMN "lateSync" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "sourceChannel" TEXT NOT NULL DEFAULT 'API';

-- CreateIndex
CREATE INDEX "daily_check_in_clientGeneratedId_idx" ON "daily_check_in"("clientGeneratedId");
CREATE INDEX "daily_check_in_lateSync_idx" ON "daily_check_in"("lateSync");
