import type { FastifyInstance } from "fastify";
import { conflict } from "@abuja/shared";
import {
  PILOT_TARGETS,
  defaultPilotConfig,
  evaluateScorecard,
  type PilotConfigView,
  type Scorecard,
} from "../../lib/pilot/index.js";

/**
 * Controlled-pilot tooling (Workstream K, brief Phase 8).
 *
 * The pilot runs *human-assisted*: a small concurrent-booking cap, every
 * supplier manually approved, PDI forced on high-value machines, every manual
 * intervention recorded, and a debrief after each completed booking. The exit
 * gate is the scorecard, measured against the MVP acceptance targets (brief §14).
 *
 * Reads are always derived from the live rows (nothing cached), so an operator
 * explaining a scorecard number can trace it back to the transaction that
 * produced it — the same principle as the command centre and reporting surfaces.
 */

export interface PilotActor {
  userId: string;
  requestId: string;
  ip?: string;
  userAgent?: string;
}

export interface PilotConfigRow extends PilotConfigView {
  updatedById: string | null;
  updatedAt: Date | null;
}

/** Read the singleton pilot-config row, degrading to code defaults when absent. */
export async function getPilotConfigRow(app: FastifyInstance): Promise<PilotConfigRow> {
  const row = await app.prisma.pilotConfig.findUnique({ where: { id: "default" } });
  if (!row) {
    return { ...defaultPilotConfig(), updatedById: null, updatedAt: null };
  }
  return {
    concurrentBookingCap: row.concurrentBookingCap,
    requireVerifiedSupplier: row.requireVerifiedSupplier,
    pdiRequiredAboveMinor: row.pdiRequiredAboveMinor,
    updatedById: row.updatedById,
    updatedAt: row.updatedAt,
  };
}

/** The view the control logic consumes (no audit fields). */
export async function getPilotConfigView(app: FastifyInstance): Promise<PilotConfigView> {
  const { concurrentBookingCap, requireVerifiedSupplier, pdiRequiredAboveMinor } = await getPilotConfigRow(app);
  return { concurrentBookingCap, requireVerifiedSupplier, pdiRequiredAboveMinor };
}

export interface UpdatePilotConfigInput {
  concurrentBookingCap?: number | null;
  requireVerifiedSupplier?: boolean;
  pdiRequiredAboveMinor?: number | null;
  reason?: string;
}

/**
 * Arm / adjust the pilot controls. Upserts the singleton row, records the before
 * and after on the append-only audit trail and emits an analytics event so the
 * pilot's control history is reconstructible.
 */
export async function updatePilotConfig(
  app: FastifyInstance,
  input: UpdatePilotConfigInput,
  actor: PilotActor,
): Promise<PilotConfigRow> {
  const before = await getPilotConfigRow(app);

  const data = {
    ...(input.concurrentBookingCap !== undefined ? { concurrentBookingCap: input.concurrentBookingCap } : {}),
    ...(input.requireVerifiedSupplier !== undefined ? { requireVerifiedSupplier: input.requireVerifiedSupplier } : {}),
    ...(input.pdiRequiredAboveMinor !== undefined
      ? { pdiRequiredAboveMinor: input.pdiRequiredAboveMinor === null ? null : BigInt(input.pdiRequiredAboveMinor) }
      : {}),
    updatedById: actor.userId,
  };

  const row = await app.prisma.pilotConfig.upsert({
    where: { id: "default" },
    update: data,
    create: {
      id: "default",
      concurrentBookingCap: data.concurrentBookingCap ?? null,
      requireVerifiedSupplier: data.requireVerifiedSupplier ?? true,
      pdiRequiredAboveMinor: data.pdiRequiredAboveMinor ?? null,
      updatedById: actor.userId,
    },
  });

  await app.audit.record({
    actorUserId: actor.userId,
    action: "pilot.config_updated",
    entityType: "PilotConfig",
    entityId: "default",
    before: serializeConfig(before),
    after: serializeConfig({
      concurrentBookingCap: row.concurrentBookingCap,
      requireVerifiedSupplier: row.requireVerifiedSupplier,
      pdiRequiredAboveMinor: row.pdiRequiredAboveMinor,
      updatedById: row.updatedById,
      updatedAt: row.updatedAt,
    }),
    reason: input.reason,
    requestId: actor.requestId,
    ip: actor.ip,
    userAgent: actor.userAgent,
  });
  await app.track.event({
    event: "pilot_config_changed",
    actorUserId: actor.userId,
    properties: {
      concurrentBookingCap: row.concurrentBookingCap,
      requireVerifiedSupplier: row.requireVerifiedSupplier,
      pdiRequiredAboveMinor: row.pdiRequiredAboveMinor?.toString() ?? null,
    },
  });

  return {
    concurrentBookingCap: row.concurrentBookingCap,
    requireVerifiedSupplier: row.requireVerifiedSupplier,
    pdiRequiredAboveMinor: row.pdiRequiredAboveMinor,
    updatedById: row.updatedById,
    updatedAt: row.updatedAt,
  };
}

function serializeConfig(cfg: PilotConfigView & { updatedById: string | null; updatedAt: Date | null }) {
  return {
    concurrentBookingCap: cfg.concurrentBookingCap,
    requireVerifiedSupplier: cfg.requireVerifiedSupplier,
    pdiRequiredAboveMinor: cfg.pdiRequiredAboveMinor?.toString() ?? null,
    updatedById: cfg.updatedById,
    updatedAt: cfg.updatedAt?.toISOString() ?? null,
  };
}

// --- Scorecard ------------------------------------------------------------

function pct(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.round((numerator / denominator) * 10000) / 100;
}

/**
 * Compute the pilot scorecard against the MVP acceptance targets (brief §14).
 * Each figure is derived from the rows that produce it:
 *   - verified supply   → published machines / VERIFIED operators, lowbeds, techs
 *   - completed bookings→ bookings with status COMPLETED
 *   - response < 15 min → earliest participant response minus the request time
 *   - dispatch on time  → dispatched before the requested start
 *   - auditable booking → completed bookings carrying an invoice and a payout
 *   - unapproved release→ paid payouts with no completed handover milestone
 * The last two are *proxies* for the acceptance wording and are called out in
 * the runbook; they are advisory signals, not financial controls (Workstream F
 * owns the hard controls).
 */
export async function pilotScorecard(app: FastifyInstance): Promise<Scorecard> {
  const [
    verifiedMachines,
    verifiedOperators,
    verifiedLowbeds,
    verifiedTechnicians,
    completedBookings,
    respondedParticipants,
    dispatchedBookings,
    completedWithRecords,
    paidPayouts,
  ] = await Promise.all([
    app.prisma.machine.count({ where: { status: "PUBLISHED" } }),
    app.prisma.operatorProfile.count({ where: { status: "VERIFIED" } }),
    app.prisma.lowbedVehicle.count({ where: { status: "VERIFIED" } }),
    app.prisma.technicianProfile.count({ where: { status: "VERIFIED" } }),
    app.prisma.booking.count({ where: { status: "COMPLETED" } }),
    app.prisma.bookingParticipant.findMany({
      where: { respondedAt: { not: null } },
      select: { bookingId: true, respondedAt: true, booking: { select: { createdAt: true } } },
    }),
    app.prisma.booking.findMany({
      where: { dispatchedAt: { not: null } },
      select: { dispatchedAt: true, startAt: true },
    }),
    app.prisma.booking.findMany({
      where: { status: "COMPLETED" },
      select: { _count: { select: { invoices: true, payouts: true } } },
    }),
    app.prisma.payout.findMany({
      where: { status: "PAID" },
      select: { booking: { select: { milestones: { where: { step: "HANDOVER_ACCEPTED" }, select: { status: true } } } } },
    }),
  ]);

  // Response time: earliest response per booking, vs the moment it was raised.
  const firstResponse = new Map<string, number>();
  for (const p of respondedParticipants) {
    if (!p.respondedAt) continue;
    const delta = p.respondedAt.getTime() - p.booking.createdAt.getTime();
    const current = firstResponse.get(p.bookingId);
    if (current === undefined || delta < current) firstResponse.set(p.bookingId, delta);
  }
  const responseSamples = [...firstResponse.values()];
  const within15 = responseSamples.filter((d) => d <= 15 * 60_000).length;

  const onTimeDispatches = dispatchedBookings.filter(
    (b) => b.dispatchedAt !== null && b.dispatchedAt.getTime() <= b.startAt.getTime(),
  ).length;

  const auditable = completedWithRecords.filter((b) => b._count.invoices > 0 && b._count.payouts > 0).length;

  const unapprovedReleases = paidPayouts.filter((p) => {
    const handover = p.booking.milestones[0];
    return !handover || handover.status !== "COMPLETED";
  }).length;

  const actuals: Record<string, number | null> = {
    verified_machines: verifiedMachines,
    verified_operators: verifiedOperators,
    verified_lowbed_providers: verifiedLowbeds,
    verified_pdi_technicians: verifiedTechnicians,
    completed_bookings: completedBookings,
    response_within_15min_pct: pct(within15, responseSamples.length),
    dispatch_on_time_pct: pct(onTimeDispatches, dispatchedBookings.length),
    auditable_bookings_pct: pct(auditable, completedWithRecords.length),
    unapproved_releases: unapprovedReleases,
  };

  return evaluateScorecard(PILOT_TARGETS, actuals);
}

// --- Digest ---------------------------------------------------------------

/**
 * Named cost assumptions for figures that are not yet tracked per-transaction.
 * Kept as one auditable constant (the same pattern as the observability alert
 * thresholds) so the pilot digest never silently invents a number. Full
 * booking-level cost accounting arrives with the unit-economics work; until
 * then messaging is the only platform operating cost with a signal.
 */
export const DIGEST_ASSUMPTIONS = {
  /** SMS/WhatsApp unit cost, in minor units. Zero until a tariff is fixed. */
  messagingUnitCostMinor: 0n,
} as const;

const DIGEST_ACTIVE_STATUSES = [
  "PAID",
  "PDI_PENDING",
  "PDI_FAILED",
  "DISPATCH_READY",
  "IN_TRANSIT",
  "DELIVERED",
  "ACTIVE",
  "COMPLETION_PENDING",
  "COMPLETED",
] as const;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export interface PilotDigestRange {
  from: Date;
  to: Date;
}

export interface PilotDigest {
  generatedAt: string;
  window: { from: string; to: string };
  /** Commercial funnel. */
  quotes: number;
  bookings: number;
  conversionPct: number | null;
  confirmationSlaPct: number | null;
  holdExpiries: number;
  onTimeDispatchPct: number | null;
  /** Fulfilment health. */
  pdi: { passed: number; failed: number; pending: number };
  missingCheckIns: number;
  breakdowns: number;
  disputes: number;
  /** Money. Gross take is NOT profit — see `note`. */
  gmvMinor: bigint;
  platformRevenueMinor: bigint;
  variableFulfilmentCostMinor: bigint;
  variableOperatingCostMinor: bigint;
  contributionMarginMinor: bigint;
  note: string;
  /** Supply-side settlement. */
  payoutAgeing: { pendingCount: number; pendingMinor: bigint; oldestPendingDays: number | null };
  /** Retention. */
  repeatCustomerActivity: { repeatCustomers: number; bookingsFromRepeatCustomers: number };
  /** Every figure above is traceable to these rows. */
  drilldown: { bookingIds: string[]; ledgerEntryIds: string[] };
}

/**
 * The scheduled pilot digest (brief §4). One window-scoped read that answers the
 * commercial questions the pilot is judged on, each figure derived from the rows
 * that produce it and carrying the source ids for drill-down. Deliberately keeps
 * GMV, gross platform revenue, fulfilment cost and contribution profit as
 * separate lines — gross take is never presented as profit.
 */
export async function pilotDigest(
  app: FastifyInstance,
  range: PilotDigestRange = { from: new Date(Date.now() - DAY_MS), to: new Date() },
): Promise<PilotDigest> {
  const { from, to } = range;
  const window = { gte: from, lte: to };

  const [quotes, windowBookings, holdExpiries, dispatched, pdiWindow, breakdowns, disputes, gmv, payouts, notifications, pendingPayouts] =
    await Promise.all([
      app.prisma.quoteSession.count({ where: { createdAt: window } }),
      app.prisma.booking.findMany({ where: { createdAt: window }, select: { id: true, createdAt: true, customerUserId: true } }),
      app.prisma.availabilityHold.count({ where: { status: "EXPIRED", expiresAt: window } }),
      app.prisma.booking.findMany({ where: { dispatchedAt: window }, select: { dispatchedAt: true, startAt: true } }),
      app.prisma.pDIOrder.findMany({ where: { createdAt: window }, select: { status: true } }),
      app.prisma.breakdownIncident.count({ where: { occurredAt: window } }),
      app.prisma.disputeCase.count({ where: { createdAt: window } }),
      app.prisma.booking.aggregate({
        where: { status: { in: [...DIGEST_ACTIVE_STATUSES] }, createdAt: window },
        _sum: { customerTotalMinor: true, platformFeeMinor: true },
      }),
      app.prisma.payout.aggregate({ where: { createdAt: window }, _sum: { amountMinor: true } }),
      app.prisma.notification.count({ where: { createdAt: window } }),
      app.prisma.payout.findMany({ where: { status: "PENDING" }, select: { amountMinor: true, createdAt: true } }),
    ]);

  const bookingIds = windowBookings.map((b) => b.id);

  // Confirmation SLA: a booking meets it when every pinged party has confirmed
  // and the last confirmation landed within 15 minutes of the request.
  const responses = bookingIds.length
    ? await app.prisma.bookingParticipant.findMany({
        where: { bookingId: { in: bookingIds } },
        select: { bookingId: true, status: true, respondedAt: true },
      })
    : [];
  const confirmedByBooking = new Map<string, number>();
  const respondedAtByBooking = new Map<string, number>();
  for (const r of responses) {
    if (r.status === "CONFIRMED") confirmedByBooking.set(r.bookingId, (confirmedByBooking.get(r.bookingId) ?? 0) + 1);
    if (r.respondedAt) {
      const t = r.respondedAt.getTime();
      respondedAtByBooking.set(r.bookingId, Math.max(respondedAtByBooking.get(r.bookingId) ?? 0, t));
    }
  }
  const bookingsWithParties = await app.prisma.bookingParticipant.groupBy({
    by: ["bookingId"],
    where: { bookingId: { in: bookingIds } },
    _count: { _all: true },
  });
  const totalPartiesByBooking = new Map(bookingsWithParties.map((r) => [r.bookingId, r._count._all]));
  let slaMet = 0;
  let slaDenominator = 0;
  for (const booking of windowBookings) {
    const total = totalPartiesByBooking.get(booking.id) ?? 0;
    if (total === 0) continue;
    slaDenominator++;
    const confirmed = confirmedByBooking.get(booking.id) ?? 0;
    const lastResponse = respondedAtByBooking.get(booking.id);
    if (confirmed >= total && lastResponse !== undefined && lastResponse - booking.createdAt.getTime() <= 15 * 60_000) {
      slaMet++;
    }
  }

  const onTimeDispatches = dispatched.filter((b) => b.dispatchedAt !== null && b.dispatchedAt.getTime() <= b.startAt.getTime()).length;

  const pdi = {
    passed: pdiWindow.filter((o) => o.status === "PASSED").length,
    failed: pdiWindow.filter((o) => o.status === "FAILED").length,
    pending: pdiWindow.filter((o) => o.status === "SCHEDULED" || o.status === "IN_PROGRESS").length,
  };

  const missingCheckIns = await app.prisma.booking.count({
    where: { status: "ACTIVE", dailyCheckIns: { none: { occurredOn: { gte: new Date(to.getTime() - DAY_MS) } } } },
  });

  // Repeat customers are those booking more than once inside the window.
  const perCustomer = new Map<string, number>();
  for (const b of windowBookings) {
    if (!b.customerUserId) continue;
    perCustomer.set(b.customerUserId, (perCustomer.get(b.customerUserId) ?? 0) + 1);
  }
  let repeatCustomers = 0;
  let bookingsFromRepeatCustomers = 0;
  for (const count of perCustomer.values()) {
    if (count >= 2) {
      repeatCustomers++;
      bookingsFromRepeatCustomers += count;
    }
  }

  const pendingMinor = pendingPayouts.reduce((acc, p) => acc + p.amountMinor, 0n);
  const oldest = pendingPayouts.reduce<Date | null>((acc, p) => (!acc || p.createdAt < acc ? p.createdAt : acc), null);

  const gmvMinor = gmv._sum.customerTotalMinor ?? 0n;
  const platformRevenueMinor = gmv._sum.platformFeeMinor ?? 0n;
  const variableFulfilmentCostMinor = payouts._sum.amountMinor ?? 0n;
  const variableOperatingCostMinor = BigInt(notifications) * DIGEST_ASSUMPTIONS.messagingUnitCostMinor;
  const contributionMarginMinor = platformRevenueMinor - variableOperatingCostMinor;

  const ledgerEntries = bookingIds.length
    ? await app.prisma.escrowLedgerEntry.findMany({
        where: { occurredAt: window },
        select: { id: true },
        orderBy: { occurredAt: "desc" },
        take: 100,
      })
    : [];

  return {
    generatedAt: new Date().toISOString(),
    window: { from: from.toISOString(), to: to.toISOString() },
    quotes,
    bookings: windowBookings.length,
    conversionPct: pct(windowBookings.length, quotes),
    confirmationSlaPct: pct(slaMet, slaDenominator),
    holdExpiries,
    onTimeDispatchPct: pct(onTimeDispatches, dispatched.length),
    pdi,
    missingCheckIns,
    breakdowns,
    disputes,
    gmvMinor,
    platformRevenueMinor,
    variableFulfilmentCostMinor,
    variableOperatingCostMinor,
    contributionMarginMinor,
    note:
      "Platform revenue is gross take (customer convenience fee + supplier commission + operator service fee), not profit. " +
      "Fulfilment cost is paid to the supply side out of escrow and is already excluded from that take. Contribution margin is " +
      "gross take less the platform's own operating cost; only messaging is instrumented so far — see the unit-economics guide.",
    payoutAgeing: {
      pendingCount: pendingPayouts.length,
      pendingMinor,
      oldestPendingDays: oldest ? Math.floor((to.getTime() - oldest.getTime()) / DAY_MS) : null,
    },
    repeatCustomerActivity: { repeatCustomers, bookingsFromRepeatCustomers },
    drilldown: { bookingIds: bookingIds.slice(0, 100), ledgerEntryIds: ledgerEntries.map((e) => e.id) },
  };
}

// --- Debriefs -------------------------------------------------------------

export interface RecordDebriefInput {
  bookingId: string;
  partyType: "CUSTOMER" | "SUPPLIER";
  rating: number;
  wouldRecommend?: boolean;
  notes?: string;
}

/** Record a post-booking debrief. Upserts on (booking, party) so a re-record wins. */
export async function recordDebrief(app: FastifyInstance, input: RecordDebriefInput, actor: PilotActor) {
  const booking = await app.prisma.booking.findUnique({ where: { id: input.bookingId } });
  if (!booking) throw conflict("Booking not found");

  const row = await app.prisma.pilotDebrief.upsert({
    where: { bookingId_partyType: { bookingId: input.bookingId, partyType: input.partyType } },
    update: { rating: input.rating, wouldRecommend: input.wouldRecommend, notes: input.notes ?? null, recordedById: actor.userId },
    create: {
      bookingId: input.bookingId,
      partyType: input.partyType,
      rating: input.rating,
      wouldRecommend: input.wouldRecommend ?? null,
      notes: input.notes ?? null,
      recordedById: actor.userId,
    },
  });

  await app.audit.record({
    actorUserId: actor.userId,
    action: "pilot.debrief_recorded",
    entityType: "PilotDebrief",
    entityId: row.id,
    after: { bookingId: row.bookingId, partyType: row.partyType, rating: row.rating },
    requestId: actor.requestId,
    ip: actor.ip,
    userAgent: actor.userAgent,
  });
  await app.track.event({
    event: "pilot_debrief_recorded",
    actorUserId: actor.userId,
    cityId: booking.cityId,
    properties: { bookingId: row.bookingId, partyType: row.partyType, rating: row.rating, wouldRecommend: row.wouldRecommend },
  });

  return row;
}

export async function listDebriefs(app: FastifyInstance, opts: { bookingId?: string; limit?: number } = {}) {
  return app.prisma.pilotDebrief.findMany({
    where: opts.bookingId ? { bookingId: opts.bookingId } : undefined,
    orderBy: { createdAt: "desc" },
    take: opts.limit ?? 50,
  });
}

// --- Manual interventions -------------------------------------------------

export interface RecordInterventionInput {
  bookingId?: string;
  kind: string;
  summary: string;
  detail?: string;
}

/** Record a manual intervention / exception (Phase 8: "record every…"). */
export async function recordIntervention(app: FastifyInstance, input: RecordInterventionInput, actor: PilotActor) {
  if (input.bookingId) {
    const booking = await app.prisma.booking.findUnique({ where: { id: input.bookingId } });
    if (!booking) throw conflict("Booking not found");
  }
  const row = await app.prisma.pilotIntervention.create({
    data: {
      bookingId: input.bookingId ?? null,
      kind: input.kind,
      summary: input.summary,
      detail: input.detail ?? null,
      actorUserId: actor.userId,
    },
  });

  await app.audit.record({
    actorUserId: actor.userId,
    action: "pilot.intervention_logged",
    entityType: "PilotIntervention",
    entityId: row.id,
    after: { bookingId: row.bookingId, kind: row.kind, summary: row.summary },
    requestId: actor.requestId,
    ip: actor.ip,
    userAgent: actor.userAgent,
  });
  await app.track.event({
    event: "pilot_intervention_logged",
    actorUserId: actor.userId,
    properties: { bookingId: row.bookingId, kind: row.kind },
  });

  return row;
}

export async function listInterventions(app: FastifyInstance, opts: { bookingId?: string; kind?: string; limit?: number } = {}) {
  return app.prisma.pilotIntervention.findMany({
    where: {
      ...(opts.bookingId ? { bookingId: opts.bookingId } : {}),
      ...(opts.kind ? { kind: opts.kind } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: opts.limit ?? 50,
  });
}

// --- Console overview -----------------------------------------------------

/** Everything the pilot console needs in one read. */
export async function pilotOverview(app: FastifyInstance) {
  const [config, scorecard, interventions, debriefs, completedBookings, debriefedBookings] = await Promise.all([
    getPilotConfigRow(app),
    pilotScorecard(app),
    listInterventions(app, { limit: 25 }),
    listDebriefs(app, { limit: 25 }),
    app.prisma.booking.count({ where: { status: "COMPLETED" } }),
    app.prisma.pilotDebrief.groupBy({ by: ["bookingId"], _count: { _all: true } }),
  ]);

  return {
    config,
    scorecard,
    debriefCoverage: {
      completedBookings,
      debriefedBookings: debriefedBookings.length,
      outstanding: Math.max(0, completedBookings - debriefedBookings.length),
    },
    interventions,
    debriefs,
  };
}
