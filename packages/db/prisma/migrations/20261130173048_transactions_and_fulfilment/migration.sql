-- CreateEnum
CREATE TYPE "QuoteStatus" AS ENUM ('DRAFT', 'QUOTED', 'HOLD_CREATED', 'CONVERTED', 'EXPIRED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "FuelMode" AS ENUM ('DRY', 'WET');

-- CreateEnum
CREATE TYPE "OperatorSource" AS ENUM ('PLATFORM', 'OWNER_MANDATED', 'CUSTOMER_PROVIDED');

-- CreateEnum
CREATE TYPE "HoldStatus" AS ENUM ('ACTIVE', 'CONFIRMED', 'RELEASED', 'EXPIRED', 'CONVERTED');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('DRAFT', 'QUOTED', 'PENDING_CONFIRMATION', 'AWAITING_PAYMENT', 'PAID', 'PDI_PENDING', 'DISPATCH_READY', 'IN_TRANSIT', 'DELIVERED', 'ACTIVE', 'COMPLETION_PENDING', 'COMPLETED', 'EXPIRED', 'DECLINED', 'CANCELLED', 'PDI_FAILED', 'SWAP_REQUIRED', 'BREAKDOWN', 'DISPUTED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('INITIATED', 'REQUIRES_ACTION', 'AUTHORISED', 'CAPTURED', 'HELD', 'PARTIALLY_RELEASED', 'RELEASED', 'FAILED', 'CANCEL_PENDING', 'REFUND_PENDING', 'REFUNDED', 'RECONCILIATION_REQUIRED');

-- CreateEnum
CREATE TYPE "ParticipantType" AS ENUM ('SUPPLIER', 'OPERATOR', 'LOWBED', 'TECHNICIAN');

-- CreateEnum
CREATE TYPE "ParticipantStatus" AS ENUM ('PENDING', 'NOTIFIED', 'CONFIRMED', 'DECLINED', 'TIMEOUT', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MilestoneStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED', 'FAILED');

-- CreateEnum
CREATE TYPE "DispatchMilestone" AS ENUM ('BOOKING_CONFIRMED', 'PDI_SCHEDULED', 'PDI_PASSED', 'YARD_RELEASE', 'LOWBED_ASSIGNED', 'LOADING_STARTED', 'MACHINE_DEPARTED', 'MACHINE_ARRIVED', 'MACHINE_UNLOADED', 'OPERATOR_ARRIVED', 'HANDOVER_ACCEPTED', 'RENTAL_ACTIVE');

-- CreateEnum
CREATE TYPE "PdiStatus" AS ENUM ('NOT_REQUIRED', 'SCHEDULED', 'IN_PROGRESS', 'PASSED', 'FAILED', 'WAIVED');

-- CreateEnum
CREATE TYPE "DailyStatus" AS ENUM ('ACTIVE_WORK', 'CLIENT_STANDBY', 'MACHINE_BREAKDOWN');

-- CreateEnum
CREATE TYPE "SyncState" AS ENUM ('SYNCED', 'PENDING_SYNC');

-- CreateEnum
CREATE TYPE "IncidentStatus" AS ENUM ('OPEN', 'INVESTIGATING', 'RESOLVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'UNDER_REVIEW', 'RESOLVED', 'REJECTED', 'ESCALATED');

-- CreateEnum
CREATE TYPE "LedgerEntryType" AS ENUM ('CUSTOMER_CHARGE', 'CUSTOMER_CONVENIENCE_FEE', 'PLATFORM_FEE', 'SUPPLIER_COMMISSION', 'OPERATOR_FEE', 'PDI_AMOUNT', 'LOWBED_AMOUNT', 'DEPOSIT', 'TAX', 'REFUND', 'PAYOUT', 'MANUAL_ADJUSTMENT');

-- CreateEnum
CREATE TYPE "LedgerDirection" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "PayoutPayeeType" AS ENUM ('SUPPLIER', 'OPERATOR', 'LOWBED', 'TECHNICIAN', 'PLATFORM');

-- CreateEnum
CREATE TYPE "PayoutStatus" AS ENUM ('PENDING', 'APPROVED', 'PAID', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'APPROVED', 'PAID', 'FAILED', 'REJECTED');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PAID', 'VOID');

-- CreateTable
CREATE TABLE "quote_session" (
    "id" TEXT NOT NULL,
    "customerUserId" TEXT NOT NULL,
    "customerOrgId" TEXT,
    "cityId" TEXT NOT NULL,
    "status" "QuoteStatus" NOT NULL DEFAULT 'DRAFT',
    "currentStep" INTEGER NOT NULL DEFAULT 1,
    "serviceAreaId" TEXT,
    "corridorId" TEXT,
    "siteLocationId" TEXT,
    "siteAddress" TEXT,
    "machineCategoryId" TEXT,
    "machineClassId" TEXT,
    "attachmentTypeIds" JSONB,
    "machineId" TEXT,
    "operatorSource" "OperatorSource",
    "operatorProfileId" TEXT,
    "customerOperatorJson" JSONB,
    "startAt" TIMESTAMP(3),
    "endAt" TIMESTAMP(3),
    "rentalDays" INTEGER,
    "fuelMode" "FuelMode",
    "includeLowbed" BOOLEAN NOT NULL DEFAULT false,
    "lowbedVehicleId" TEXT,
    "includePdi" BOOLEAN NOT NULL DEFAULT false,
    "technicianProfileId" TEXT,
    "policySetId" TEXT,
    "policyVersion" TEXT,
    "estimatorJson" JSONB,
    "expiryAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quote_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_line_item" (
    "id" TEXT NOT NULL,
    "quoteSessionId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "quantity" DECIMAL(12,4) NOT NULL DEFAULT 1,
    "unitAmountMinor" BIGINT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "metaJson" JSONB,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "quote_line_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "availability_hold" (
    "id" TEXT NOT NULL,
    "cityId" TEXT NOT NULL,
    "quoteSessionId" TEXT,
    "bookingId" TEXT,
    "machineId" TEXT NOT NULL,
    "operatorProfileId" TEXT,
    "lowbedVehicleId" TEXT,
    "technicianProfileId" TEXT,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "status" "HoldStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "availability_hold_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "customerUserId" TEXT NOT NULL,
    "customerOrgId" TEXT,
    "cityId" TEXT NOT NULL,
    "quoteSessionId" TEXT,
    "serviceAreaId" TEXT,
    "siteLocationId" TEXT,
    "siteAddress" TEXT,
    "machineId" TEXT NOT NULL,
    "operatorSource" "OperatorSource" NOT NULL DEFAULT 'PLATFORM',
    "operatorProfileId" TEXT,
    "customerOperatorJson" JSONB,
    "lowbedVehicleId" TEXT,
    "technicianProfileId" TEXT,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "rentalDays" INTEGER NOT NULL,
    "fuelMode" "FuelMode" NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'PENDING_CONFIRMATION',
    "currencyCode" TEXT NOT NULL,
    "policySetId" TEXT,
    "policyVersion" TEXT,
    "pricingSnapshotJson" JSONB NOT NULL,
    "subtotalMinor" BIGINT NOT NULL,
    "customerTotalMinor" BIGINT NOT NULL,
    "depositMinor" BIGINT NOT NULL DEFAULT 0,
    "platformFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "supplierPayoutMinor" BIGINT NOT NULL DEFAULT 0,
    "cancellationPolicyJson" JSONB,
    "confirmedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "dispatchedAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_participant" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "partyType" "ParticipantType" NOT NULL,
    "partyRefId" TEXT NOT NULL,
    "userId" TEXT,
    "phoneE164" TEXT,
    "displayName" TEXT,
    "status" "ParticipantStatus" NOT NULL DEFAULT 'PENDING',
    "token" TEXT NOT NULL,
    "notifiedAt" TIMESTAMP(3),
    "respondedAt" TIMESTAMP(3),
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_participant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_milestone" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "step" "DispatchMilestone" NOT NULL,
    "status" "MilestoneStatus" NOT NULL DEFAULT 'PENDING',
    "sortOrder" INTEGER NOT NULL,
    "dueAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "evidenceJson" JSONB,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_milestone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pdi_order" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "technicianProfileId" TEXT,
    "status" "PdiStatus" NOT NULL DEFAULT 'SCHEDULED',
    "scheduledAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "summary" TEXT,
    "resultJson" JSONB,
    "waiverReason" TEXT,
    "approvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pdi_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pdi_checklist_item" (
    "id" TEXT NOT NULL,
    "pdiOrderId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "passed" BOOLEAN,
    "note" TEXT,
    "assetId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "pdi_checklist_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_check_in" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "occurredOn" DATE NOT NULL,
    "status" "DailyStatus" NOT NULL,
    "hoursWorked" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "hourMeterReading" DECIMAL(12,2),
    "standbyReason" TEXT,
    "breakdownNote" TEXT,
    "clientReference" TEXT,
    "notes" TEXT,
    "photoAssetId" TEXT,
    "submittedById" TEXT,
    "syncState" "SyncState" NOT NULL DEFAULT 'SYNCED',
    "clientGeneratedId" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_check_in_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "breakdown_incident" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "reportedById" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "category" TEXT,
    "description" TEXT NOT NULL,
    "status" "IncidentStatus" NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "resolutionJson" JSONB,
    "downtimeHours" DECIMAL(6,2),
    "evidenceJson" JSONB,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "breakdown_incident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispute_case" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "openedById" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "resolutionJson" JSONB,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dispute_case_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_intent" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "providerRef" TEXT,
    "amountMinor" BIGINT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'INITIATED',
    "authorizationUrl" TEXT,
    "metadataJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_intent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "escrow_ledger_entry" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT,
    "paymentIntentId" TEXT,
    "entryType" "LedgerEntryType" NOT NULL,
    "direction" "LedgerDirection" NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "reversesEntryId" TEXT,
    "description" TEXT,
    "metadataJson" JSONB,
    "actorUserId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "escrow_ledger_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payout" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "supplierProfileId" TEXT,
    "payeeType" "PayoutPayeeType" NOT NULL,
    "payeeRefId" TEXT,
    "amountMinor" BIGINT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "status" "PayoutStatus" NOT NULL DEFAULT 'PENDING',
    "reference" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refund" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "paymentIntentId" TEXT,
    "amountMinor" BIGINT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT,
    "providerRef" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'ISSUED',
    "currencyCode" TEXT NOT NULL,
    "subtotalMinor" BIGINT NOT NULL,
    "feeMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL,
    "lineItemsJson" JSONB NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "quote_session_customerUserId_status_idx" ON "quote_session"("customerUserId", "status");

-- CreateIndex
CREATE INDEX "quote_session_cityId_status_idx" ON "quote_session"("cityId", "status");

-- CreateIndex
CREATE INDEX "quote_line_item_quoteSessionId_idx" ON "quote_line_item"("quoteSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "availability_hold_quoteSessionId_key" ON "availability_hold"("quoteSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "availability_hold_bookingId_key" ON "availability_hold"("bookingId");

-- CreateIndex
CREATE INDEX "availability_hold_machineId_startAt_endAt_idx" ON "availability_hold"("machineId", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "availability_hold_status_expiresAt_idx" ON "availability_hold"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "booking_reference_key" ON "booking"("reference");

-- CreateIndex
CREATE INDEX "booking_customerUserId_status_idx" ON "booking"("customerUserId", "status");

-- CreateIndex
CREATE INDEX "booking_machineId_startAt_endAt_idx" ON "booking"("machineId", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "booking_status_createdAt_idx" ON "booking"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "booking_participant_token_key" ON "booking_participant"("token");

-- CreateIndex
CREATE INDEX "booking_participant_bookingId_idx" ON "booking_participant"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "booking_participant_bookingId_partyType_partyRefId_key" ON "booking_participant"("bookingId", "partyType", "partyRefId");

-- CreateIndex
CREATE INDEX "booking_milestone_bookingId_idx" ON "booking_milestone"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "booking_milestone_bookingId_step_key" ON "booking_milestone"("bookingId", "step");

-- CreateIndex
CREATE INDEX "pdi_order_bookingId_idx" ON "pdi_order"("bookingId");

-- CreateIndex
CREATE INDEX "pdi_order_status_idx" ON "pdi_order"("status");

-- CreateIndex
CREATE INDEX "pdi_checklist_item_pdiOrderId_idx" ON "pdi_checklist_item"("pdiOrderId");

-- CreateIndex
CREATE INDEX "daily_check_in_bookingId_idx" ON "daily_check_in"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "daily_check_in_bookingId_occurredOn_key" ON "daily_check_in"("bookingId", "occurredOn");

-- CreateIndex
CREATE INDEX "breakdown_incident_bookingId_idx" ON "breakdown_incident"("bookingId");

-- CreateIndex
CREATE INDEX "breakdown_incident_status_idx" ON "breakdown_incident"("status");

-- CreateIndex
CREATE INDEX "dispute_case_bookingId_idx" ON "dispute_case"("bookingId");

-- CreateIndex
CREATE INDEX "dispute_case_status_idx" ON "dispute_case"("status");

-- CreateIndex
CREATE UNIQUE INDEX "payment_intent_reference_key" ON "payment_intent"("reference");

-- CreateIndex
CREATE INDEX "payment_intent_bookingId_idx" ON "payment_intent"("bookingId");

-- CreateIndex
CREATE INDEX "payment_intent_status_idx" ON "payment_intent"("status");

-- CreateIndex
CREATE INDEX "escrow_ledger_entry_bookingId_idx" ON "escrow_ledger_entry"("bookingId");

-- CreateIndex
CREATE INDEX "escrow_ledger_entry_entryType_occurredAt_idx" ON "escrow_ledger_entry"("entryType", "occurredAt");

-- CreateIndex
CREATE INDEX "payout_bookingId_idx" ON "payout"("bookingId");

-- CreateIndex
CREATE INDEX "payout_status_idx" ON "payout"("status");

-- CreateIndex
CREATE INDEX "refund_bookingId_idx" ON "refund"("bookingId");

-- CreateIndex
CREATE INDEX "refund_status_idx" ON "refund"("status");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_number_key" ON "invoice"("number");

-- CreateIndex
CREATE INDEX "invoice_bookingId_idx" ON "invoice"("bookingId");

-- AddForeignKey
ALTER TABLE "quote_line_item" ADD CONSTRAINT "quote_line_item_quoteSessionId_fkey" FOREIGN KEY ("quoteSessionId") REFERENCES "quote_session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "availability_hold" ADD CONSTRAINT "availability_hold_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "availability_hold" ADD CONSTRAINT "availability_hold_operatorProfileId_fkey" FOREIGN KEY ("operatorProfileId") REFERENCES "operator_profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "availability_hold" ADD CONSTRAINT "availability_hold_lowbedVehicleId_fkey" FOREIGN KEY ("lowbedVehicleId") REFERENCES "lowbed_vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "availability_hold" ADD CONSTRAINT "availability_hold_technicianProfileId_fkey" FOREIGN KEY ("technicianProfileId") REFERENCES "technician_profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_operatorProfileId_fkey" FOREIGN KEY ("operatorProfileId") REFERENCES "operator_profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_lowbedVehicleId_fkey" FOREIGN KEY ("lowbedVehicleId") REFERENCES "lowbed_vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_technicianProfileId_fkey" FOREIGN KEY ("technicianProfileId") REFERENCES "technician_profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_participant" ADD CONSTRAINT "booking_participant_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_milestone" ADD CONSTRAINT "booking_milestone_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pdi_order" ADD CONSTRAINT "pdi_order_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pdi_order" ADD CONSTRAINT "pdi_order_technicianProfileId_fkey" FOREIGN KEY ("technicianProfileId") REFERENCES "technician_profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pdi_checklist_item" ADD CONSTRAINT "pdi_checklist_item_pdiOrderId_fkey" FOREIGN KEY ("pdiOrderId") REFERENCES "pdi_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_check_in" ADD CONSTRAINT "daily_check_in_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "breakdown_incident" ADD CONSTRAINT "breakdown_incident_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispute_case" ADD CONSTRAINT "dispute_case_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_intent" ADD CONSTRAINT "payment_intent_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "escrow_ledger_entry" ADD CONSTRAINT "escrow_ledger_entry_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payout" ADD CONSTRAINT "payout_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payout" ADD CONSTRAINT "payout_supplierProfileId_fkey" FOREIGN KEY ("supplierProfileId") REFERENCES "supplier_profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund" ADD CONSTRAINT "refund_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
