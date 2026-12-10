-- CreateEnum
CREATE TYPE "PdiEventType" AS ENUM ('INITIAL_SUPPLIER_VERIFICATION', 'PRE_DISPATCH', 'ON_SITE_HANDOVER', 'RETURN_INSPECTION');

-- CreateEnum
CREATE TYPE "PricingRuleStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'RETIRED');

-- CreateEnum
CREATE TYPE "PricingBasis" AS ENUM ('HOURLY', 'DAILY', 'PER_SHIFT', 'WEEKLY', 'PROJECT', 'STANDBY', 'OUTPUT_LINKED');

-- CreateEnum
CREATE TYPE "PricingFeeComponent" AS ENUM ('CUSTOMER_CONVENIENCE_FEE', 'SUPPLIER_COMMISSION', 'OPERATOR_SERVICE_CHARGE', 'PDI_CHARGE', 'MOBILISATION_CHARGE', 'MINING_PREMIUM', 'PLATFORM_MIN_FEE', 'PLATFORM_MAX_FEE');

-- CreateEnum
CREATE TYPE "FeeValueType" AS ENUM ('PERCENTAGE', 'FIXED');

-- CreateEnum
CREATE TYPE "CostCategory" AS ENUM ('SUPPLIER_PAYOUT', 'OPERATOR_PAYOUT', 'LOWBED_PAYOUT', 'PDI_COST', 'PAYMENT_PROVIDER_FEE', 'INSURANCE', 'BREAKDOWN_RESERVE', 'REFUND_EXPOSURE', 'FUEL', 'ACCOMMODATION_TRANSPORT', 'MOBILISATION', 'CUSTOMER_SERVICE_INCIDENT', 'OTHER_DIRECT_COST');

-- CreateEnum
CREATE TYPE "CostRecordState" AS ENUM ('ESTIMATED', 'APPROVED', 'INVOICED', 'PAID', 'RECONCILED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "ProfitabilityStatus" AS ENUM ('CALCULATED', 'INCOMPLETE_INPUTS', 'BELOW_THRESHOLD', 'APPROVED_EXCEPTION', 'RECALCULATED');

-- CreateEnum
CREATE TYPE "TaxType" AS ENUM ('VAT', 'WITHHOLDING', 'OTHER');

-- CreateEnum
CREATE TYPE "SettlementTrigger" AS ENUM ('BOOKING_COMPLETED', 'PDI_PASSED', 'DISPATCH_READY', 'MANUAL');

-- CreateEnum
CREATE TYPE "DamageAssessmentStatus" AS ENUM ('REPORTED', 'UNDER_REVIEW', 'ASSESSED', 'DISPUTED', 'CLAIMED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "ResourceRequirementType" AS ENUM ('MACHINE', 'OPERATOR', 'LOWBED', 'PDI_TECHNICIAN', 'SAFETY_OFFICER', 'FUEL');

-- CreateEnum
CREATE TYPE "ResourceRequirementState" AS ENUM ('REQUIRED', 'OPTIONAL', 'CUSTOMER_PROVIDED', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "MiningComplianceType" AS ENUM ('ORGANISATION_VERIFICATION', 'MINERAL_TITLE', 'LICENCE', 'MINE_SITE_ASSESSMENT', 'SAFETY_PLAN', 'INSURANCE_POLICY', 'EQUIPMENT_SUITABILITY');

-- CreateEnum
CREATE TYPE "MiningComplianceStatus" AS ENUM ('PENDING', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "FundsCustodyStatus" AS ENUM ('PAYMENT_PENDING', 'GATEWAY_HELD', 'SAFEGUARDED_BY_PARTNER', 'ELIGIBLE_FOR_SETTLEMENT', 'DISPUTE_HOLD', 'SETTLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "MachineListingStatus" ADD VALUE 'PENDING_INSPECTION';
ALTER TYPE "MachineListingStatus" ADD VALUE 'RESERVED';
ALTER TYPE "MachineListingStatus" ADD VALUE 'DISPATCHED';
ALTER TYPE "MachineListingStatus" ADD VALUE 'DEPLOYED';
ALTER TYPE "MachineListingStatus" ADD VALUE 'MAINTENANCE_REQUIRED';
ALTER TYPE "MachineListingStatus" ADD VALUE 'UNDER_REPAIR';
ALTER TYPE "MachineListingStatus" ADD VALUE 'DAMAGED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PayoutStatus" ADD VALUE 'RETRY_PENDING';
ALTER TYPE "PayoutStatus" ADD VALUE 'FAILED_SETTLEMENT';

-- AlterTable
ALTER TABLE "breakdown_incident" ADD COLUMN     "costEstimateMinor" BIGINT,
ADD COLUMN     "insuranceClaimRef" TEXT,
ADD COLUMN     "machineId" TEXT,
ADD COLUMN     "mineSiteId" TEXT,
ADD COLUMN     "notificationJson" JSONB,
ADD COLUMN     "resolutionDeadline" TIMESTAMP(3),
ADD COLUMN     "responsibleParty" TEXT,
ADD COLUMN     "severity" TEXT DEFAULT 'MEDIUM';

-- AlterTable
ALTER TABLE "machine" ADD COLUMN     "authorityToRentRef" TEXT,
ADD COLUMN     "hourMeterReading" DECIMAL(14,2),
ADD COLUMN     "insuranceExpiresAt" TIMESTAMP(3),
ADD COLUMN     "ownershipVerifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "mining_production_record" ADD COLUMN     "verifiedAt" TIMESTAMP(3),
ADD COLUMN     "verifiedById" TEXT;

-- AlterTable
ALTER TABLE "payment_intent" ADD COLUMN     "custodyStatus" "FundsCustodyStatus" NOT NULL DEFAULT 'PAYMENT_PENDING';

-- AlterTable
ALTER TABLE "payout" ADD COLUMN     "failureReason" TEXT,
ADD COLUMN     "holdReason" TEXT,
ADD COLUMN     "retryCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "pdi_order" ADD COLUMN     "acknowledgedAt" TIMESTAMP(3),
ADD COLUMN     "acknowledgedById" TEXT,
ADD COLUMN     "eventType" "PdiEventType" NOT NULL DEFAULT 'INITIAL_SUPPLIER_VERIFICATION',
ADD COLUMN     "evidenceHash" TEXT,
ADD COLUMN     "gpsLatitude" DECIMAL(9,6),
ADD COLUMN     "gpsLongitude" DECIMAL(9,6),
ADD COLUMN     "machineId" TEXT;

-- CreateTable
CREATE TABLE "pricing_rule" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "PricingRuleStatus" NOT NULL DEFAULT 'DRAFT',
    "vertical" "OperatingVertical",
    "equipmentCategoryId" TEXT,
    "customerType" TEXT,
    "supplierType" TEXT,
    "pricingBasis" "PricingBasis",
    "currencyCode" TEXT NOT NULL DEFAULT 'NGN',
    "customerConvenienceFeePct" INTEGER,
    "supplierCommissionPct" INTEGER,
    "operatorServiceChargePct" INTEGER,
    "pdiChargeMinor" BIGINT,
    "mobilisationChargePct" INTEGER,
    "miningPremiumPct" INTEGER,
    "minPlatformFeeMinor" BIGINT,
    "maxPlatformFeeMinor" BIGINT,
    "taxTreatment" TEXT,
    "roundingMode" TEXT NOT NULL DEFAULT 'HALF_UP',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "reason" TEXT,
    "metadataJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pricing_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pricing_snapshot" (
    "id" TEXT NOT NULL,
    "quoteSessionId" TEXT,
    "bookingId" TEXT,
    "vertical" "OperatingVertical" NOT NULL DEFAULT 'CONSTRUCTION',
    "pricingBasis" "PricingBasis",
    "currencyCode" TEXT NOT NULL,
    "calculationVersion" TEXT NOT NULL DEFAULT 'v1',
    "ruleIdsJson" JSONB NOT NULL DEFAULT '[]',
    "taxAssumptionsJson" JSONB,
    "supplierPayoutAssumptionsJson" JSONB,
    "subtotalMinor" BIGINT NOT NULL,
    "customerFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "customerTotalMinor" BIGINT NOT NULL,
    "platformFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "supplierPayoutMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL,
    "effectiveAt" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'SYSTEM',
    "actorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pricing_snapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pricing_snapshot_fee" (
    "id" TEXT NOT NULL,
    "pricingSnapshotId" TEXT NOT NULL,
    "component" "PricingFeeComponent" NOT NULL,
    "feeBase" TEXT NOT NULL,
    "baseAmountMinor" BIGINT NOT NULL DEFAULT 0,
    "valueType" "FeeValueType" NOT NULL,
    "percentage" INTEGER,
    "fixedAmountMinor" BIGINT,
    "amountMinor" BIGINT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "ruleId" TEXT,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "pricing_snapshot_fee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cost_allocation" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "quoteSessionId" TEXT,
    "vertical" "OperatingVertical" NOT NULL DEFAULT 'CONSTRUCTION',
    "costCategory" "CostCategory" NOT NULL,
    "state" "CostRecordState" NOT NULL DEFAULT 'ESTIMATED',
    "amountMinor" BIGINT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "taxTreatment" TEXT,
    "supplierProfileId" TEXT,
    "machineId" TEXT,
    "operatorProfileId" TEXT,
    "lowbedVehicleId" TEXT,
    "technicianProfileId" TEXT,
    "projectId" TEXT,
    "miningProjectId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'SYSTEM',
    "providerReference" TEXT,
    "accountingPeriod" TEXT,
    "notes" TEXT,
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cost_allocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_profitability" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "vertical" "OperatingVertical" NOT NULL DEFAULT 'CONSTRUCTION',
    "currencyCode" TEXT NOT NULL,
    "status" "ProfitabilityStatus" NOT NULL DEFAULT 'CALCULATED',
    "pricingSnapshotId" TEXT,
    "customerFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "supplierCommissionMinor" BIGINT NOT NULL DEFAULT 0,
    "operatorServiceFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "pdiRevenueMinor" BIGINT NOT NULL DEFAULT 0,
    "mobilisationRevenueMinor" BIGINT NOT NULL DEFAULT 0,
    "miningPremiumMinor" BIGINT NOT NULL DEFAULT 0,
    "otherPlatformRevenueMinor" BIGINT NOT NULL DEFAULT 0,
    "platformRevenueMinor" BIGINT NOT NULL DEFAULT 0,
    "supplierPayoutMinor" BIGINT NOT NULL DEFAULT 0,
    "operatorPayoutMinor" BIGINT NOT NULL DEFAULT 0,
    "lowbedPayoutMinor" BIGINT NOT NULL DEFAULT 0,
    "pdiTechnicianCostMinor" BIGINT NOT NULL DEFAULT 0,
    "paymentGatewayCostMinor" BIGINT NOT NULL DEFAULT 0,
    "notificationCostMinor" BIGINT NOT NULL DEFAULT 0,
    "insuranceCostMinor" BIGINT NOT NULL DEFAULT 0,
    "breakdownReserveMinor" BIGINT NOT NULL DEFAULT 0,
    "refundExposureMinor" BIGINT NOT NULL DEFAULT 0,
    "otherDirectCostMinor" BIGINT NOT NULL DEFAULT 0,
    "directCostMinor" BIGINT NOT NULL DEFAULT 0,
    "grossBookingValueMinor" BIGINT NOT NULL DEFAULT 0,
    "contributionMinor" BIGINT NOT NULL DEFAULT 0,
    "contributionMarginBp" INTEGER NOT NULL DEFAULT 0,
    "thresholdBp" INTEGER,
    "missingInputsJson" JSONB,
    "reviewerUserId" TEXT,
    "reviewReason" TEXT,
    "approvedExceptionById" TEXT,
    "approvedExceptionAt" TIMESTAMP(3),
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recalculatedAt" TIMESTAMP(3),
    "calculationVersion" TEXT NOT NULL DEFAULT 'v1',

    CONSTRAINT "booking_profitability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_configuration" (
    "id" TEXT NOT NULL,
    "taxType" "TaxType" NOT NULL,
    "name" TEXT NOT NULL,
    "rateBp" INTEGER NOT NULL,
    "inclusive" BOOLEAN NOT NULL DEFAULT false,
    "jurisdiction" TEXT NOT NULL DEFAULT 'NG',
    "vertical" "OperatingVertical",
    "currencyCode" TEXT NOT NULL DEFAULT 'NGN',
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "status" "PricingRuleStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT,
    "approvedById" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tax_configuration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settlement_schedule_rule" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "vertical" "OperatingVertical",
    "trigger" "SettlementTrigger" NOT NULL DEFAULT 'BOOKING_COMPLETED',
    "delayDays" INTEGER NOT NULL DEFAULT 1,
    "holdbackPct" INTEGER NOT NULL DEFAULT 0,
    "currencyCode" TEXT NOT NULL DEFAULT 'NGN',
    "requiresPdiPassed" BOOLEAN NOT NULL DEFAULT true,
    "blockedByDispute" BOOLEAN NOT NULL DEFAULT true,
    "status" "PricingRuleStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "settlement_schedule_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "machine_lifecycle_event" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "fromStatus" "MachineListingStatus",
    "toStatus" "MachineListingStatus" NOT NULL,
    "eventType" TEXT NOT NULL,
    "reason" TEXT,
    "hourMeterReading" DECIMAL(14,2),
    "metadataJson" JSONB,
    "actorUserId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "machine_lifecycle_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "damage_assessment" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT,
    "machineId" TEXT NOT NULL,
    "incidentId" TEXT,
    "pdiOrderId" TEXT,
    "classification" TEXT NOT NULL DEFAULT 'NEW_DAMAGE',
    "responsibleParty" TEXT,
    "description" TEXT NOT NULL,
    "repairEstimateMinor" BIGINT,
    "insuranceClaimRef" TEXT,
    "status" "DamageAssessmentStatus" NOT NULL DEFAULT 'REPORTED',
    "disputeCaseId" TEXT,
    "finalCostMinor" BIGINT,
    "finalCostAllocation" TEXT,
    "evidenceJson" JSONB,
    "assessedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "damage_assessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_resource_requirement" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "resourceType" "ResourceRequirementType" NOT NULL,
    "state" "ResourceRequirementState" NOT NULL DEFAULT 'REQUIRED',
    "resourceId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_resource_requirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mining_compliance_record" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT,
    "miningProjectId" TEXT,
    "mineSiteId" TEXT,
    "type" "MiningComplianceType" NOT NULL,
    "title" TEXT NOT NULL,
    "status" "MiningComplianceStatus" NOT NULL DEFAULT 'PENDING',
    "documentAssetId" TEXT,
    "referenceNumber" TEXT,
    "issuingAuthority" TEXT,
    "expiresAt" TIMESTAMP(3),
    "submittedById" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "decisionReason" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mining_compliance_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "funds_custody_policy" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "custodyStatus" "FundsCustodyStatus" NOT NULL DEFAULT 'PAYMENT_PENDING',
    "provider" TEXT,
    "partnerName" TEXT,
    "settlementTerms" TEXT,
    "configuredById" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "funds_custody_policy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pricing_rule_status_vertical_effectiveFrom_idx" ON "pricing_rule"("status", "vertical", "effectiveFrom");

-- CreateIndex
CREATE INDEX "pricing_rule_equipmentCategoryId_idx" ON "pricing_rule"("equipmentCategoryId");

-- CreateIndex
CREATE INDEX "pricing_rule_effectiveFrom_effectiveTo_idx" ON "pricing_rule"("effectiveFrom", "effectiveTo");

-- CreateIndex
CREATE INDEX "pricing_rule_priority_idx" ON "pricing_rule"("priority");

-- CreateIndex
CREATE INDEX "pricing_snapshot_bookingId_idx" ON "pricing_snapshot"("bookingId");

-- CreateIndex
CREATE INDEX "pricing_snapshot_quoteSessionId_idx" ON "pricing_snapshot"("quoteSessionId");

-- CreateIndex
CREATE INDEX "pricing_snapshot_createdAt_idx" ON "pricing_snapshot"("createdAt");

-- CreateIndex
CREATE INDEX "pricing_snapshot_fee_pricingSnapshotId_idx" ON "pricing_snapshot_fee"("pricingSnapshotId");

-- CreateIndex
CREATE INDEX "cost_allocation_bookingId_idx" ON "cost_allocation"("bookingId");

-- CreateIndex
CREATE INDEX "cost_allocation_costCategory_state_idx" ON "cost_allocation"("costCategory", "state");

-- CreateIndex
CREATE INDEX "cost_allocation_accountingPeriod_idx" ON "cost_allocation"("accountingPeriod");

-- CreateIndex
CREATE INDEX "cost_allocation_vertical_createdAt_idx" ON "cost_allocation"("vertical", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "booking_profitability_bookingId_key" ON "booking_profitability"("bookingId");

-- CreateIndex
CREATE INDEX "booking_profitability_status_idx" ON "booking_profitability"("status");

-- CreateIndex
CREATE INDEX "booking_profitability_vertical_status_idx" ON "booking_profitability"("vertical", "status");

-- CreateIndex
CREATE INDEX "tax_configuration_taxType_status_effectiveFrom_idx" ON "tax_configuration"("taxType", "status", "effectiveFrom");

-- CreateIndex
CREATE INDEX "settlement_schedule_rule_status_vertical_idx" ON "settlement_schedule_rule"("status", "vertical");

-- CreateIndex
CREATE INDEX "machine_lifecycle_event_machineId_occurredAt_idx" ON "machine_lifecycle_event"("machineId", "occurredAt");

-- CreateIndex
CREATE INDEX "machine_lifecycle_event_toStatus_idx" ON "machine_lifecycle_event"("toStatus");

-- CreateIndex
CREATE INDEX "damage_assessment_machineId_status_idx" ON "damage_assessment"("machineId", "status");

-- CreateIndex
CREATE INDEX "damage_assessment_bookingId_idx" ON "damage_assessment"("bookingId");

-- CreateIndex
CREATE INDEX "booking_resource_requirement_bookingId_idx" ON "booking_resource_requirement"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "booking_resource_requirement_bookingId_resourceType_key" ON "booking_resource_requirement"("bookingId", "resourceType");

-- CreateIndex
CREATE INDEX "mining_compliance_record_type_status_idx" ON "mining_compliance_record"("type", "status");

-- CreateIndex
CREATE INDEX "mining_compliance_record_status_expiresAt_idx" ON "mining_compliance_record"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "mining_compliance_record_organisationId_idx" ON "mining_compliance_record"("organisationId");

-- CreateIndex
CREATE INDEX "breakdown_incident_severity_status_idx" ON "breakdown_incident"("severity", "status");

-- CreateIndex
CREATE INDEX "pdi_order_eventType_idx" ON "pdi_order"("eventType");

-- AddForeignKey
ALTER TABLE "pricing_snapshot_fee" ADD CONSTRAINT "pricing_snapshot_fee_pricingSnapshotId_fkey" FOREIGN KEY ("pricingSnapshotId") REFERENCES "pricing_snapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
