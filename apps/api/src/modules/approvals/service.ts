import type { FastifyInstance } from "fastify";
import { badRequest, conflict, forbidden, notFound } from "@abuja/shared";
import {
  approvalActionSpec,
  isApprovalActionType,
  isExpired,
  isSelfApproval,
  maskPii,
  type ApprovalActionType,
  type ApprovalStatus,
  type PiiField,
} from "@abuja/shared";
import type { Prisma } from "@abuja/db";
import type { AuthContext } from "../../plugins/auth.js";
import { releasePayout, processRefund } from "../payments/service.js";
import { postLedgerTransaction } from "../ledger/service.js";
import { transitionBooking } from "../bookings/service.js";
import type { BookingStatus } from "@abuja/shared";

/**
 * Reusable maker-checker (dual-authorisation) workflow.
 *
 * One generic engine drives every sensitive action. A *maker* initiates a
 * request (no irreversible side effect happens); a *different* authorised
 * *checker* approves or rejects it. Only on approval does the registered
 * executor run the side effect — exactly once, guarded by the request's
 * terminal status plus the underlying action's own idempotency.
 *
 * The initiator can never approve their own request: enforced here on the
 * server, not merely hidden in the UI.
 */

const DEFAULT_TTL_HOURS = 72;

export interface InitiateApprovalInput {
  actionType: string;
  resourceType: string;
  resourceId: string;
  reason?: string;
  requestSnapshot?: unknown;
  beforeSnapshot?: unknown;
  afterSnapshot?: unknown;
  providerReference?: string | null;
  idempotencyKey?: string | null;
  correlationId?: string | null;
  expiresAt?: Date | null;
}

/** Resolve a resource to prove it exists before we accept a request against it. */
async function assertResourceExists(app: FastifyInstance, resourceType: string, resourceId: string): Promise<void> {
  const exists = async (): Promise<boolean> => {
    switch (resourceType) {
      case "Payout":
        return Boolean(await app.prisma.payout.findUnique({ where: { id: resourceId }, select: { id: true } }));
      case "Refund":
        return Boolean(await app.prisma.refund.findUnique({ where: { id: resourceId }, select: { id: true } }));
      case "ComplianceDocument":
        return Boolean(await app.prisma.complianceDocument.findUnique({ where: { id: resourceId }, select: { id: true } }));
      case "SupplierProfile":
        return Boolean(await app.prisma.supplierProfile.findUnique({ where: { id: resourceId }, select: { id: true } }));
      case "PolicyRule":
        return Boolean(await app.prisma.policyRule.findUnique({ where: { id: resourceId }, select: { id: true } }));
      case "Booking":
        return Boolean(await app.prisma.booking.findUnique({ where: { id: resourceId }, select: { id: true } }));
      case "User":
        return Boolean(await app.prisma.user.findUnique({ where: { id: resourceId }, select: { id: true } }));
      case "LedgerTransaction":
        return Boolean(await app.prisma.ledgerTransaction.findUnique({ where: { id: resourceId }, select: { id: true } }));
      default:
        throw badRequest(`Unsupported approval resource type: ${resourceType}`);
    }
  };
  if (!(await exists())) throw notFound(`${resourceType} ${resourceId} not found`);
}

function roleLabel(auth: AuthContext): string {
  return auth.roles[0] ?? "UNKNOWN";
}

// ---------------------------------------------------------------------------
// Snapshot masking (before/after values shown in the queue)
// ---------------------------------------------------------------------------

const SNAPSHOT_PII_KEYS: Record<string, PiiField> = {
  phone: "phone",
  phonee164: "phone",
  email: "email",
  number: "idNumber",
  idnumber: "idNumber",
  nationalid: "idNumber",
  passport: "idNumber",
  licence: "idNumber",
  license: "idNumber",
  bankaccount: "bankAccount",
  accountnumber: "bankAccount",
  address: "address",
};

/** Mask PII-shaped keys inside an arbitrary snapshot object for display. */
export function maskApprovalSnapshot(value: unknown, reveal: boolean, depth = 0): unknown {
  if (reveal || value === null || value === undefined || depth > 8) return value;
  if (Array.isArray(value)) return value.map((v) => maskApprovalSnapshot(v, reveal, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const piiField = SNAPSHOT_PII_KEYS[k.toLowerCase()];
      if (piiField && (typeof v === "string" || v === null)) {
        out[k] = maskPii(piiField, v as string | null);
      } else {
        out[k] = maskApprovalSnapshot(v, reveal, depth + 1);
      }
    }
    return out;
  }
  return value;
}

// ---------------------------------------------------------------------------
// Executors — run the irreversible side effect exactly once after approval
// ---------------------------------------------------------------------------

interface ExecutorContext {
  app: FastifyInstance;
  approval: {
    id: string;
    resourceId: string;
    requestedById: string | null;
    reason: string | null;
    afterSnapshotJson: unknown;
  };
  auth: AuthContext;
}

export interface ExecutorResult {
  providerReference?: string | null;
  result?: unknown;
}

type ApprovalExecutor = (ctx: ExecutorContext) => Promise<ExecutorResult>;

/**
 * Executors compose with the *existing* payment/payout/booking services rather
 * than reimplementing them, so policy stays single-sourced. Where an action has
 * its own dual-control flag (payout/refund `approvedById`), the executor records
 * the checker as the approver first so the downstream gate is satisfied by the
 * very same approval rather than asking for a third signature.
 */
const EXECUTORS: Record<ApprovalActionType, ApprovalExecutor> = {
  "payout.release": async ({ app, approval, auth }) => {
    const payout = await app.prisma.payout.findUnique({ where: { id: approval.resourceId } });
    if (!payout) throw notFound("Payout not found");
    if (payout.status === "PAID") return { providerReference: payout.reference, result: { status: "PAID", alreadyPaid: true } };
    await app.prisma.payout.update({
      where: { id: payout.id },
      data: {
        requestedById: approval.requestedById ?? auth.userId,
        approvedById: auth.userId,
        approvedAt: new Date(),
      },
    });
    const released = await releasePayout(app, auth, payout.id, approval.reason ?? undefined);
    return { providerReference: released.reference, result: { status: released.status, payoutId: released.id } };
  },

  "refund.process": async ({ app, approval, auth }) => {
    const refund = await app.prisma.refund.findUnique({ where: { id: approval.resourceId } });
    if (!refund) throw notFound("Refund not found");
    if (refund.status === "PAID") return { providerReference: refund.providerRef, result: { status: "PAID", alreadyPaid: true } };
    await app.prisma.refund.update({
      where: { id: refund.id },
      data: {
        requestedById: approval.requestedById ?? auth.userId,
        approvedById: auth.userId,
        approvedAt: new Date(),
      },
    });
    const processed = await processRefund(app, auth, refund.id);
    return { providerReference: processed.providerRef, result: { status: processed.status, refundId: processed.id } };
  },

  "kyc.approve": async ({ app, approval, auth }) => {
    const doc = await app.prisma.complianceDocument.findUnique({ where: { id: approval.resourceId } });
    if (!doc) throw notFound("Compliance document not found");
    if (doc.status === "APPROVED") return { result: { status: "APPROVED", alreadyApproved: true } };
    await app.prisma.complianceDocument.update({
      where: { id: doc.id },
      data: { status: "APPROVED", reviewedById: auth.userId, reviewedAt: new Date() },
    });
    return { result: { status: "APPROVED", documentId: doc.id } };
  },

  "supplier.approve": async ({ app, approval, auth }) => {
    const profile = await app.prisma.supplierProfile.findUnique({ where: { id: approval.resourceId } });
    if (!profile) throw notFound("Supplier profile not found");
    if (profile.status === "VERIFIED") return { result: { status: "VERIFIED", alreadyVerified: true } };
    await app.prisma.supplierProfile.update({
      where: { id: profile.id },
      data: { status: "VERIFIED", verifiedById: auth.userId, verifiedAt: new Date() },
    });
    return { result: { status: "VERIFIED", supplierProfileId: profile.id } };
  },

  "config.change": async ({ app, approval }) => {
    const rule = await app.prisma.policyRule.findUnique({ where: { id: approval.resourceId } });
    if (!rule) throw notFound("Configuration rule not found");
    const proposed = (approval.afterSnapshotJson as { value?: unknown } | null)?.value;
    if (proposed === undefined) throw badRequest("Proposed configuration value is missing from the request");
    await app.prisma.policyRule.update({ where: { id: rule.id }, data: { valueJson: proposed as Prisma.InputJsonValue } });
    return { result: { key: rule.key, value: proposed } };
  },

  "booking.change": async ({ app, approval, auth }) => {
    const proposed = (approval.afterSnapshotJson as { status?: string } | null)?.status;
    if (!proposed) throw badRequest("Proposed booking status is missing from the request");
    const booking = await transitionBooking(app, { ...auth, isPlatformStaff: true }, approval.resourceId, proposed as BookingStatus, {
      reason: approval.reason ?? "manual booking change approved",
    });
    return { result: { status: booking.status, bookingId: booking.id } };
  },

  "user.suspend": async ({ app, approval }) => {
    const user = await app.prisma.user.findUnique({ where: { id: approval.resourceId } });
    if (!user) throw notFound("User not found");
    if (user.status === "SUSPENDED") return { result: { status: "SUSPENDED", alreadySuspended: true } };
    await app.prisma.user.update({ where: { id: user.id }, data: { status: "SUSPENDED" } });
    return { result: { status: "SUSPENDED", userId: user.id } };
  },

  "user.reinstate": async ({ app, approval }) => {
    const user = await app.prisma.user.findUnique({ where: { id: approval.resourceId } });
    if (!user) throw notFound("User not found");
    if (user.status === "ACTIVE") return { result: { status: "ACTIVE", alreadyActive: true } };
    await app.prisma.user.update({ where: { id: user.id }, data: { status: "ACTIVE" } });
    return { result: { status: "ACTIVE", userId: user.id } };
  },

  "ledger.adjust": async ({ app, approval, auth }) => {
    const spec = (approval.afterSnapshotJson as {
      debitAccountCode?: string;
      creditAccountCode?: string;
      amountMinor?: string;
      currencyCode?: string;
    } | null) ?? {};
    if (!spec.debitAccountCode || !spec.creditAccountCode || !spec.amountMinor) {
      throw badRequest("Ledger adjustment requires debitAccountCode, creditAccountCode and amountMinor");
    }
    const posted = await postLedgerTransaction(app, {
      transactionType: "MANUAL_CORRECTION",
      description: `Approved manual adjustment (${approval.id})`,
      source: "ADMIN",
      idempotencyKey: `ledger-adjust:${approval.id}`,
      actorUserId: auth.userId,
      currencyCode: spec.currencyCode ?? "NGN",
      legs: [
        { accountCode: spec.debitAccountCode, direction: "DEBIT", amountMinor: BigInt(spec.amountMinor), entryType: "MANUAL_CORRECTION" },
        { accountCode: spec.creditAccountCode, direction: "CREDIT", amountMinor: BigInt(spec.amountMinor), entryType: "MANUAL_CORRECTION" },
      ],
    });
    return { result: { transactionId: posted.transactionId } };
  },
};

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

export async function initiateApproval(app: FastifyInstance, auth: AuthContext, input: InitiateApprovalInput) {
  if (!isApprovalActionType(input.actionType)) throw badRequest(`Unknown approval action: ${input.actionType}`);
  const spec = approvalActionSpec(input.actionType)!;
  if (!auth.permissions.has(spec.initiate)) {
    await app.audit.record({
      actorUserId: auth.userId,
      actorRole: roleLabel(auth),
      action: "approval.initiate_denied",
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      outcome: "DENIED",
      reason: `missing ${spec.initiate}`,
    });
    throw forbidden(`Missing required permission to initiate ${spec.label}: ${spec.initiate}`);
  }
  if (input.resourceType !== spec.resourceType) {
    throw badRequest(`Action ${input.actionType} targets ${spec.resourceType}, not ${input.resourceType}`);
  }

  if (input.idempotencyKey) {
    const existing = await app.prisma.approvalRequest.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) return existing;
  }

  await assertResourceExists(app, input.resourceType, input.resourceId);

  const expiresAt = input.expiresAt ?? new Date(Date.now() + DEFAULT_TTL_HOURS * 3_600_000);
  const approval = await app.prisma.approvalRequest.create({
    data: {
      actionType: input.actionType,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      status: "PENDING",
      risk: spec.risk,
      requestedById: auth.userId,
      reason: input.reason,
      requestSnapshotJson: (input.requestSnapshot ?? undefined) as Prisma.InputJsonValue | undefined,
      beforeSnapshotJson: (input.beforeSnapshot ?? undefined) as Prisma.InputJsonValue | undefined,
      afterSnapshotJson: (input.afterSnapshot ?? undefined) as Prisma.InputJsonValue | undefined,
      providerReference: input.providerReference ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      correlationId: input.correlationId ?? null,
      expiresAt,
      events: {
        create: {
          eventType: "INITIATED",
          actorUserId: auth.userId,
          actorRole: roleLabel(auth),
          reason: input.reason,
        },
      },
    },
  });

  await app.audit.record({
    actorUserId: auth.userId,
    actorRole: roleLabel(auth),
    action: "approval.initiated",
    resourceType: "ApprovalRequest",
    resourceId: approval.id,
    outcome: "PENDING",
    reason: input.reason,
    after: { actionType: approval.actionType, target: `${approval.resourceType}:${approval.resourceId}` },
    correlationId: input.correlationId ?? null,
  });

  return approval;
}

async function markExpired(app: FastifyInstance, approvalId: string, reason: string) {
  await app.prisma.approvalRequest.update({
    where: { id: approvalId },
    data: {
      status: "EXPIRED",
      decidedAt: new Date(),
      events: { create: { eventType: "EXPIRED", reason } },
    },
  });
  await app.audit.record({
    action: "approval.expired",
    resourceType: "ApprovalRequest",
    resourceId: approvalId,
    outcome: "FAILURE",
    reason,
  });
}

export type ApprovalDecision = "APPROVE" | "REJECT";

export async function decideApproval(
  app: FastifyInstance,
  auth: AuthContext,
  approvalId: string,
  decision: ApprovalDecision,
  decisionReason?: string,
) {
  const approval = await app.prisma.approvalRequest.findUnique({ where: { id: approvalId }, include: { events: true } });
  if (!approval) throw notFound("Approval request not found");

  const spec = approvalActionSpec(approval.actionType);
  if (!spec) throw badRequest(`Unknown approval action: ${approval.actionType}`);

  if (approval.status !== "PENDING") {
    // A decided request is terminal; a duplicate decide is a conflict, not a re-run.
    throw conflict(`Approval request is already ${approval.status}`);
  }
  if (isExpired(approval.expiresAt)) {
    await markExpired(app, approval.id, "expired before decision");
    throw conflict("Approval request has expired");
  }
  if (!auth.permissions.has(spec.approve)) {
    await app.audit.record({
      actorUserId: auth.userId,
      actorRole: roleLabel(auth),
      action: "approval.decision_denied",
      resourceType: "ApprovalRequest",
      resourceId: approval.id,
      outcome: "DENIED",
      reason: `missing ${spec.approve}`,
    });
    throw forbidden(`Missing required permission to decide ${spec.label}: ${spec.approve}`);
  }
  if (isSelfApproval(approval.requestedById, auth.userId)) {
    await app.audit.record({
      actorUserId: auth.userId,
      actorRole: roleLabel(auth),
      action: "approval.self_approval_blocked",
      resourceType: "ApprovalRequest",
      resourceId: approval.id,
      outcome: "DENIED",
      reason: "initiator attempted to decide their own request",
    });
    throw forbidden("You cannot approve or reject a request you initiated");
  }

  if (decision === "REJECT") {
    if (!decisionReason || decisionReason.trim().length < 3) throw badRequest("A rejection reason is required");
    const updated = await app.prisma.approvalRequest.update({
      where: { id: approval.id },
      data: {
        status: "REJECTED",
        decidedById: auth.userId,
        decidedAt: new Date(),
        decisionReason,
        events: { create: { eventType: "REJECTED", actorUserId: auth.userId, actorRole: roleLabel(auth), reason: decisionReason } },
      },
    });
    await app.audit.record({
      actorUserId: auth.userId,
      actorRole: roleLabel(auth),
      action: "approval.rejected",
      resourceType: "ApprovalRequest",
      resourceId: approval.id,
      outcome: "SUCCESS",
      reason: decisionReason,
    });
    return updated;
  }

  // APPROVE — claim the request atomically so a concurrent double-approve cannot
  // run the side effect twice.
  const claimed = await app.prisma.approvalRequest.updateMany({
    where: { id: approval.id, status: "PENDING" },
    data: { status: "APPROVED", decidedById: auth.userId, decidedAt: new Date(), decisionReason: decisionReason ?? null },
  });
  if (claimed.count === 0) throw conflict("Approval request was already decided");

  await app.prisma.approvalEvent.create({
    data: { approvalId: approval.id, eventType: "APPROVED", actorUserId: auth.userId, actorRole: roleLabel(auth), reason: decisionReason },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    actorRole: roleLabel(auth),
    action: "approval.approved",
    resourceType: "ApprovalRequest",
    resourceId: approval.id,
    outcome: "SUCCESS",
    reason: decisionReason,
  });

  // Execute the side effect exactly once.
  const executor = EXECUTORS[approval.actionType as ApprovalActionType];
  try {
    const outcome = await executor({ app, approval, auth });
    const finalized = await app.prisma.approvalRequest.update({
      where: { id: approval.id },
      data: {
        providerReference: outcome.providerReference ?? approval.providerReference,
        events: {
          create: {
            eventType: "EXECUTED",
            actorUserId: auth.userId,
            actorRole: roleLabel(auth),
            providerReference: outcome.providerReference ?? null,
            detailJson: (outcome.result ?? undefined) as Prisma.InputJsonValue | undefined,
          },
        },
      },
    });
    await app.audit.record({
      actorUserId: auth.userId,
      actorRole: roleLabel(auth),
      action: "approval.executed",
      resourceType: "ApprovalRequest",
      resourceId: approval.id,
      outcome: "SUCCESS",
      providerReference: outcome.providerReference ?? null,
      after: outcome.result,
    });
    return finalized;
  } catch (err) {
    const message = err instanceof Error ? err.message : "execution failed";
    await app.prisma.approvalRequest.update({
      where: { id: approval.id },
      data: {
        events: {
          create: { eventType: "EXECUTION_FAILED", actorUserId: auth.userId, actorRole: roleLabel(auth), reason: message },
        },
      },
    });
    await app.audit.record({
      actorUserId: auth.userId,
      actorRole: roleLabel(auth),
      action: "approval.execution_failed",
      resourceType: "ApprovalRequest",
      resourceId: approval.id,
      outcome: "FAILURE",
      reason: message,
    });
    throw err;
  }
}

export async function cancelApproval(app: FastifyInstance, auth: AuthContext, approvalId: string, reason: string) {
  const approval = await app.prisma.approvalRequest.findUnique({ where: { id: approvalId } });
  if (!approval) throw notFound("Approval request not found");
  if (approval.status !== "PENDING") throw conflict(`Approval request is already ${approval.status}`);

  const spec = approvalActionSpec(approval.actionType);
  const canCancel = approval.requestedById === auth.userId || (spec ? auth.permissions.has(spec.approve) : false);
  if (!canCancel) throw forbidden("You are not allowed to cancel this request");

  const updated = await app.prisma.approvalRequest.update({
    where: { id: approval.id },
    data: {
      status: "CANCELLED",
      decidedById: auth.userId,
      decidedAt: new Date(),
      decisionReason: reason,
      events: { create: { eventType: "CANCELLED", actorUserId: auth.userId, actorRole: roleLabel(auth), reason } },
    },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    actorRole: roleLabel(auth),
    action: "approval.cancelled",
    resourceType: "ApprovalRequest",
    resourceId: approval.id,
    outcome: "SUCCESS",
    reason,
  });
  return updated;
}

/** Sweep expired PENDING requests. Idempotent; safe to run on a schedule. */
export async function expireStaleApprovals(app: FastifyInstance): Promise<number> {
  const stale = await app.prisma.approvalRequest.findMany({
    where: { status: "PENDING", expiresAt: { lte: new Date() } },
    select: { id: true },
  });
  for (const row of stale) await markExpired(app, row.id, "auto-expired");
  return stale.length;
}

export async function listApprovals(
  app: FastifyInstance,
  opts: { status?: ApprovalStatus; actionType?: string; resourceType?: string; requestedById?: string; limit: number; cursor?: string },
) {
  return app.prisma.approvalRequest.findMany({
    where: {
      ...(opts.status ? { status: opts.status } : {}),
      ...(opts.actionType ? { actionType: opts.actionType } : {}),
      ...(opts.resourceType ? { resourceType: opts.resourceType } : {}),
      ...(opts.requestedById ? { requestedById: opts.requestedById } : {}),
    },
    orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
    take: opts.limit + 1,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
  });
}

export async function getApproval(app: FastifyInstance, approvalId: string) {
  const approval = await app.prisma.approvalRequest.findUnique({
    where: { id: approvalId },
    include: { events: { orderBy: { occurredAt: "asc" } } },
  });
  if (!approval) throw notFound("Approval request not found");
  return approval;
}
