import type { FastifyInstance } from "fastify";
import type { Prisma as DbPrisma } from "@abuja/db";

/**
 * Reporting & dashboards (Phase 7). Every number here is derived from booking
 * and ledger records — nothing is cached or estimated — so finance and
 * operations can trace each figure back to its source (brief §7 goal).
 */

export interface ReportRange {
  from?: Date;
  to?: Date;
}

const ACTIVE_REVENUE_STATUSES = [
  "PAID",
  "PDI_PENDING",
  "DISPATCH_READY",
  "IN_TRANSIT",
  "DELIVERED",
  "ACTIVE",
  "COMPLETION_PENDING",
  "COMPLETED",
] as const;

function rangeWhere(range: ReportRange) {
  if (!range.from && !range.to) return undefined;
  return {
    ...(range.from ? { gte: range.from } : {}),
    ...(range.to ? { lte: range.to } : {}),
  };
}

/** Fulfilment: where bookings are in their lifecycle and how healthy the flow is. */
export async function fulfilmentDashboard(app: FastifyInstance, range: ReportRange) {
  const createdAt = rangeWhere(range);
  const [byStatus, total, overdueMilestones, pdiOrders] = await Promise.all([
    app.prisma.booking.groupBy({
      by: ["status"],
      _count: { _all: true },
      where: { ...(createdAt ? { createdAt } : {}) },
    }),
    app.prisma.booking.count({ where: createdAt ? { createdAt } : undefined }),
    app.prisma.bookingMilestone.count({
      where: { status: { in: ["PENDING", "IN_PROGRESS"] }, dueAt: { lt: new Date() } },
    }),
    app.prisma.pDIOrder.findMany({ select: { status: true } }),
  ]);

  const completed = byStatus.find((s) => s.status === "COMPLETED")?._count._all ?? 0;
  const cancelled = byStatus.find((s) => s.status === "CANCELLED")?._count._all ?? 0;
  const pdiPassed = pdiOrders.filter((o) => o.status === "PASSED").length;
  const pdiFailed = pdiOrders.filter((o) => o.status === "FAILED").length;
  const pdiTotal = pdiPassed + pdiFailed;

  return {
    totalBookings: total,
    byStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
    completionRatePct: total > 0 ? round((completed / total) * 100) : 0,
    cancellationRatePct: total > 0 ? round((cancelled / total) * 100) : 0,
    overdueMilestones,
    pdiPassRatePct: pdiTotal > 0 ? round((pdiPassed / pdiTotal) * 100) : null,
  };
}

/** Finance: GMV, take rate, escrow position, payouts and refunds. */
export async function financeDashboard(app: FastifyInstance, range: ReportRange) {
  const paidAt = rangeWhere(range);
  const revenueWhere: DbPrisma.BookingWhereInput = {
    status: { in: [...ACTIVE_REVENUE_STATUSES] },
    ...(paidAt ? { paidAt } : {}),
  };

  const [gmv, platformFees, ledgers, payouts, refunds] = await Promise.all([
    app.prisma.booking.aggregate({ where: revenueWhere, _sum: { customerTotalMinor: true }, _count: { _all: true } }),
    app.prisma.booking.aggregate({ where: revenueWhere, _sum: { platformFeeMinor: true } }),
    app.prisma.escrowLedgerEntry.groupBy({
      by: ["direction"],
      _sum: { amountMinor: true },
      where: paidAt ? { occurredAt: paidAt } : undefined,
    }),
    app.prisma.payout.groupBy({ by: ["status"], _sum: { amountMinor: true }, _count: { _all: true } }),
    app.prisma.refund.groupBy({ by: ["status"], _sum: { amountMinor: true }, _count: { _all: true } }),
  ]);

  const credits = ledgers.find((l) => l.direction === "CREDIT")?._sum.amountMinor ?? 0n;
  const debits = ledgers.find((l) => l.direction === "DEBIT")?._sum.amountMinor ?? 0n;
  const gmvMinor = gmv._sum.customerTotalMinor ?? 0n;
  const takeMinor = platformFees._sum.platformFeeMinor ?? 0n;

  return {
    bookingCount: gmv._count._all,
    gmvMinor,
    platformTakeMinor: takeMinor,
    netTakeRatePct: gmvMinor > 0n ? round(Number((takeMinor * 10000n) / gmvMinor) / 100) : 0,
    escrow: {
      creditedMinor: credits,
      releasedMinor: debits,
      heldMinor: credits - debits,
    },
    payouts: payouts.map((p) => ({ status: p.status, count: p._count._all, amountMinor: p._sum.amountMinor ?? 0n })),
    refunds: refunds.map((r) => ({ status: r.status, count: r._count._all, amountMinor: r._sum.amountMinor ?? 0n })),
  };
}

/** Operations: live field activity — check-ins, breakdowns and open disputes. */
export async function operationsDashboard(app: FastifyInstance, range: ReportRange) {
  const occurredOn = rangeWhere(range);
  const [checkIns, incidents, disputes, pdiPending] = await Promise.all([
    app.prisma.dailyCheckIn.groupBy({
      by: ["status"],
      _count: { _all: true },
      where: occurredOn ? { occurredOn } : undefined,
    }),
    app.prisma.breakdownIncident.groupBy({ by: ["status"], _count: { _all: true } }),
    app.prisma.disputeCase.groupBy({ by: ["status"], _count: { _all: true } }),
    app.prisma.pDIOrder.count({ where: { status: { in: ["SCHEDULED", "IN_PROGRESS"] } } }),
  ]);

  return {
    checkIns: Object.fromEntries(checkIns.map((c) => [c.status, c._count._all])),
    incidents: Object.fromEntries(incidents.map((i) => [i.status, i._count._all])),
    disputes: Object.fromEntries(disputes.map((d) => [d.status, d._count._all])),
    pdiPending,
  };
}

/** Per-supplier reliability scorecard. */
export async function supplierScorecards(app: FastifyInstance, range: ReportRange) {
  const createdAt = rangeWhere(range);
  const bookings = await app.prisma.booking.findMany({
    where: createdAt ? { createdAt } : undefined,
    select: {
      status: true,
      customerTotalMinor: true,
      machine: { select: { supplierProfileId: true } },
      disputes: { select: { id: true } },
      incidents: { select: { id: true } },
    },
  });
  const suppliers = await app.prisma.supplierProfile.findMany({
    select: { id: true, displayName: true, type: true, status: true },
  });
  const nameById = new Map(suppliers.map((s) => [s.id, s]));

  const acc = new Map<
    string,
    { bookings: number; completed: number; cancelled: number; gmvMinor: bigint; disputes: number; incidents: number }
  >();
  for (const b of bookings) {
    const id = b.machine.supplierProfileId;
    const row = acc.get(id) ?? { bookings: 0, completed: 0, cancelled: 0, gmvMinor: 0n, disputes: 0, incidents: 0 };
    row.bookings += 1;
    if (b.status === "COMPLETED") row.completed += 1;
    if (b.status === "CANCELLED" || b.status === "DECLINED") row.cancelled += 1;
    row.gmvMinor += b.customerTotalMinor;
    row.disputes += b.disputes.length;
    row.incidents += b.incidents.length;
    acc.set(id, row);
  }

  return [...acc.entries()]
    .map(([id, row]) => {
      const supplier = nameById.get(id);
      return {
        supplierProfileId: id,
        displayName: supplier?.displayName ?? "Unknown supplier",
        type: supplier?.type ?? null,
        verificationStatus: supplier?.status ?? null,
        bookings: row.bookings,
        completed: row.completed,
        cancelled: row.cancelled,
        completionRatePct: row.bookings > 0 ? round((row.completed / row.bookings) * 100) : 0,
        cancellationRatePct: row.bookings > 0 ? round((row.cancelled / row.bookings) * 100) : 0,
        gmvMinor: row.gmvMinor,
        disputes: row.disputes,
        incidents: row.incidents,
      };
    })
    .sort((a, b) => b.bookings - a.bookings);
}

/**
 * Reconciliation: every booking's ledger position plus a summary by entry type.
 * A booking with a negative escrow balance (released more than held) is flagged.
 */
export async function reconciliationReport(app: FastifyInstance, range: ReportRange) {
  const occurredAt = rangeWhere(range);
  const [byBooking, byType] = await Promise.all([
    app.prisma.escrowLedgerEntry.groupBy({
      by: ["bookingId", "direction"],
      _sum: { amountMinor: true },
      where: occurredAt ? { occurredAt } : undefined,
    }),
    app.prisma.escrowLedgerEntry.groupBy({
      by: ["entryType"],
      _sum: { amountMinor: true },
      _count: { _all: true },
      where: occurredAt ? { occurredAt } : undefined,
    }),
  ]);

  const positions = new Map<string, { credits: bigint; debits: bigint }>();
  for (const row of byBooking) {
    if (!row.bookingId) continue;
    const pos = positions.get(row.bookingId) ?? { credits: 0n, debits: 0n };
    if (row.direction === "CREDIT") pos.credits += row._sum.amountMinor ?? 0n;
    else pos.debits += row._sum.amountMinor ?? 0n;
    positions.set(row.bookingId, pos);
  }

  const bookingIds = [...positions.keys()];
  const bookings = await app.prisma.booking.findMany({
    where: { id: { in: bookingIds } },
    select: { id: true, reference: true, status: true, customerTotalMinor: true, currencyCode: true },
  });
  const bookingById = new Map(bookings.map((b) => [b.id, b]));

  const lines = [...positions.entries()].map(([bookingId, pos]) => {
    const booking = bookingById.get(bookingId);
    const held = pos.credits - pos.debits;
    return {
      bookingId,
      reference: booking?.reference ?? null,
      status: booking?.status ?? null,
      currencyCode: booking?.currencyCode ?? "NGN",
      chargedMinor: pos.credits,
      releasedMinor: pos.debits,
      escrowBalanceMinor: held,
      discrepancy: held < 0n,
    };
  });

  const creditedMinor = lines.reduce((acc, l) => acc + l.chargedMinor, 0n);
  const releasedMinor = lines.reduce((acc, l) => acc + l.releasedMinor, 0n);

  return {
    totals: {
      creditedMinor,
      releasedMinor,
      escrowBalanceMinor: creditedMinor - releasedMinor,
      flaggedBookings: lines.filter((l) => l.discrepancy).length,
    },
    byEntryType: byType.map((t) => ({ entryType: t.entryType, count: t._count._all, amountMinor: t._sum.amountMinor ?? 0n })),
    bookings: lines,
  };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface ReconciliationFinding {
  kind: string;
  severity: "critical" | "warning";
  bookingId: string | null;
  reference: string | null;
  detail: string;
}

/**
 * Reconciliation engine (Workstream F). Compares the internal ledger against the
 * records that should be backed by it — settled payments, paid payouts, paid
 * refunds — and reports every booking where they disagree. This catches a
 * missing or duplicated posting that a simple negative-balance check would miss.
 */
export async function reconciliationFindings(app: FastifyInstance) {
  const [ledgerByBooking, paidPayouts, paidRefunds, settledIntents, bookings] = await Promise.all([
    app.prisma.escrowLedgerEntry.groupBy({
      by: ["bookingId", "direction", "entryType"],
      _sum: { amountMinor: true },
    }),
    app.prisma.payout.groupBy({ by: ["bookingId"], where: { status: "PAID" }, _sum: { amountMinor: true } }),
    app.prisma.refund.groupBy({ by: ["bookingId"], where: { status: "PAID" }, _sum: { amountMinor: true } }),
    app.prisma.paymentIntent.findMany({
      where: { status: { in: ["HELD", "PARTIALLY_RELEASED", "RELEASED"] } },
      select: { id: true, reference: true, bookingId: true },
    }),
    app.prisma.booking.findMany({ select: { id: true, reference: true } }),
  ]);

  const referenceById = new Map(bookings.map((b) => [b.id, b.reference]));

  const credits = new Map<string, bigint>();
  const debits = new Map<string, bigint>();
  const byType = new Map<string, bigint>();
  for (const row of ledgerByBooking) {
    if (!row.bookingId) continue;
    const amount = row._sum.amountMinor ?? 0n;
    const map = row.direction === "CREDIT" ? credits : debits;
    map.set(row.bookingId, (map.get(row.bookingId) ?? 0n) + amount);
    const key = `${row.bookingId}:${row.entryType}`;
    byType.set(key, (byType.get(key) ?? 0n) + amount);
  }

  const findings: ReconciliationFinding[] = [];
  const hold = (bookingId: string) => (credits.get(bookingId) ?? 0n) - (debits.get(bookingId) ?? 0n);

  // 1. Released more than was ever held (negative escrow balance).
  for (const bookingId of new Set([...credits.keys(), ...debits.keys()])) {
    if (hold(bookingId) < 0n) {
      findings.push({
        kind: "negative_escrow",
        severity: "critical",
        bookingId,
        reference: referenceById.get(bookingId) ?? null,
        detail: `Released ${hold(bookingId).toString()} more than was held`,
      });
    }
  }

  // 2. A payment the provider settled with no matching customer charge posted.
  for (const intent of settledIntents) {
    if ((byType.get(`${intent.bookingId}:CUSTOMER_CHARGE`) ?? 0n) <= 0n) {
      findings.push({
        kind: "held_payment_without_ledger",
        severity: "critical",
        bookingId: intent.bookingId,
        reference: referenceById.get(intent.bookingId) ?? null,
        detail: `Settled payment ${intent.reference} has no posted customer charge`,
      });
    }
  }

  // 3. Payouts marked PAID that are not backed by ledger debits.
  for (const row of paidPayouts) {
    const posted = byType.get(`${row.bookingId}:PAYOUT`) ?? 0n;
    const paid = row._sum.amountMinor ?? 0n;
    if (paid > posted) {
      findings.push({
        kind: "payout_without_ledger",
        severity: "critical",
        bookingId: row.bookingId,
        reference: referenceById.get(row.bookingId) ?? null,
        detail: `Paid payouts ${paid.toString()} exceed posted payout debits ${posted.toString()}`,
      });
    }
  }

  // 4. Refunds marked PAID that are not backed by ledger debits.
  for (const row of paidRefunds) {
    const posted = byType.get(`${row.bookingId}:REFUND`) ?? 0n;
    const paid = row._sum.amountMinor ?? 0n;
    if (paid > posted) {
      findings.push({
        kind: "refund_without_ledger",
        severity: "critical",
        bookingId: row.bookingId,
        reference: referenceById.get(row.bookingId) ?? null,
        detail: `Paid refunds ${paid.toString()} exceed posted refund debits ${posted.toString()}`,
      });
    }
  }

  return { generatedAt: new Date(), findings };
}

// --- Booking-level unit economics (brief §5) ------------------------------

/**
 * Named cost assumptions for the unit-economics report. These are modelling
 * parameters — clearly named and auditable, never silently applied — and must
 * be confirmed against the signed provider contract before the figures are used
 * for anything but internal analysis (same pattern as `DIGEST_ASSUMPTIONS`).
 */
export const UNIT_ECONOMICS_ASSUMPTIONS = {
  /** Payment processing: percentage of the customer charge. */
  paymentProcessingPct: 1.5,
  /** Payment processing: fixed fee per settled payment (minor units / kobo). */
  paymentProcessingFixedMinor: 10_000n,
  /** Payment processing: per-transaction cap on the combined fee (kobo). */
  paymentProcessingCapMinor: 200_000n,
} as const;

/** Human-readable meaning of every line, shipped with the report. */
export const UNIT_ECONOMICS_DEFINITIONS = {
  gmv: "Total charged to the customer, including the convenience fee. Context only — this is not platform income.",
  platformRevenue:
    "Gross platform take (customer convenience fee + supplier commission + operator service fee). This is NOT profit.",
  variableFulfilmentCost:
    "Paid to the supply side out of escrow to fulfil the booking (supplier, operator, lowbed, technician). This is a pass-through settlement, not a platform expense.",
  variableOperatingCost: "The platform's own variable cost attributable to the booking (payment processing today).",
  contributionProfit:
    "Platform revenue less the platform's own variable operating cost. This is a contribution, not net profit.",
  fixedOverhead: "Allocated share of the window's fixed overhead.",
  netOperatingPnl: "Contribution profit less allocated fixed overhead.",
} as const;

export interface UnitEconomicsFilters {
  from?: Date;
  to?: Date;
  /** Restrict to a single booking status; defaults to every revenue-bearing status. */
  status?: string;
  cityId?: string;
  supplierProfileId?: string;
  /** Fixed overhead for the window, allocated evenly across the filtered bookings. */
  fixedOverheadMinor?: bigint;
  /** Cap on returned rows (defaults to 200, hard-capped at 1000). */
  limit?: number;
}

export interface UnitEconomicsRow {
  bookingId: string;
  reference: string;
  status: string;
  cityId: string;
  supplierProfileId: string;
  currencyCode: string;
  completedAt: Date | null;
  gmvMinor: bigint;
  platformRevenueMinor: bigint;
  variableFulfilmentCostMinor: bigint;
  variableOperatingCostMinor: bigint;
  contributionProfitMinor: bigint;
  fixedOverheadMinor: bigint;
  netOperatingPnlMinor: bigint;
  takeRatePct: number;
  contributionMarginPct: number;
  /** Supporting detail, for traceability — none of it is added to the take. */
  supplierPayoutMinor: bigint;
  operatorPayoutMinor: bigint;
  lowbedPayoutMinor: bigint;
  pdiPayoutMinor: bigint;
  refundMinor: bigint;
}

export interface UnitEconomicsReport {
  generatedAt: Date;
  window: { from: Date | null; to: Date | null };
  assumptions: { paymentProcessingPct: number; paymentProcessingFixedMinor: bigint; paymentProcessingCapMinor: bigint };
  definitions: typeof UNIT_ECONOMICS_DEFINITIONS;
  note: string;
  totals: {
    bookingCount: number;
    gmvMinor: bigint;
    platformRevenueMinor: bigint;
    variableFulfilmentCostMinor: bigint;
    variableOperatingCostMinor: bigint;
    contributionProfitMinor: bigint;
    fixedOverheadMinor: bigint;
    fixedOverheadUnallocatedMinor: bigint;
    netOperatingPnlMinor: bigint;
    refundsMinor: bigint;
    takeRatePct: number;
    contributionMarginPct: number;
  };
  items: UnitEconomicsRow[];
}

/** Half-up percentage of an integer minor amount. */
function pctOfMinor(amountMinor: bigint, pct: number): bigint {
  if (pct <= 0) return 0n;
  const bp = BigInt(Math.round(pct * 100));
  const denom = 10000n;
  const product = amountMinor * bp;
  const q = product / denom;
  const r = product % denom;
  return r * 2n >= denom ? q + 1n : q;
}

const UNIT_ECONOMICS_PAYOUT_STATUSES = ["PENDING", "APPROVED", "PAID"] as const;

/**
 * Booking-level contribution-margin report (brief §5).
 *
 * The report deliberately keeps seven figures apart — GMV, platform revenue
 * (gross take), the supply-side fulfilment cost, the platform's own variable
 * operating cost, contribution profit, fixed overhead and net operating P&L —
 * so that gross take is never presented as profit. Every figure is derived from
 * the booking's frozen pricing snapshot and its payouts/refunds, so each row can
 * be traced back to the transaction that produced it.
 */
export async function bookingUnitEconomics(
  app: FastifyInstance,
  filters: UnitEconomicsFilters = {},
): Promise<UnitEconomicsReport> {
  const statuses: DbPrisma.EnumBookingStatusFilter["in"] = filters.status
    ? ([filters.status] as DbPrisma.EnumBookingStatusFilter["in"])
    : [...ACTIVE_REVENUE_STATUSES];
  const createdAt = rangeWhere({ from: filters.from, to: filters.to });

  const where: DbPrisma.BookingWhereInput = {
    status: { in: statuses },
    ...(createdAt ? { createdAt } : {}),
    ...(filters.cityId ? { cityId: filters.cityId } : {}),
    ...(filters.supplierProfileId ? { machine: { supplierProfileId: filters.supplierProfileId } } : {}),
  };

  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 1000);
  const bookings = await app.prisma.booking.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      reference: true,
      status: true,
      cityId: true,
      currencyCode: true,
      completedAt: true,
      customerTotalMinor: true,
      platformFeeMinor: true,
      machine: { select: { supplierProfileId: true } },
    },
  });

  const bookingIds = bookings.map((b) => b.id);
  const [payouts, refunds] = await Promise.all([
    bookingIds.length
      ? app.prisma.payout.groupBy({
          by: ["bookingId", "payeeType"],
          where: { bookingId: { in: bookingIds }, status: { in: [...UNIT_ECONOMICS_PAYOUT_STATUSES] } },
          _sum: { amountMinor: true },
        })
      : Promise.resolve([] as { bookingId: string; payeeType: string; _sum: { amountMinor: bigint | null } }[]),
    bookingIds.length
      ? app.prisma.refund.groupBy({
          by: ["bookingId"],
          where: { bookingId: { in: bookingIds }, status: "PAID" },
          _sum: { amountMinor: true },
        })
      : Promise.resolve([] as { bookingId: string; _sum: { amountMinor: bigint | null } }[]),
  ]);

  const payoutByBookingPayee = new Map<string, bigint>();
  for (const row of payouts) {
    payoutByBookingPayee.set(`${row.bookingId}:${row.payeeType}`, row._sum.amountMinor ?? 0n);
  }
  const refundByBooking = new Map<string, bigint>();
  for (const row of refunds) refundByBooking.set(row.bookingId, row._sum.amountMinor ?? 0n);

  const fixedOverheadTotal = filters.fixedOverheadMinor ?? 0n;
  const perBookingOverhead = bookings.length > 0 ? fixedOverheadTotal / BigInt(bookings.length) : 0n;

  const items: UnitEconomicsRow[] = bookings.map((booking) => {
    const supplierPayoutMinor = payoutByBookingPayee.get(`${booking.id}:SUPPLIER`) ?? 0n;
    const operatorPayoutMinor = payoutByBookingPayee.get(`${booking.id}:OPERATOR`) ?? 0n;
    const lowbedPayoutMinor = payoutByBookingPayee.get(`${booking.id}:LOWBED`) ?? 0n;
    const pdiPayoutMinor = payoutByBookingPayee.get(`${booking.id}:TECHNICIAN`) ?? 0n;
    const variableFulfilmentCostMinor =
      supplierPayoutMinor + operatorPayoutMinor + lowbedPayoutMinor + pdiPayoutMinor;

    const gmvMinor = booking.customerTotalMinor;
    const platformRevenueMinor = booking.platformFeeMinor;

    const rawProcessing =
      pctOfMinor(gmvMinor, UNIT_ECONOMICS_ASSUMPTIONS.paymentProcessingPct) +
      UNIT_ECONOMICS_ASSUMPTIONS.paymentProcessingFixedMinor;
    const variableOperatingCostMinor =
      rawProcessing > UNIT_ECONOMICS_ASSUMPTIONS.paymentProcessingCapMinor
        ? UNIT_ECONOMICS_ASSUMPTIONS.paymentProcessingCapMinor
        : rawProcessing;

    const contributionProfitMinor = platformRevenueMinor - variableOperatingCostMinor;
    const netOperatingPnlMinor = contributionProfitMinor - perBookingOverhead;

    return {
      bookingId: booking.id,
      reference: booking.reference,
      status: booking.status,
      cityId: booking.cityId,
      supplierProfileId: booking.machine.supplierProfileId,
      currencyCode: booking.currencyCode,
      completedAt: booking.completedAt,
      gmvMinor,
      platformRevenueMinor,
      variableFulfilmentCostMinor,
      variableOperatingCostMinor,
      contributionProfitMinor,
      fixedOverheadMinor: perBookingOverhead,
      netOperatingPnlMinor,
      takeRatePct: gmvMinor > 0n ? round(Number((platformRevenueMinor * 10000n) / gmvMinor) / 100) : 0,
      contributionMarginPct:
        platformRevenueMinor > 0n
          ? round(Number((contributionProfitMinor * 10000n) / platformRevenueMinor) / 100)
          : 0,
      supplierPayoutMinor,
      operatorPayoutMinor,
      lowbedPayoutMinor,
      pdiPayoutMinor,
      refundMinor: refundByBooking.get(booking.id) ?? 0n,
    };
  });

  const allocatedOverhead = perBookingOverhead * BigInt(items.length);
  const t = items.reduce(
    (acc, r) => {
      acc.bookingCount += 1;
      acc.gmvMinor += r.gmvMinor;
      acc.platformRevenueMinor += r.platformRevenueMinor;
      acc.variableFulfilmentCostMinor += r.variableFulfilmentCostMinor;
      acc.variableOperatingCostMinor += r.variableOperatingCostMinor;
      acc.contributionProfitMinor += r.contributionProfitMinor;
      acc.fixedOverheadMinor += r.fixedOverheadMinor;
      acc.netOperatingPnlMinor += r.netOperatingPnlMinor;
      acc.refundsMinor += r.refundMinor;
      return acc;
    },
    {
      bookingCount: 0,
      gmvMinor: 0n,
      platformRevenueMinor: 0n,
      variableFulfilmentCostMinor: 0n,
      variableOperatingCostMinor: 0n,
      contributionProfitMinor: 0n,
      fixedOverheadMinor: 0n,
      netOperatingPnlMinor: 0n,
      refundsMinor: 0n,
    },
  );

  return {
    generatedAt: new Date(),
    window: { from: filters.from ?? null, to: filters.to ?? null },
    assumptions: {
      paymentProcessingPct: UNIT_ECONOMICS_ASSUMPTIONS.paymentProcessingPct,
      paymentProcessingFixedMinor: UNIT_ECONOMICS_ASSUMPTIONS.paymentProcessingFixedMinor,
      paymentProcessingCapMinor: UNIT_ECONOMICS_ASSUMPTIONS.paymentProcessingCapMinor,
    },
    definitions: UNIT_ECONOMICS_DEFINITIONS,
    note:
      "Gross platform take is NOT profit. Platform revenue is the take; variable fulfilment cost is paid to the supply " +
      "side out of escrow and is not deducted from the take; contribution profit is the take less the platform's own " +
      "variable operating cost; net operating P&L only appears after allocated fixed overhead.",
    totals: {
      ...t,
      fixedOverheadUnallocatedMinor: fixedOverheadTotal - allocatedOverhead,
      takeRatePct:
        t.gmvMinor > 0n ? round(Number((t.platformRevenueMinor * 10000n) / t.gmvMinor) / 100) : 0,
      contributionMarginPct:
        t.platformRevenueMinor > 0n
          ? round(Number((t.contributionProfitMinor * 10000n) / t.platformRevenueMinor) / 100)
          : 0,
    },
    items,
  };
}

/** Minimal RFC 4180 CSV serialisation for report exports. */
export function toCsv(rows: Record<string, unknown>[]): string {
  const first = rows[0];
  if (!first) return "";
  const headers = Object.keys(first);
  const escape = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(","), ...rows.map((r) => headers.map((h) => escape(r[h])).join(","))].join("\n");
}
