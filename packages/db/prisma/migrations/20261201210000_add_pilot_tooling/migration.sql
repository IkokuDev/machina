-- Workstream K — controlled pilot tooling (brief Phase 8).
-- Additive only: three new tables plus one enum. No existing column or row is
-- altered. A missing "pilot_config" row means "controls off" (unlimited
-- concurrency, PDI not forced), so this migration changes no behaviour until an
-- operator arms the pilot.

-- CreateEnum
CREATE TYPE "DebriefParty" AS ENUM ('CUSTOMER', 'SUPPLIER');

-- CreateTable
CREATE TABLE "pilot_config" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "concurrentBookingCap" INTEGER,
    "requireVerifiedSupplier" BOOLEAN NOT NULL DEFAULT true,
    "pdiRequiredAboveMinor" BIGINT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pilot_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pilot_debrief" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "partyType" "DebriefParty" NOT NULL,
    "rating" INTEGER NOT NULL,
    "wouldRecommend" BOOLEAN,
    "notes" TEXT,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pilot_debrief_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pilot_intervention" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT,
    "kind" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "detail" TEXT,
    "actorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pilot_intervention_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pilot_debrief_bookingId_partyType_key" ON "pilot_debrief"("bookingId", "partyType");

-- CreateIndex
CREATE INDEX "pilot_debrief_bookingId_idx" ON "pilot_debrief"("bookingId");

-- CreateIndex
CREATE INDEX "pilot_intervention_bookingId_idx" ON "pilot_intervention"("bookingId");

-- CreateIndex
CREATE INDEX "pilot_intervention_kind_createdAt_idx" ON "pilot_intervention"("kind", "createdAt");

-- AddForeignKey
ALTER TABLE "pilot_debrief" ADD CONSTRAINT "pilot_debrief_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pilot_intervention" ADD CONSTRAINT "pilot_intervention_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;
