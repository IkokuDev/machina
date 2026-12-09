-- CreateEnum
CREATE TYPE "OperatingVertical" AS ENUM ('CONSTRUCTION', 'MINING');

-- CreateEnum
CREATE TYPE "MiningProjectStatus" AS ENUM ('PLANNED', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MiningPricingBasis" AS ENUM ('HOURLY', 'DAILY', 'PER_SHIFT', 'WEEKLY', 'PROJECT', 'STANDBY', 'OUTPUT_LINKED');

-- CreateEnum
CREATE TYPE "MineSiteOwnership" AS ENUM ('CUSTOMER_OWNED', 'SUPPLIER_OWNED', 'THIRD_PARTY');

-- CreateEnum
CREATE TYPE "MiningRequirementType" AS ENUM ('INDUCTION', 'SAFETY_CERTIFICATE', 'MEDICAL_FITNESS', 'EQUIPMENT_PERMIT', 'OPERATOR_EXPERIENCE', 'PPE', 'INSURANCE', 'DOCUMENTATION');

-- CreateEnum
CREATE TYPE "MiningRequirementScope" AS ENUM ('SITE', 'MACHINE', 'OPERATOR', 'TECHNICIAN');

-- CreateEnum
CREATE TYPE "MiningRequirementStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ProductionUnit" AS ENUM ('TONNES', 'CUBIC_METRES', 'METRES_DRILLED', 'LOADS', 'CYCLES');

-- CreateEnum
CREATE TYPE "DowntimeType" AS ENUM ('PLANNED', 'UNPLANNED');

-- CreateEnum
CREATE TYPE "DowntimeStatus" AS ENUM ('REPORTED', 'ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "MiningChangeOrderStatus" AS ENUM ('DRAFT', 'AWAITING_CUSTOMER', 'AWAITING_OPERATIONS', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MiningEventType" AS ENUM ('DISPATCH_CONFIRMED', 'ARRIVED_MOBILISATION_ORIGIN', 'ARRIVED_MINE_SITE', 'SITE_INDUCTION_COMPLETED', 'MACHINE_ACCEPTED_ON_SITE', 'SHIFT_START', 'SHIFT_END', 'CHECK_IN_FAILED', 'BREAKDOWN_REPORTED', 'BREAKDOWN_ACKNOWLEDGED', 'RECOVERY_DISPATCHED', 'REPLACEMENT_REQUESTED', 'WORK_RESUMED', 'EXTENSION_REQUESTED', 'DEMOBILISATION_STARTED', 'DEMOBILISATION_COMPLETED', 'BOOKING_COMPLETED');

-- CreateEnum
CREATE TYPE "MiningEventStatus" AS ENUM ('PENDING', 'DONE', 'FAILED');

-- AlterTable
ALTER TABLE "booking" ADD COLUMN     "mineSiteId" TEXT,
ADD COLUMN     "miningProjectId" TEXT,
ADD COLUMN     "vertical" "OperatingVertical" NOT NULL DEFAULT 'CONSTRUCTION';

-- AlterTable
ALTER TABLE "machine" ADD COLUMN     "availableForConstruction" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "availableForMining" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "miningNotes" TEXT;

-- AlterTable
ALTER TABLE "operator_profile" ADD COLUMN     "miningExperienceYears" INTEGER,
ADD COLUMN     "miningSiteTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "remoteSiteAvailable" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shiftPreferences" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "quote_session" ADD COLUMN     "mineSiteId" TEXT,
ADD COLUMN     "miningProjectId" TEXT,
ADD COLUMN     "miningRequestJson" JSONB,
ADD COLUMN     "pricingBasis" "MiningPricingBasis",
ADD COLUMN     "shiftTemplateId" TEXT,
ADD COLUMN     "vertical" "OperatingVertical" NOT NULL DEFAULT 'CONSTRUCTION';

-- CreateTable
CREATE TABLE "mining_project" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "customerOrgId" TEXT NOT NULL,
    "status" "MiningProjectStatus" NOT NULL DEFAULT 'PLANNED',
    "currencyCode" TEXT NOT NULL DEFAULT 'NGN',
    "startDate" TIMESTAMP(3),
    "expectedEndDate" TIMESTAMP(3),
    "cityId" TEXT,
    "procurementNotes" TEXT,
    "procApprovalRequired" BOOLEAN NOT NULL DEFAULT false,
    "primaryContactName" TEXT,
    "primaryContactPhone" TEXT,
    "operationalContactName" TEXT,
    "operationalContactPhone" TEXT,
    "billingContactName" TEXT,
    "billingContactPhone" TEXT,
    "notes" TEXT,
    "constraints" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mining_project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mine_site" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "organisationId" TEXT,
    "name" TEXT NOT NULL,
    "addressLine" TEXT NOT NULL,
    "cityId" TEXT,
    "region" TEXT,
    "countryCode" TEXT DEFAULT 'NG',
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "accessInstructions" TEXT,
    "restrictedAccess" BOOLEAN NOT NULL DEFAULT false,
    "operatingHours" TEXT,
    "shiftWindows" TEXT,
    "emergencyContactName" TEXT,
    "emergencyContactPhone" TEXT,
    "inductionRequired" BOOLEAN NOT NULL DEFAULT true,
    "ppeRequirements" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "medicalRequirements" TEXT,
    "permitRequirements" TEXT,
    "accommodationNotes" TEXT,
    "transportNotes" TEXT,
    "connectivityNotes" TEXT,
    "ownership" "MineSiteOwnership" NOT NULL DEFAULT 'CUSTOMER_OWNED',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mine_site_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mine_site_requirement" (
    "id" TEXT NOT NULL,
    "mineSiteId" TEXT NOT NULL,
    "requirementType" "MiningRequirementType" NOT NULL,
    "scope" "MiningRequirementScope" NOT NULL DEFAULT 'SITE',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "isMandatory" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMP(3),
    "status" "MiningRequirementStatus" NOT NULL DEFAULT 'PENDING',
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "resourceType" TEXT,
    "resourceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mine_site_requirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mining_shift_template" (
    "id" TEXT NOT NULL,
    "projectId" TEXT,
    "organisationId" TEXT,
    "name" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "breakMinutes" INTEGER NOT NULL DEFAULT 60,
    "isNight" BOOLEAN NOT NULL DEFAULT false,
    "overtimeAfterHours" INTEGER,
    "shiftPremiumPct" INTEGER NOT NULL DEFAULT 0,
    "maxScheduledHours" INTEGER NOT NULL DEFAULT 12,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mining_shift_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mining_booking_profile" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "pricingBasis" "MiningPricingBasis" NOT NULL DEFAULT 'PER_SHIFT',
    "shiftTemplateId" TEXT,
    "shiftsPerDay" INTEGER NOT NULL DEFAULT 1,
    "expectedHoursPerDay" DECIMAL(6,2),
    "productionUnit" "ProductionUnit",
    "outputRateMinorPerUnit" BIGINT,
    "mobilisationLegsNote" TEXT,
    "remoteSiteSurchargeMinor" BIGINT,
    "standbyRateMinor" BIGINT,
    "overtimeRateMinorPerHour" BIGINT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mining_booking_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mining_shift_log" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "operatorProfileId" TEXT,
    "shiftTemplateId" TEXT,
    "shiftDate" TIMESTAMP(3) NOT NULL,
    "shiftName" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "breakMinutes" INTEGER NOT NULL DEFAULT 0,
    "operatingHours" DECIMAL(8,2) NOT NULL,
    "idleHours" DECIMAL(8,2),
    "standbyHours" DECIMAL(8,2),
    "meterStart" DECIMAL(14,2),
    "meterEnd" DECIMAL(14,2),
    "fuelIssuedLitres" DECIMAL(12,2),
    "fuelConsumedLitres" DECIMAL(12,2),
    "workArea" TEXT,
    "weatherCondition" TEXT,
    "delayReason" TEXT,
    "safetyIncident" BOOLEAN NOT NULL DEFAULT false,
    "breakdownFlag" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mining_shift_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mining_production_record" (
    "id" TEXT NOT NULL,
    "shiftLogId" TEXT,
    "bookingId" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "productionDate" TIMESTAMP(3) NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit" "ProductionUnit" NOT NULL,
    "workArea" TEXT,
    "notes" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mining_production_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mining_downtime_record" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT,
    "machineId" TEXT NOT NULL,
    "type" "DowntimeType" NOT NULL DEFAULT 'UNPLANNED',
    "status" "DowntimeStatus" NOT NULL DEFAULT 'REPORTED',
    "faultDescription" TEXT NOT NULL,
    "severity" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "durationMinutes" INTEGER,
    "reportedById" TEXT NOT NULL,
    "acknowledgedById" TEXT,
    "technicianProfileId" TEXT,
    "replacementDecided" BOOLEAN NOT NULL DEFAULT false,
    "customerNotified" BOOLEAN NOT NULL DEFAULT false,
    "resolutionNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mining_downtime_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mining_change_order" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "projectId" TEXT,
    "requestedById" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "MiningChangeOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "changeJson" JSONB NOT NULL,
    "originalSnapshotJson" JSONB,
    "revisedQuoteJson" JSONB,
    "paymentImpactMinor" BIGINT,
    "customerApprovedById" TEXT,
    "customerApprovedAt" TIMESTAMP(3),
    "operationsApprovedById" TEXT,
    "operationsApprovedAt" TIMESTAMP(3),
    "decisionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mining_change_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mining_change_order_event" (
    "id" TEXT NOT NULL,
    "changeOrderId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mining_change_order_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mining_operational_event" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "projectId" TEXT,
    "mineSiteId" TEXT,
    "type" "MiningEventType" NOT NULL,
    "status" "MiningEventStatus" NOT NULL DEFAULT 'DONE',
    "actorUserId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT,
    "reference" TEXT,
    "metadataJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mining_operational_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operator_mining_experience" (
    "id" TEXT NOT NULL,
    "operatorProfileId" TEXT NOT NULL,
    "siteType" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "machineClasses" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "description" TEXT,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operator_mining_experience_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mining_project_reference_key" ON "mining_project"("reference");

-- CreateIndex
CREATE INDEX "mining_project_customerOrgId_status_idx" ON "mining_project"("customerOrgId", "status");

-- CreateIndex
CREATE INDEX "mining_project_status_createdAt_idx" ON "mining_project"("status", "createdAt");

-- CreateIndex
CREATE INDEX "mine_site_projectId_isActive_idx" ON "mine_site"("projectId", "isActive");

-- CreateIndex
CREATE INDEX "mine_site_organisationId_createdAt_idx" ON "mine_site"("organisationId", "createdAt");

-- CreateIndex
CREATE INDEX "mine_site_requirement_mineSiteId_status_idx" ON "mine_site_requirement"("mineSiteId", "status");

-- CreateIndex
CREATE INDEX "mine_site_requirement_status_expiresAt_idx" ON "mine_site_requirement"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "mining_shift_template_projectId_idx" ON "mining_shift_template"("projectId");

-- CreateIndex
CREATE INDEX "mining_shift_template_organisationId_idx" ON "mining_shift_template"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "mining_booking_profile_bookingId_key" ON "mining_booking_profile"("bookingId");

-- CreateIndex
CREATE INDEX "mining_shift_log_bookingId_shiftDate_idx" ON "mining_shift_log"("bookingId", "shiftDate");

-- CreateIndex
CREATE INDEX "mining_shift_log_machineId_shiftDate_idx" ON "mining_shift_log"("machineId", "shiftDate");

-- CreateIndex
CREATE INDEX "mining_production_record_bookingId_productionDate_idx" ON "mining_production_record"("bookingId", "productionDate");

-- CreateIndex
CREATE INDEX "mining_production_record_machineId_productionDate_idx" ON "mining_production_record"("machineId", "productionDate");

-- CreateIndex
CREATE INDEX "mining_downtime_record_machineId_status_idx" ON "mining_downtime_record"("machineId", "status");

-- CreateIndex
CREATE INDEX "mining_downtime_record_bookingId_status_idx" ON "mining_downtime_record"("bookingId", "status");

-- CreateIndex
CREATE INDEX "mining_downtime_record_status_createdAt_idx" ON "mining_downtime_record"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "mining_change_order_reference_key" ON "mining_change_order"("reference");

-- CreateIndex
CREATE INDEX "mining_change_order_bookingId_status_idx" ON "mining_change_order"("bookingId", "status");

-- CreateIndex
CREATE INDEX "mining_change_order_projectId_idx" ON "mining_change_order"("projectId");

-- CreateIndex
CREATE INDEX "mining_change_order_event_changeOrderId_createdAt_idx" ON "mining_change_order_event"("changeOrderId", "createdAt");

-- CreateIndex
CREATE INDEX "mining_operational_event_bookingId_type_idx" ON "mining_operational_event"("bookingId", "type");

-- CreateIndex
CREATE INDEX "mining_operational_event_projectId_createdAt_idx" ON "mining_operational_event"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "mining_operational_event_type_occurredAt_idx" ON "mining_operational_event"("type", "occurredAt");

-- CreateIndex
CREATE INDEX "operator_mining_experience_operatorProfileId_idx" ON "operator_mining_experience"("operatorProfileId");

-- CreateIndex
CREATE INDEX "booking_vertical_status_idx" ON "booking"("vertical", "status");

-- CreateIndex
CREATE INDEX "booking_miningProjectId_idx" ON "booking"("miningProjectId");

-- CreateIndex
CREATE INDEX "booking_mineSiteId_idx" ON "booking"("mineSiteId");

-- CreateIndex
CREATE INDEX "machine_availableForMining_status_idx" ON "machine"("availableForMining", "status");

-- CreateIndex
CREATE INDEX "quote_session_vertical_status_idx" ON "quote_session"("vertical", "status");

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_miningProjectId_fkey" FOREIGN KEY ("miningProjectId") REFERENCES "mining_project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_mineSiteId_fkey" FOREIGN KEY ("mineSiteId") REFERENCES "mine_site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_project" ADD CONSTRAINT "mining_project_customerOrgId_fkey" FOREIGN KEY ("customerOrgId") REFERENCES "organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mine_site" ADD CONSTRAINT "mine_site_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "mining_project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mine_site" ADD CONSTRAINT "mine_site_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mine_site_requirement" ADD CONSTRAINT "mine_site_requirement_mineSiteId_fkey" FOREIGN KEY ("mineSiteId") REFERENCES "mine_site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_shift_template" ADD CONSTRAINT "mining_shift_template_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "mining_project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_shift_template" ADD CONSTRAINT "mining_shift_template_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_booking_profile" ADD CONSTRAINT "mining_booking_profile_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_shift_log" ADD CONSTRAINT "mining_shift_log_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_shift_log" ADD CONSTRAINT "mining_shift_log_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_shift_log" ADD CONSTRAINT "mining_shift_log_operatorProfileId_fkey" FOREIGN KEY ("operatorProfileId") REFERENCES "operator_profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_shift_log" ADD CONSTRAINT "mining_shift_log_shiftTemplateId_fkey" FOREIGN KEY ("shiftTemplateId") REFERENCES "mining_shift_template"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_production_record" ADD CONSTRAINT "mining_production_record_shiftLogId_fkey" FOREIGN KEY ("shiftLogId") REFERENCES "mining_shift_log"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_production_record" ADD CONSTRAINT "mining_production_record_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_production_record" ADD CONSTRAINT "mining_production_record_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_downtime_record" ADD CONSTRAINT "mining_downtime_record_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_downtime_record" ADD CONSTRAINT "mining_downtime_record_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_change_order" ADD CONSTRAINT "mining_change_order_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_change_order" ADD CONSTRAINT "mining_change_order_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "mining_project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_change_order_event" ADD CONSTRAINT "mining_change_order_event_changeOrderId_fkey" FOREIGN KEY ("changeOrderId") REFERENCES "mining_change_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_operational_event" ADD CONSTRAINT "mining_operational_event_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_operational_event" ADD CONSTRAINT "mining_operational_event_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "mining_project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mining_operational_event" ADD CONSTRAINT "mining_operational_event_mineSiteId_fkey" FOREIGN KEY ("mineSiteId") REFERENCES "mine_site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operator_mining_experience" ADD CONSTRAINT "operator_mining_experience_operatorProfileId_fkey" FOREIGN KEY ("operatorProfileId") REFERENCES "operator_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
