-- CreateEnum
CREATE TYPE "AssetScanStatus" AS ENUM ('PENDING', 'CLEAN', 'INFECTED', 'FAILED', 'SKIPPED');

-- AlterTable
ALTER TABLE "asset" ADD COLUMN     "provider" TEXT NOT NULL DEFAULT 'local',
ADD COLUMN     "scanStatus" "AssetScanStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "scanDetail" TEXT,
ADD COLUMN     "retentionUntil" TIMESTAMP(3),
ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "asset_scanStatus_idx" ON "asset"("scanStatus");

-- CreateIndex
CREATE INDEX "asset_deletedAt_idx" ON "asset"("deletedAt");

-- Grandfather rows that predate scanning: they were trusted demo/seed assets,
-- so mark them SKIPPED (never scanned) rather than PENDING (which would block
-- them from being served to non-staff callers).
UPDATE "asset" SET "scanStatus" = 'SKIPPED', "scanDetail" = 'grandfathered pre-scan asset' WHERE "scanStatus" = 'PENDING';
