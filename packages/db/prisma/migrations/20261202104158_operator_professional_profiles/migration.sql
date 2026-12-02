-- CreateEnum
CREATE TYPE "OperatorAvailability" AS ENUM ('AVAILABLE', 'BUSY', 'UNAVAILABLE');

-- AlterTable
ALTER TABLE "operator_profile" ADD COLUMN     "adminNotes" TEXT,
ADD COLUMN     "availabilityStatus" "OperatorAvailability" NOT NULL DEFAULT 'AVAILABLE',
ADD COLUMN     "completedJobs" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "headline" TEXT,
ADD COLUMN     "isPublic" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "lastActiveAt" TIMESTAMP(3),
ADD COLUMN     "onTimeArrivals" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "photoAssetId" TEXT,
ADD COLUMN     "ratingCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "ratingSum" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "responseMinutes" INTEGER,
ADD COLUMN     "summary" TEXT,
ADD COLUMN     "verifiedAt" TIMESTAMP(3),
ADD COLUMN     "yearsExperience" INTEGER;

-- CreateTable
CREATE TABLE "operator_experience" (
    "id" TEXT NOT NULL,
    "operatorProfileId" TEXT NOT NULL,
    "projectType" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "machineClasses" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "description" TEXT,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operator_experience_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operator_review" (
    "id" TEXT NOT NULL,
    "operatorProfileId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "customerUserId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operator_review_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "operator_experience_operatorProfileId_idx" ON "operator_experience"("operatorProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "operator_review_bookingId_key" ON "operator_review"("bookingId");

-- CreateIndex
CREATE INDEX "operator_review_operatorProfileId_createdAt_idx" ON "operator_review"("operatorProfileId", "createdAt");

-- AddForeignKey
ALTER TABLE "operator_profile" ADD CONSTRAINT "operator_profile_photoAssetId_fkey" FOREIGN KEY ("photoAssetId") REFERENCES "asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operator_experience" ADD CONSTRAINT "operator_experience_operatorProfileId_fkey" FOREIGN KEY ("operatorProfileId") REFERENCES "operator_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operator_review" ADD CONSTRAINT "operator_review_operatorProfileId_fkey" FOREIGN KEY ("operatorProfileId") REFERENCES "operator_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operator_review" ADD CONSTRAINT "operator_review_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
