import type { FastifyInstance } from "fastify";
import { assertTransition, badRequest, conflict, forbidden, notFound, PAYMENT_TRANSITIONS, type PaymentStatus } from "@abuja/shared";
import type { Prisma as DbPrisma } from "@abuja/db";
import { getPaymentProvider } from "../../integrations/payments/index.js";
import { env } from "../../env.js";
import type { AuthContext } from "../../plugins/auth.js";
import { postLedger, ledgerBalanceMinor } from "../../lib/ledger.js";
import { safePostLedger, payableAccountForPayee } from "../ledger/service.js";
import { invoiceNumber } from "../../lib/reference.js";
import { payoutReleaseState, type PayoutReleaseState } from "../../lib/payout-policy.js";
import { reconciliationFindings } from "../reporting/service.js";
import { transitionBooking } from "../bookings/service.js";
import { ensureRequiredPdi } from "../operations/service.js";

type Snapshot = {
  lines?: { code: string; label: string; quantity: number; amountMinor: string }[];
  subtotalMinor?: string;
  customerFeeMinor?: string;
  customerTotalMinor?: string;
  depositMinor?: string;
  supplierPayoutMinor?: string;
  operatorPayoutMinor?: string;
  lowbedPayoutMinor?: string;
  pdiPayoutMinor?: string;
};

/**
 * Payments, escrow ledger, invoices, payouts and refunds (brief §5.5, §5.7).
 * The internal ledger is independent of the payment provider so the books stay
 * explainable even if the provider changes.
 */

export async function createPaymentIntentForBooking(
  app: FastifyInstance,
  auth: AuthContext,
  bookingId: string,
  input: { email?: string; callbackUrl?: string },
) {
  const booking = await app.prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking) throw notFound("Booking not found");
  if (!auth.isPlatformStaff && booking.customerUserId !== auth.userId) {
    throw forbidden("You do not have access to this booking");
  }
  if (booking.status !== "AWAITING_PAYMENT") {
    throw conflict(`Booking is ${booking.status}; payment is only accepted once all parties confirm`);
  }

  const existing = await app.prisma.paymentIntent.findFirst({
    where: { bookingId, status: { in: ["INITIATED", "REQUIRES_ACTION"] } },
    orderBy: { createdAt: "desc" },
  });
  if (existing?.authorizationUrl) return existing;

  const provider = getPaymentProvider();
  const reference = `ABJ-${booking.reference}-${Date.now().toString(36)}`;
  const customer = await app.prisma.user.findUnique({ where: { id: booking.customerUserId } });
  const email = input.email ?? customer?.email ?? `${booking.reference.toLowerCase()}@abuja-machinery.local`;

  const intent = await app.prisma.paymentIntent.create({
    data: {
      bookingId,
      provider: provider.name,
      reference,
      amountMinor: booking.customerTotalMinor,
      currencyCode: booking.currencyCode,
      status: "INITIATED",
      metadataJson: { bookingReference: booking.reference },
    },
  });

  const init = await provider.initialize({
    email,
    amountMinor: Number(booking.customerTotalMinor),
    currency: booking.currencyCode,
    reference,
    callbackUrl: input.callbackUrl ?? `${env.WEB_PUBLIC_URL}/bookings/${bookingId}`,
    metadata: { bookingId, bookingReference: booking.reference },
  });

  const updated = await app.prisma.paymentIntent.update({
    where: { id: intent.id },
    data: {
      status: "REQUIRES_ACTION",
      providerRef: init.providerRef,
      authorizationUrl: init.authorizationUrl,
    },
  });

  await app.audit.record({
    actorUserId: auth.userId,
    organisationId: booking.customerOrgId,
    action: "payment.intent_created",
    entityType: "PaymentIntent",
    entityId: intent.id,
    after: { reference, amountMinor: booking.customerTotalMinor.toString() },
  });

  return updated;
}

/**
 * Apply a successful payment exactly once. Idempotent on the payment intent's
 * status, so a replayed webhook cannot double-post to the ledger (brief §9).
 */
export async function applyPaymentSuccess(
  app: FastifyInstance,
  intentId: string,
  payload: { amountMinor: number; providerRef?: string },
) {
  const intent = await app.prisma.paymentIntent.findUnique({ where: { id: intentId } });
  if (!intent) throw notFound("Payment intent not found");

  const settled: PaymentStatus[] = ["CAPTURED", "HELD", "PARTIALLY_RELEASED", "RELEASED"];
  if (settled.includes(intent.status as PaymentStatus)) return { alreadyApplied: true, intent };

  // Amount bounds (Workstream F): a settled payment must match the amount due.
  // An amount of 0 means the provider did not report one — treated as unknown so
  // providers that omit it on verify/webhook still settle.
  const paidMinor = BigInt(payload.amountMinor);
  if (paidMinor > 0n) {
    if (paidMinor < intent.amountMinor) {
      throw badRequest("Paid amount is less than the amount due");
    }
    if (paidMinor - intent.amountMinor > BigInt(env.PAYMENT_AMOUNT_TOLERANCE_MINOR)) {
      throw badRequest("Paid amount exceeds the amount due beyond the allowed tolerance");
    }
  }

  // Walk the payment state machine to HELD (funds captured and escrowed).
  let current = intent.status as PaymentStatus;
  const path: PaymentStatus[] =
    current === "INITIATED" || current === "REQUIRES_ACTION"
      ? ["AUTHORISED", "CAPTURED", "HELD"]
      : current === "AUTHORISED"
        ? ["CAPTURED", "HELD"]
        : ["HELD"];
  for (const next of path) {
    assertTransition(PAYMENT_TRANSITIONS, current, next);
    current = next;
  }

  const booking = await app.prisma.booking.findUniqueOrThrow({ where: { id: intent.bookingId } });
  const snapshot = booking.pricingSnapshotJson as Snapshot;

  await app.prisma.$transaction([
    app.prisma.paymentIntent.update({
      where: { id: intent.id },
      data: { status: current, providerRef: payload.providerRef ?? intent.providerRef },
    }),
    app.prisma.escrowLedgerEntry.createMany({
      data: [
        {
          bookingId: booking.id,
          paymentIntentId: intent.id,
          entryType: "CUSTOMER_CHARGE",
          direction: "CREDIT",
          amountMinor: booking.customerTotalMinor,
          currencyCode: booking.currencyCode,
          description: "Customer payment received into escrow",
          actorUserId: null,
        },
        ...(booking.depositMinor > 0n
          ? [
              {
                bookingId: booking.id,
                paymentIntentId: intent.id,
                entryType: "DEPOSIT" as const,
                direction: "CREDIT" as const,
                amountMinor: booking.depositMinor,
                currencyCode: booking.currencyCode,
                description: "Security deposit component",
              },
            ]
          : []),
      ],
    }),
  ]);

  if (booking.status === "AWAITING_PAYMENT") {
    await transitionBooking(app, null, booking.id, "PAID", { reason: "payment captured" });
  }

  // Forced PDI (brief §4): when policy (or the customer's quote) requires a
  // pre-delivery inspection, raise the PDI order and move the booking into
  // PDI_PENDING the moment it is paid — the inspection must exist, not merely
  // be flagged. Idempotent, so a replayed webhook cannot create a second one.
  await ensureRequiredPdi(app, booking.id, { reason: "policy requires a pre-delivery inspection" });

  await issueInvoice(app, booking.id);
  await createPayoutsForBooking(app, booking.id);

  // Internal ledger (additive, idempotent): record the economic meaning of the
  // confirmed customer payment and the platform fee. Never a second source of
  // truth for booking state.
  await safePostLedger(app, {
    transactionType: "PAYMENT_CONFIRMED",
    description: `Customer payment confirmed for ${booking.reference}`,
    source: "PAYMENT_PROVIDER",
    idempotencyKey: `payment-confirmed:${intent.id}`,
    externalReference: intent.providerRef ?? intent.reference,
    bookingId: booking.id,
    currencyCode: booking.currencyCode,
    legs: [
      { accountCode: "1100", direction: "DEBIT", amountMinor: booking.customerTotalMinor, entryType: "PAYMENT_CONFIRMED", paymentId: intent.id },
      { accountCode: "1000", direction: "CREDIT", amountMinor: booking.customerTotalMinor, entryType: "PAYMENT_CONFIRMED", paymentId: intent.id },
    ],
  });
  const platformFeeMinor = booking.customerTotalMinor - booking.subtotalMinor;
  if (platformFeeMinor > 0n) {
    await safePostLedger(app, {
      transactionType: "GROUNDLINE_FEE",
      description: `Groundline platform fee for ${booking.reference}`,
      source: "SYSTEM",
      idempotencyKey: `groundline-fee:${intent.id}`,
      bookingId: booking.id,
      currencyCode: booking.currencyCode,
      legs: [
        { accountCode: "1000", direction: "DEBIT", amountMinor: platformFeeMinor, entryType: "GROUNDLINE_FEE" },
        { accountCode: "4000", direction: "CREDIT", amountMinor: platformFeeMinor, entryType: "GROUNDLINE_FEE" },
      ],
    });
  }

  await app.audit.record({
    action: "payment.captured",
    entityType: "PaymentIntent",
    entityId: intent.id,
    after: { amountMinor: booking.customerTotalMinor.toString(), reference: intent.reference },
    sourceChannel: "API",
  });
  await app.track.event({ event: "booking_paid", cityId: booking.cityId, properties: { bookingId: booking.id, amountMinor: booking.customerTotalMinor.toString() } });

  void snapshot;
  return { alreadyApplied: false, intentId: intent.id };
}

export async function issueInvoice(app: FastifyInstance, bookingId: string) {
  const existing = await app.prisma.invoice.findFirst({ where: { bookingId } });
  if (existing) return existing;

  const booking = await app.prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
  const snapshot = booking.pricingSnapshotJson as Snapshot;
  const year = new Date().getFullYear();
  const count = await app.prisma.invoice.count({ where: { number: { startsWith: `INV-${year}-` } } });

  return app.prisma.invoice.create({
    data: {
      bookingId,
      number: invoiceNumber(count + 1, year),
      status: "ISSUED",
      currencyCode: booking.currencyCode,
      subtotalMinor: booking.subtotalMinor,
      feeMinor: booking.customerTotalMinor - booking.subtotalMinor,
      totalMinor: booking.customerTotalMinor,
      lineItemsJson: (snapshot.lines ?? []) as unknown as DbPrisma.InputJsonValue,
      dueAt: booking.startAt,
    },
  });
}

/**
 * Raise the payout obligations (PENDING) from the booking's pricing snapshot.
 * Funds are only released later, against evidence and oversight (brief §5.7).
 */
export async function createPayoutsForBooking(app: FastifyInstance, bookingId: string) {
  const existing = await app.prisma.payout.count({ where: { bookingId } });
  if (existing > 0) return;

  const booking = await app.prisma.booking.findUniqueOrThrow({
    where: { id: bookingId },
    include: { machine: { include: { supplierProfile: true } } },
  });
  const s = booking.pricingSnapshotJson as Snapshot;

  const rows: DbPrisma.PayoutCreateManyInput[] = [];
  const push = (payeeType: "SUPPLIER" | "OPERATOR" | "LOWBED" | "TECHNICIAN", amount: string | undefined, refId: string | null) => {
    const amountMinor = BigInt(amount ?? "0");
    if (amountMinor <= 0n) return;
    rows.push({
      bookingId,
      supplierProfileId: payeeType === "SUPPLIER" ? booking.machine.supplierProfile.id : null,
      payeeType,
      payeeRefId: refId,
      amountMinor,
      currencyCode: booking.currencyCode,
      status: "PENDING",
    });
  };
  push("SUPPLIER", s.supplierPayoutMinor, booking.machine.supplierProfile.id);
  push("OPERATOR", s.operatorPayoutMinor, booking.operatorProfileId);
  push("LOWBED", s.lowbedPayoutMinor, booking.lowbedVehicleId);
  push("TECHNICIAN", s.pdiPayoutMinor, booking.technicianProfileId);

  if (rows.length > 0) await app.prisma.payout.createMany({ data: rows });
}

/**
 * The amount (minor units) at or above which a payout release or refund needs a
 * second, different approver (Workstream F). Read from env at call time.
 */
export function financeApprovalThresholdMinor(): bigint {
  return BigInt(env.FINANCE_APPROVAL_THRESHOLD_MINOR);
}

/**
 * Gather the booking facts the release policy needs and evaluate them
 * (pilot hardening, Part 4 #6). Shared by enforcement (`releasePayout`) and the
 * finance workstation so the operator sees exactly what would block a release.
 */
export async function loadPayoutReleaseState(
  app: FastifyInstance,
  bookingId: string,
): Promise<PayoutReleaseState> {
  const booking = await app.prisma.booking.findUnique({
    where: { id: bookingId },
    select: { id: true, reference: true, status: true, pdiRequired: true },
  });
  if (!booking) {
    return { releasable: false, code: "PAYOUT_BOOKING_MISSING", reason: "The booking for this payout no longer exists" };
  }

  const [pdi, incident, dispute, recon] = await Promise.all([
    booking.pdiRequired
      ? app.prisma.pDIOrder.findFirst({
          where: { bookingId: booking.id },
          orderBy: { createdAt: "desc" },
          select: { status: true },
        })
      : Promise.resolve(null),
    app.prisma.breakdownIncident.findFirst({
      where: { bookingId: booking.id, status: { in: ["OPEN", "INVESTIGATING"] } },
      select: { id: true },
    }),
    app.prisma.disputeCase.findFirst({
      where: { bookingId: booking.id, status: { in: ["OPEN", "UNDER_REVIEW", "ESCALATED"] } },
      select: { id: true },
    }),
    reconciliationFindings(app),
  ]);

  return payoutReleaseState({
    bookingReference: booking.reference,
    bookingStatus: booking.status,
    pdiRequired: booking.pdiRequired,
    latestPdiStatus: pdi?.status ?? null,
    hasOpenIncident: Boolean(incident),
    hasOpenDispute: Boolean(dispute),
    hasReconciliationFinding: recon.findings.some((f) => f.bookingId === booking.id),
  });
}

/**
 * Release a pending payout to its payee. Amounts at or above the approval
 * threshold require a second, different user to approve first (dual control);
 * smaller amounts are single-control. Manual action always carries a reason.
 */
export async function releasePayout(app: FastifyInstance, auth: AuthContext, payoutId: string, reason?: string) {
  const payout = await app.prisma.payout.findUnique({ where: { id: payoutId } });
  if (!payout) throw notFound("Payout not found");
  if (payout.status === "PAID") return payout;
  if (payout.status !== "PENDING" && payout.status !== "APPROVED") {
    throw conflict(`Payout is ${payout.status} and cannot be released`);
  }

  // State guard (pilot hardening, Part 4 #6): a payout may only leave escrow when
  // the booking, PDI, dispatch, dispute, incident and reconciliation states
  // satisfy the approved release policy. Enforced here on the server so the web
  // UI cannot be the only thing standing between escrow and an unsafe release.
  const releaseState = await loadPayoutReleaseState(app, payout.bookingId);
  if (!releaseState.releasable) {
    throw conflict(releaseState.reason ?? "This payout is not releasable", {
      code: releaseState.code ?? undefined,
    });
  }

  if (payout.amountMinor >= financeApprovalThresholdMinor()) {
    // Record who is asking, then require a different user's approval.
    if (!payout.requestedById) {
      await app.prisma.payout.update({ where: { id: payout.id }, data: { requestedById: auth.userId } });
    }
    const requester = payout.requestedById ?? auth.userId;
    if (!payout.approvedById) {
      throw conflict(
        `Payout of ${payout.currencyCode} ${payout.amountMinor.toString()} exceeds the approval threshold and must be approved by a second finance approver`,
      );
    }
    if (payout.approvedById === requester) {
      throw conflict("Payout was approved by the same user who requested it; a second approver is required");
    }
  }

  const updated = await app.prisma.payout.update({
    where: { id: payoutId },
    data: {
      status: "PAID",
      requestedById: payout.requestedById ?? auth.userId,
      approvedById: payout.approvedById ?? auth.userId,
      approvedAt: payout.approvedAt ?? new Date(),
      paidAt: new Date(),
      notes: reason ?? payout.notes,
    },
  });

  await postLedger(app, [
    {
      bookingId: payout.bookingId,
      entryType: "PAYOUT",
      direction: "DEBIT",
      amountMinor: payout.amountMinor,
      currencyCode: payout.currencyCode,
      description: `Payout released to ${payout.payeeType}`,
      actorUserId: auth.userId,
      metadata: { payoutId: payout.id, payeeRefId: payout.payeeRefId },
    },
  ]);

  // Internal ledger: settle the payable out of settlement clearing (idempotent).
  await safePostLedger(app, {
    transactionType: "PAYOUT_COMPLETED",
    description: `Payout released to ${payout.payeeType}`,
    source: "SYSTEM",
    idempotencyKey: `payout-completed:${payout.id}`,
    bookingId: payout.bookingId,
    actorUserId: auth.userId,
    currencyCode: payout.currencyCode,
    legs: [
      {
        accountCode: payableAccountForPayee(payout.payeeType),
        direction: "DEBIT",
        amountMinor: payout.amountMinor,
        entryType: "PAYOUT_COMPLETED",
        payoutId: payout.id,
        ownerType: payout.payeeType,
        ownerId: payout.payeeRefId,
      },
      { accountCode: "1100", direction: "CREDIT", amountMinor: payout.amountMinor, entryType: "PAYOUT_COMPLETED", payoutId: payout.id },
    ],
  });

  await app.audit.record({
    actorUserId: auth.userId,
    action: "payout.released",
    entityType: "Payout",
    entityId: payout.id,
    before: { status: payout.status },
    after: { status: "PAID", amountMinor: payout.amountMinor.toString() },
    reason,
  });

  return updated;
}

/** Second-approver sign-off for a payout above the threshold (Workstream F). */
export async function approvePayout(app: FastifyInstance, auth: AuthContext, payoutId: string) {
  const payout = await app.prisma.payout.findUnique({ where: { id: payoutId } });
  if (!payout) throw notFound("Payout not found");
  if (payout.status === "PAID") throw conflict("Payout is already paid");
  if (payout.approvedById) return payout; // idempotent
  if (payout.requestedById && payout.requestedById === auth.userId) {
    throw forbidden("You cannot approve a payout you requested; a second approver is required");
  }

  const updated = await app.prisma.payout.update({
    where: { id: payout.id },
    data: { status: "APPROVED", approvedById: auth.userId, approvedAt: new Date() },
  });

  await app.audit.record({
    actorUserId: auth.userId,
    action: "payout.approved",
    entityType: "Payout",
    entityId: payout.id,
    before: { status: payout.status },
    after: { status: "APPROVED", amountMinor: payout.amountMinor.toString() },
  });

  return updated;
}

export async function createRefund(
  app: FastifyInstance,
  auth: AuthContext,
  bookingId: string,
  amountMinor: bigint,
  reason: string,
) {
  const booking = await app.prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking) throw notFound("Booking not found");
  if (amountMinor <= 0n) throw badRequest("Refund amount must be positive");

  const held = await ledgerBalanceMinor(app, bookingId);
  if (amountMinor > held) throw conflict("Refund exceeds the escrow balance held for this booking");

  const refund = await app.prisma.refund.create({
    data: {
      bookingId,
      amountMinor,
      currencyCode: booking.currencyCode,
      status: "PENDING",
      reason,
      requestedById: auth.userId,
    },
  });

  await app.audit.record({
    actorUserId: auth.userId,
    action: "refund.requested",
    entityType: "Refund",
    entityId: refund.id,
    after: { amountMinor: amountMinor.toString(), reason },
  });

  return refund;
}

/** Second-approver sign-off for a refund above the threshold (Workstream F). */
export async function approveRefund(app: FastifyInstance, auth: AuthContext, refundId: string) {
  const refund = await app.prisma.refund.findUnique({ where: { id: refundId } });
  if (!refund) throw notFound("Refund not found");
  if (refund.status === "PAID") throw conflict("Refund is already processed");
  if (refund.approvedById) return refund; // idempotent
  if (refund.requestedById && refund.requestedById === auth.userId) {
    throw forbidden("You cannot approve a refund you requested; a second approver is required");
  }

  const updated = await app.prisma.refund.update({
    where: { id: refund.id },
    data: { status: "APPROVED", approvedById: auth.userId, approvedAt: new Date() },
  });

  await app.audit.record({
    actorUserId: auth.userId,
    action: "refund.approved",
    entityType: "Refund",
    entityId: refund.id,
    before: { status: refund.status },
    after: { status: "APPROVED", amountMinor: refund.amountMinor.toString() },
  });

  return updated;
}

/**
 * Approve and process a refund through the payment provider. Refunds at or above
 * the approval threshold require a second, different approver first (Workstream F).
 */
export async function processRefund(app: FastifyInstance, auth: AuthContext, refundId: string) {
  const refund = await app.prisma.refund.findUnique({ where: { id: refundId } });
  if (!refund) throw notFound("Refund not found");
  if (refund.status === "PAID") return refund;

  if (refund.amountMinor >= financeApprovalThresholdMinor()) {
    if (!refund.approvedById) {
      throw conflict(
        `Refund of ${refund.currencyCode} ${refund.amountMinor.toString()} exceeds the approval threshold and must be approved by a second finance approver`,
      );
    }
    if (refund.approvedById === refund.requestedById) {
      throw conflict("Refund was approved by the same user who requested it; a second approver is required");
    }
  }

  const booking = await app.prisma.booking.findUniqueOrThrow({ where: { id: refund.bookingId } });
  const intent = await app.prisma.paymentIntent.findFirst({
    where: { bookingId: booking.id, status: { in: ["HELD", "PARTIALLY_RELEASED", "CAPTURED"] } },
    orderBy: { createdAt: "desc" },
  });

  const provider = getPaymentProvider();
  const result = intent
    ? await provider.refund({ reference: intent.providerRef ?? intent.reference, amountMinor: Number(refund.amountMinor) })
    : { status: "success" as const, providerRef: undefined };

  if (result.status !== "success") {
    await app.prisma.refund.update({ where: { id: refundId }, data: { status: "FAILED" } });
    throw conflict(`Refund failed at provider: ${result.error ?? "unknown"}`);
  }

  await app.prisma.refund.update({
    where: { id: refundId },
    data: { status: "PAID", approvedById: auth.userId, approvedAt: new Date(), processedAt: new Date(), providerRef: result.providerRef },
  });

  await postLedger(app, [
    {
      bookingId: booking.id,
      paymentIntentId: intent?.id ?? null,
      entryType: "REFUND",
      direction: "DEBIT",
      amountMinor: refund.amountMinor,
      currencyCode: refund.currencyCode,
      description: `Refund processed: ${refund.reason ?? ""}`.trim(),
      actorUserId: auth.userId,
      metadata: { refundId: refund.id },
    },
  ]);

  // Internal ledger: settle the refund liability out of settlement clearing.
  await safePostLedger(app, {
    transactionType: "REFUND_COMPLETED",
    description: `Refund processed for ${booking.reference}`,
    source: "SYSTEM",
    idempotencyKey: `refund-completed:${refund.id}`,
    bookingId: booking.id,
    actorUserId: auth.userId,
    currencyCode: refund.currencyCode,
    legs: [
      { accountCode: "2100", direction: "DEBIT", amountMinor: refund.amountMinor, entryType: "REFUND_COMPLETED", refundId: refund.id },
      { accountCode: "1100", direction: "CREDIT", amountMinor: refund.amountMinor, entryType: "REFUND_COMPLETED", refundId: refund.id },
    ],
  });

  if (intent && intent.status === "HELD") {
    await app.prisma.paymentIntent.update({ where: { id: intent.id }, data: { status: "REFUNDED" } });
  }
  if (!["REFUNDED", "COMPLETED", "CANCELLED"].includes(booking.status)) {
    await transitionBooking(app, { ...auth, isPlatformStaff: true }, booking.id, "REFUNDED", { reason: refund.reason ?? "refunded", override: true });
  }

  await app.audit.record({
    actorUserId: auth.userId,
    action: "refund.processed",
    entityType: "Refund",
    entityId: refund.id,
    after: { amountMinor: refund.amountMinor.toString(), providerRef: result.providerRef },
  });

  return app.prisma.refund.findUniqueOrThrow({ where: { id: refundId } });
}

export async function listLedger(app: FastifyInstance, bookingId: string) {
  return app.prisma.escrowLedgerEntry.findMany({ where: { bookingId }, orderBy: { occurredAt: "asc" } });
}
