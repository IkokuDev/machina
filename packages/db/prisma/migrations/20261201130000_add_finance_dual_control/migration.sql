-- Workstream F: dual-control finance approvals.
-- Records who requested a payout release / refund so a threshold-triggering
-- action can require a second, different approver. Additive only.
-- Backfill: existing PENDING/APPROVED rows keep the requester unknown (NULL);
-- they are treated as not-yet-requested and the threshold gate applies on the
-- next release/process attempt.

-- AlterTable
ALTER TABLE "payout" ADD COLUMN "requestedById" TEXT;

-- AlterTable
ALTER TABLE "refund" ADD COLUMN "requestedById" TEXT;
