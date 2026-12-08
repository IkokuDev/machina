import type { FastifyInstance } from "fastify";
import { badRequest, conflict, notFound } from "@abuja/shared";
import {
  ageingBucket,
  matchReconciliationItem,
  type ReconCandidate,
  type ReconMatchResult,
  type ReconRecord,
  type ReconciliationSourceType,
} from "@abuja/shared";
import type { Prisma } from "@abuja/db";
import type { AuthContext } from "../../plugins/auth.js";
import { env } from "../../env.js";

/**
 * Reconciliation records and deterministic matching.
 *
 * Ingests external/internal statement lines (synthetic fixtures in Presentation
 * Mode) and matches them against the platform's own records using a documented,
 * explainable rule order. Ambiguous matches are escalated to exception review;
 * a resolved item is retained forever (status change + immutable history).
 */

export interface ImportRecordInput {
  externalReference?: string | null;
  internalReference?: string | null;
  bookingId?: string | null;
  paymentId?: string | null;
  payoutId?: string | null;
  refundId?: string | null;
  amountMinor?: string | null;
  currency?: string | null;
  transactionDate?: string | null;
}

export interface ImportInput {
  sourceType: ReconciliationSourceType;
  batchLabel?: string;
  dateWindowDays?: number;
  records: ImportRecordInput[];
}

export interface ImportResult {
  batch: string;
  imported: number;
  matched: number;
  exceptions: number;
  unmatched: number;
}

const MATCH_WINDOW_DAYS = 3;

function toDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Project the platform's own records into a uniform candidate list for matching.
 * Each internal record is prefixed by kind so the match explanation is legible.
 */
async function loadInternalRecords(app: FastifyInstance, bookingId?: string | null): Promise<ReconRecord[]> {
  const where = bookingId ? { bookingId } : {};
  const [ledger, intents, payouts, refunds] = await Promise.all([
    app.prisma.ledgerTransaction.findMany({
      where: { status: "POSTED", ...where },
      include: { entries: true },
      take: 500,
      orderBy: { occurredAt: "desc" },
    }),
    app.prisma.paymentIntent.findMany({ where, take: 500, orderBy: { createdAt: "desc" } }),
    app.prisma.payout.findMany({ where, take: 500, orderBy: { createdAt: "desc" } }),
    app.prisma.refund.findMany({ where, take: 500, orderBy: { createdAt: "desc" } }),
  ]);

  const records: ReconRecord[] = [];
  for (const t of ledger) {
    const debit = t.entries.filter((e) => e.direction === "DEBIT").reduce((a, e) => a + e.amountMinor, 0n);
    records.push({
      id: `ledger:${t.id}`,
      kind: "INTERNAL_LEDGER",
      externalReference: t.externalReference,
      internalReference: t.id,
      bookingId: t.bookingId,
      amountMinor: debit,
      currency: t.entries[0]?.currencyCode ?? "NGN",
      transactionDate: t.occurredAt,
    });
  }
  for (const p of intents) {
    records.push({
      id: `payment:${p.id}`,
      kind: "PAYMENT_PROVIDER",
      externalReference: p.providerRef,
      internalReference: p.reference,
      bookingId: p.bookingId,
      amountMinor: p.amountMinor,
      currency: p.currencyCode,
      transactionDate: p.createdAt,
    });
  }
  for (const p of payouts) {
    records.push({
      id: `payout:${p.id}`,
      kind: "PAYOUT_PROVIDER",
      externalReference: p.reference ?? null,
      internalReference: p.id,
      bookingId: p.bookingId,
      amountMinor: p.amountMinor,
      currency: p.currencyCode,
      transactionDate: p.paidAt ?? p.createdAt,
    });
  }
  for (const r of refunds) {
    records.push({
      id: `refund:${r.id}`,
      kind: "REFUND_PROVIDER",
      externalReference: r.providerRef ?? null,
      internalReference: r.id,
      bookingId: r.bookingId,
      amountMinor: r.amountMinor,
      currency: r.currencyCode,
      transactionDate: r.processedAt ?? r.createdAt,
    });
  }
  return records;
}

function classify(result: ReconMatchResult): { status: "MATCHED" | "UNMATCHED" | "EXCEPTION"; exceptionType?: string } {
  if (result.status === "MATCHED") return { status: "MATCHED" };
  if (result.status === "EXCEPTION") return { status: "EXCEPTION", exceptionType: "AMBIGUOUS_MATCH" };
  return { status: "UNMATCHED" };
}

export async function importReconciliationItems(
  app: FastifyInstance,
  auth: AuthContext,
  input: ImportInput,
): Promise<ImportResult> {
  if (input.records.length === 0) throw badRequest("No reconciliation records supplied");
  if (input.records.length > 1000) throw badRequest("Too many records in a single import (max 1000)");

  const batch = `import-${Date.now().toString(36)}`;
  const dateWindowDays = input.dateWindowDays ?? MATCH_WINDOW_DAYS;
  let matched = 0;
  let exceptions = 0;
  let unmatched = 0;

  for (const raw of input.records) {
    const candidate: ReconCandidate = {
      externalReference: raw.externalReference ?? null,
      internalReference: raw.internalReference ?? null,
      bookingId: raw.bookingId ?? null,
      amountMinor: raw.amountMinor != null ? BigInt(raw.amountMinor) : null,
      currency: raw.currency ?? null,
      transactionDate: toDate(raw.transactionDate),
    };

    const internal = await loadInternalRecords(app, candidate.bookingId ?? undefined);
    const result = matchReconciliationItem(candidate, internal, { dateWindowDays });
    const cls = classify(result);
    if (cls.status === "MATCHED") matched += 1;
    else if (cls.status === "EXCEPTION") exceptions += 1;
    else unmatched += 1;

    const item = await app.prisma.reconciliationItem.create({
      data: {
        sourceType: input.sourceType as never,
        externalReference: candidate.externalReference ?? null,
        internalReference: candidate.internalReference ?? null,
        bookingId: candidate.bookingId ?? null,
        paymentId: raw.paymentId ?? null,
        payoutId: raw.payoutId ?? null,
        refundId: raw.refundId ?? null,
        amountMinor: candidate.amountMinor ?? null,
        currencyCode: candidate.currency ?? null,
        transactionDate: candidate.transactionDate ?? null,
        status: cls.status as never,
        exceptionType: (cls.exceptionType ?? null) as never,
        ageingBucket: candidate.transactionDate ? ageingBucket(0) : null,
        importBatch: batch,
        synthetic: true,
        rawMetadataJson: {
          explanation: result.explanation,
          rule: result.rule,
          matchedInternalId: result.matchedRecordId,
          suggestion: result.suggestion,
        } as Prisma.InputJsonValue,
        events: {
          create: {
            eventType: "IMPORTED",
            actorUserId: auth.userId,
            toStatus: cls.status,
            reason: result.explanation,
          },
        },
      },
    });

    if (result.status === "MATCHED") {
      await app.prisma.reconciliationItemEvent.create({
        data: {
          itemId: item.id,
          eventType: "MATCHED",
          actorUserId: auth.userId,
          fromStatus: "UNMATCHED",
          toStatus: "MATCHED",
          reason: result.explanation,
        },
      });
    }
  }

  await app.audit.record({
    actorUserId: auth.userId,
    action: "reconciliation.imported",
    resourceType: "ReconciliationBatch",
    resourceId: batch,
    source: "ADMIN_UI",
    after: { sourceType: input.sourceType, imported: input.records.length, matched, exceptions, unmatched },
  });

  return { batch, imported: input.records.length, matched, exceptions, unmatched };
}

/**
 * Synthetic fixture records for Presentation Mode. They are clearly labelled and
 * never contain realistic production credentials or real bank details.
 */
export function syntheticReconciliationFixtures(bookingReference?: string): ImportRecordInput[] {
  const stamp = new Date().toISOString();
  return [
    {
      externalReference: `SYNTH-PAY-${bookingReference ?? "DEMO-0001"}`,
      amountMinor: "125000000",
      currency: "NGN",
      transactionDate: stamp,
    },
    { externalReference: "SYNTH-PAY-UNMATCHED-1", amountMinor: "4500000", currency: "NGN", transactionDate: stamp },
    { amountMinor: "125000000", currency: "NGN", transactionDate: stamp },
  ];
}

export async function listReconciliationItems(
  app: FastifyInstance,
  opts: {
    status?: string;
    sourceType?: string;
    assignedToUserId?: string;
    bookingId?: string;
    minAmountMinor?: bigint;
    limit: number;
    cursor?: string;
  },
) {
  return app.prisma.reconciliationItem.findMany({
    where: {
      ...(opts.status ? { status: opts.status as never } : {}),
      ...(opts.sourceType ? { sourceType: opts.sourceType as never } : {}),
      ...(opts.assignedToUserId ? { assignedToUserId: opts.assignedToUserId } : {}),
      ...(opts.bookingId ? { bookingId: opts.bookingId } : {}),
      ...(opts.minAmountMinor != null ? { amountMinor: { gte: opts.minAmountMinor } } : {}),
    },
    orderBy: [{ transactionDate: "desc" }, { id: "desc" }],
    take: opts.limit + 1,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
  });
}

export async function getReconciliationItem(app: FastifyInstance, id: string) {
  const item = await app.prisma.reconciliationItem.findUnique({ where: { id }, include: { events: { orderBy: { occurredAt: "asc" } } } });
  if (!item) throw notFound("Reconciliation item not found");
  return item;
}

async function transition(
  app: FastifyInstance,
  auth: AuthContext,
  id: string,
  eventType: string,
  toStatus: string,
  reason: string,
  extra: { assignedToUserId?: string | null; ledgerTransactionId?: string | null } = {},
) {
  const item = await app.prisma.reconciliationItem.findUnique({ where: { id } });
  if (!item) throw notFound("Reconciliation item not found");
  const updated = await app.prisma.reconciliationItem.update({
    where: { id: item.id },
    data: {
      ...(toStatus ? { status: toStatus as never } : {}),
      ...(extra.assignedToUserId !== undefined ? { assignedToUserId: extra.assignedToUserId } : {}),
      ...(extra.ledgerTransactionId !== undefined ? { ledgerTransactionId: extra.ledgerTransactionId } : {}),
      ...(toStatus === "RESOLVED" || toStatus === "WAIVED"
        ? { resolutionReason: reason, resolvedById: auth.userId, resolvedAt: new Date() }
        : {}),
      events: {
        create: { eventType, actorUserId: auth.userId, fromStatus: item.status, toStatus, reason, detailJson: extra.ledgerTransactionId ? { ledgerTransactionId: extra.ledgerTransactionId } : undefined },
      },
    },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    action: `reconciliation.item_${eventType.toLowerCase()}`,
    resourceType: "ReconciliationItem",
    resourceId: item.id,
    source: "ADMIN_UI",
    before: { status: item.status, assignedToUserId: item.assignedToUserId },
    after: { status: toStatus, reason },
  });
  return updated;
}

export function assignItem(app: FastifyInstance, auth: AuthContext, id: string, userId: string | null) {
  return transition(app, auth, id, "ASSIGNED", "", `assigned to ${userId ?? "nobody"}`, { assignedToUserId: userId });
}

export function addNote(app: FastifyInstance, auth: AuthContext, id: string, note: string) {
  return transition(app, auth, id, "NOTE", "", note);
}

export async function resolveItem(
  app: FastifyInstance,
  auth: AuthContext,
  id: string,
  reason: string,
  ledgerTransactionId?: string | null,
) {
  const item = await app.prisma.reconciliationItem.findUnique({ where: { id } });
  if (!item) throw notFound("Reconciliation item not found");
  if (item.status === "RESOLVED" || item.status === "WAIVED") throw conflict(`Item is already ${item.status}`);
  return transition(app, auth, id, "RESOLVED", "RESOLVED", reason, { ledgerTransactionId: ledgerTransactionId ?? null });
}

export async function waiveItem(app: FastifyInstance, auth: AuthContext, id: string, reason: string) {
  const item = await app.prisma.reconciliationItem.findUnique({ where: { id } });
  if (!item) throw notFound("Reconciliation item not found");
  if (item.status === "WAIVED") throw conflict("Item is already waived");
  return transition(app, auth, id, "WAIVED", "WAIVED", reason);
}

export interface ReconciliationDashboard {
  totals: { byStatus: { status: string; count: number }[]; total: number };
  unmatchedByCurrency: { currency: string; amountMinor: bigint; count: number }[];
  ageing: { bucket: string; count: number }[];
  assignedToMe: number;
  highValueExceptions: number;
  bySource: { sourceType: string; count: number }[];
  recentResolutions: { id: string; status: string; resolutionReason: string | null; resolvedAt: Date | null }[];
  suspenseBalanceMinor: bigint;
  lastImportAt: Date | null;
}

export async function reconciliationDashboard(app: FastifyInstance, auth: AuthContext): Promise<ReconciliationDashboard> {
  const [byStatus, unmatched, byAgeing, assignedToMe, bySource, recent, lastImport, suspense] = await Promise.all([
    app.prisma.reconciliationItem.groupBy({ by: ["status"], _count: { _all: true } }),
    app.prisma.reconciliationItem.groupBy({ by: ["currencyCode"], where: { status: "UNMATCHED" }, _sum: { amountMinor: true }, _count: { _all: true } }),
    app.prisma.reconciliationItem.groupBy({ by: ["ageingBucket"], _count: { _all: true } }),
    app.prisma.reconciliationItem.count({ where: { assignedToUserId: auth.userId, status: { in: ["UNMATCHED", "EXCEPTION", "PARTIAL"] as never } } }),
    app.prisma.reconciliationItem.groupBy({ by: ["sourceType"], _count: { _all: true } }),
    app.prisma.reconciliationItem.findMany({
      where: { status: { in: ["RESOLVED", "WAIVED"] as never } },
      orderBy: { resolvedAt: "desc" },
      take: 10,
      select: { id: true, status: true, resolutionReason: true, resolvedAt: true },
    }),
    app.prisma.reconciliationItem.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    app.prisma.ledgerEntry.aggregate({ where: { accountCode: "9000" }, _sum: { amountMinor: true } }),
  ]);

  const highValueThreshold = BigInt(env.RECONCILIATION_HIGH_VALUE_MINOR);
  const highValueExceptions = await app.prisma.reconciliationItem.count({
    where: { status: { in: ["EXCEPTION", "UNMATCHED"] as never }, amountMinor: { gte: highValueThreshold } },
  });

  const total = byStatus.reduce((a, s) => a + s._count._all, 0);
  return {
    totals: { byStatus: byStatus.map((s) => ({ status: s.status, count: s._count._all })), total },
    unmatchedByCurrency: unmatched.map((u) => ({ currency: u.currencyCode ?? "UNKNOWN", amountMinor: u._sum.amountMinor ?? 0n, count: u._count._all })),
    ageing: byAgeing.map((a) => ({ bucket: a.ageingBucket ?? "CURRENT", count: a._count._all })),
    assignedToMe,
    highValueExceptions,
    bySource: bySource.map((s) => ({ sourceType: s.sourceType, count: s._count._all })),
    recentResolutions: recent,
    suspenseBalanceMinor: suspense._sum.amountMinor ?? 0n,
    lastImportAt: lastImport?.createdAt ?? null,
  };
}
