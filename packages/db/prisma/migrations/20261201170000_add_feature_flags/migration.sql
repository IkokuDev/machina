-- Workstream I: feature flags & staged rollouts. Additive only. A flag with no
-- row falls back to its code-declared default, so applying this migration
-- changes no existing behaviour until a flag is created and enabled.

-- CreateEnum
CREATE TYPE "FlagScopeType" AS ENUM ('USER', 'ORGANISATION', 'CITY', 'CORRIDOR');

-- CreateTable
CREATE TABLE "feature_flag" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "description" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "killSwitch" BOOLEAN NOT NULL DEFAULT false,
    "rolloutPct" INTEGER NOT NULL DEFAULT 100,
    "environments" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feature_flag_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "feature_flag_key_key" ON "feature_flag"("key");

-- CreateTable
CREATE TABLE "feature_flag_override" (
    "id" TEXT NOT NULL,
    "flagKey" TEXT NOT NULL,
    "scopeType" "FlagScopeType" NOT NULL,
    "scopeId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feature_flag_override_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "feature_flag_override_flagKey_scopeType_scopeId_key" ON "feature_flag_override"("flagKey", "scopeType", "scopeId");

-- CreateIndex
CREATE INDEX "feature_flag_override_scopeType_scopeId_idx" ON "feature_flag_override"("scopeType", "scopeId");

-- AddForeignKey
ALTER TABLE "feature_flag_override" ADD CONSTRAINT "feature_flag_override_flagKey_fkey" FOREIGN KEY ("flagKey") REFERENCES "feature_flag"("key") ON DELETE CASCADE ON UPDATE CASCADE;
