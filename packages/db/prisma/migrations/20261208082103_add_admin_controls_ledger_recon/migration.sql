-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "LedgerTransactionStatus" AS ENUM ('PENDING', 'POSTED', 'REVERSED', 'VOIDED');

-- CreateEnum
CREATE TYPE "LedgerAccountCategory" AS ENUM ('CUSTOMER_FUNDS_RECORDED', 'SUPPLIER_PAYABLE', 'OPERATOR_PAYABLE', 'LOWBED_PAYABLE', 'TECHNICIAN_PAYABLE', 'GROUNDLINE_REVENUE', 'PAYMENT_PROVIDER_FEES', 'REFUND_LIABILITY', 'CHARGEBACK_RESERVE', 'TAX_LIABILITY', 'RECONCILIATION_SUSPENSE', 'EXTERNAL_SETTLEMENT_CLEARING');

-- CreateEnum
CREATE TYPE "ReconciliationSourceType" AS ENUM ('INTERNAL_LEDGER', 'PAYMENT_PROVIDER', 'BANK_STATEMENT', 'PAYOUT_PROVIDER', 'REFUND_PROVIDER', 'TAX_RECORD');

-- CreateEnum
CREATE TYPE "ReconciliationStatus" AS ENUM ('UNMATCHED', 'MATCHED', 'PARTIAL', 'EXCEPTION', 'RESOLVED', 'WAIVED');

-- CreateEnum
CREATE TYPE "ReconciliationExceptionType" AS ENUM ('AMOUNT_MISMATCH', 'MISSING_INTERNAL', 'MISSING_EXTERNAL', 'DUPLICATE', 'CURRENCY_MISMATCH', 'AMBIGUOUS_MATCH', 'AGEING', 'MANUAL_REVIEW');

-- CreateEnum
CREATE TYPE "AuditOutcome" AS ENUM ('SUCCESS', 'FAILURE', 'DENIED', 'PENDING');

-- CreateEnum
CREATE TYPE "AuditSource" AS ENUM ('ADMIN_UI', 'API', 'JOB', 'WEBHOOK', 'SYSTEM');

-- AlterTable
ALTER TABLE "audit_event" ADD COLUMN     "actorRole" TEXT,
ADD COLUMN     "correlationId" TEXT,
ADD COLUMN     "metadataJson" JSONB,
ADD COLUMN     "outcome" "AuditOutcome" NOT NULL DEFAULT 'SUCCESS',
ADD COLUMN     "providerReference" TEXT,
ADD COLUMN     "resourceId" TEXT,
ADD COLUMN     "resourceType" TEXT,
ADD COLUMN     "source" "AuditSource" NOT NULL DEFAULT 'API';

-- CreateTable
CREATE TABLE "approval_request" (
    "id" TEXT NOT NULL,
    "actionType" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "risk" TEXT NOT NULL DEFAULT 'medium',
    "requestedById" TEXT,
    "decidedById" TEXT,
    "reason" TEXT,
    "decisionReason" TEXT,
    "requestSnapshotJson" JSONB,
    "beforeSnapshotJson" JSONB,
    "afterSnapshotJson" JSONB,
    "providerReference" TEXT,
    "idempotencyKey" TEXT,
    "correlationId" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "approval_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_event" (
    "id" TEXT NOT NULL,
    "approvalId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorRole" TEXT,
    "reason" TEXT,
    "providerReference" TEXT,
    "detailJson" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_account" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "LedgerAccountCategory" NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'NGN',
    "ownerType" TEXT,
    "ownerId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ledger_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_transaction" (
    "id" TEXT NOT NULL,
    "transactionType" TEXT NOT NULL,
    "status" "LedgerTransactionStatus" NOT NULL DEFAULT 'POSTED',
    "description" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'SYSTEM',
    "idempotencyKey" TEXT,
    "externalReference" TEXT,
    "bookingId" TEXT,
    "reversesTransactionId" TEXT,
    "actorUserId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "postedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entry" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "accountCode" TEXT NOT NULL,
    "direction" "LedgerDirection" NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "entryType" TEXT NOT NULL,
    "bookingId" TEXT,
    "paymentId" TEXT,
    "payoutId" TEXT,
    "refundId" TEXT,
    "externalReference" TEXT,
    "correlationId" TEXT,
    "ownerType" TEXT,
    "ownerId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metadataJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_item" (
    "id" TEXT NOT NULL,
    "sourceType" "ReconciliationSourceType" NOT NULL,
    "externalReference" TEXT,
    "internalReference" TEXT,
    "bookingId" TEXT,
    "paymentId" TEXT,
    "payoutId" TEXT,
    "refundId" TEXT,
    "amountMinor" BIGINT,
    "currencyCode" TEXT,
    "transactionDate" TIMESTAMP(3),
    "status" "ReconciliationStatus" NOT NULL DEFAULT 'UNMATCHED',
    "exceptionType" "ReconciliationExceptionType",
    "ageingBucket" TEXT,
    "assignedToUserId" TEXT,
    "resolutionReason" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "ledgerTransactionId" TEXT,
    "importBatch" TEXT,
    "synthetic" BOOLEAN NOT NULL DEFAULT false,
    "rawMetadataJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reconciliation_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_item_event" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT,
    "actorUserId" TEXT,
    "reason" TEXT,
    "detailJson" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reconciliation_item_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suspicious_action_alert" (
    "id" TEXT NOT NULL,
    "rule" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'warning',
    "actorUserId" TEXT,
    "message" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "windowMinutes" INTEGER NOT NULL DEFAULT 30,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolutionReason" TEXT,
    "detailJson" JSONB,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "suspicious_action_alert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "approval_request_idempotencyKey_key" ON "approval_request"("idempotencyKey");

-- CreateIndex
CREATE INDEX "approval_request_status_requestedAt_idx" ON "approval_request"("status", "requestedAt");

-- CreateIndex
CREATE INDEX "approval_request_resourceType_resourceId_idx" ON "approval_request"("resourceType", "resourceId");

-- CreateIndex
CREATE INDEX "approval_request_requestedById_createdAt_idx" ON "approval_request"("requestedById", "createdAt");

-- CreateIndex
CREATE INDEX "approval_request_actionType_status_idx" ON "approval_request"("actionType", "status");

-- CreateIndex
CREATE INDEX "approval_event_approvalId_occurredAt_idx" ON "approval_event"("approvalId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_account_code_key" ON "ledger_account"("code");

-- CreateIndex
CREATE INDEX "ledger_account_category_idx" ON "ledger_account"("category");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_transaction_idempotencyKey_key" ON "ledger_transaction"("idempotencyKey");

-- CreateIndex
CREATE INDEX "ledger_transaction_transactionType_occurredAt_idx" ON "ledger_transaction"("transactionType", "occurredAt");

-- CreateIndex
CREATE INDEX "ledger_transaction_bookingId_idx" ON "ledger_transaction"("bookingId");

-- CreateIndex
CREATE INDEX "ledger_transaction_status_idx" ON "ledger_transaction"("status");

-- CreateIndex
CREATE INDEX "ledger_transaction_externalReference_idx" ON "ledger_transaction"("externalReference");

-- CreateIndex
CREATE INDEX "ledger_entry_accountCode_occurredAt_idx" ON "ledger_entry"("accountCode", "occurredAt");

-- CreateIndex
CREATE INDEX "ledger_entry_transactionId_idx" ON "ledger_entry"("transactionId");

-- CreateIndex
CREATE INDEX "ledger_entry_bookingId_idx" ON "ledger_entry"("bookingId");

-- CreateIndex
CREATE INDEX "reconciliation_item_status_transactionDate_idx" ON "reconciliation_item"("status", "transactionDate");

-- CreateIndex
CREATE INDEX "reconciliation_item_assignedToUserId_status_idx" ON "reconciliation_item"("assignedToUserId", "status");

-- CreateIndex
CREATE INDEX "reconciliation_item_sourceType_status_idx" ON "reconciliation_item"("sourceType", "status");

-- CreateIndex
CREATE INDEX "reconciliation_item_externalReference_idx" ON "reconciliation_item"("externalReference");

-- CreateIndex
CREATE INDEX "reconciliation_item_bookingId_idx" ON "reconciliation_item"("bookingId");

-- CreateIndex
CREATE INDEX "reconciliation_item_event_itemId_occurredAt_idx" ON "reconciliation_item_event"("itemId", "occurredAt");

-- CreateIndex
CREATE INDEX "suspicious_action_alert_status_detectedAt_idx" ON "suspicious_action_alert"("status", "detectedAt");

-- CreateIndex
CREATE INDEX "suspicious_action_alert_rule_status_idx" ON "suspicious_action_alert"("rule", "status");

-- CreateIndex
CREATE INDEX "audit_event_resourceType_resourceId_idx" ON "audit_event"("resourceType", "resourceId");

-- CreateIndex
CREATE INDEX "audit_event_outcome_createdAt_idx" ON "audit_event"("outcome", "createdAt");

-- CreateIndex
CREATE INDEX "audit_event_correlationId_idx" ON "audit_event"("correlationId");

-- CreateIndex
CREATE INDEX "audit_event_providerReference_idx" ON "audit_event"("providerReference");

-- AddForeignKey
ALTER TABLE "approval_event" ADD CONSTRAINT "approval_event_approvalId_fkey" FOREIGN KEY ("approvalId") REFERENCES "approval_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "ledger_transaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_accountCode_fkey" FOREIGN KEY ("accountCode") REFERENCES "ledger_account"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_item_event" ADD CONSTRAINT "reconciliation_item_event_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "reconciliation_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
