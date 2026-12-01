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
