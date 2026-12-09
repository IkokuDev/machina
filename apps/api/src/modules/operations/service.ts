import type { FastifyInstance } from "fastify";
import {
  BOOKING_TRANSITIONS,
  canTransition,
  conflict,
  forbidden,
  notFound,
  type BookingStatus,
} from "@abuja/shared";
import type { Prisma as DbPrisma } from "@abuja/db";
import type { AuthContext } from "../../plugins/auth.js";
import { dispatchNotification, renderTemplate } from "../../lib/notifications.js";
import {
  isLateSync,
  normalizeCheckIn,
  planBatch,
  type NormalizedCheckIn,
  type RawCheckInItem,
} from "../../lib/offline/index.js";
import { parseCheckInSms } from "../../lib/offline/sms.js";
import { pdiDeepLink } from "../../lib/deep-links.js";
import { technicianEligibility } from "../../lib/technician-eligibility.js";
import { env } from "../../env.js";
import { loadBooking, transitionBooking, type MilestoneStep } from "../bookings/service.js";

/**
 * Operations module (Phase 6): pre-delivery inspection, the dispatch milestone
 * chain, daily check-ins, breakdown handling and disputes (brief §5.6, §5.7).
 *
 * Operations are performed by suppliers, operators, lowbed providers and
 * technicians — never the booking's customer — so route permissions (not the
 * customer-ownership check) are the authorising gate here. Transitions are
 * driven with an elevated context for that reason.
 */

function elevated(auth: AuthContext): AuthContext {
  return { ...auth, isPlatformStaff: true };
}

/** Booking status each dispatch step advances the booking to, when legal. */
const MILESTONE_TARGET: Partial<Record<MilestoneStep, BookingStatus>> = {
  PDI_SCHEDULED: "PDI_PENDING",
  PDI_PASSED: "DISPATCH_READY",
  MACHINE_DEPARTED: "IN_TRANSIT",
  MACHINE_ARRIVED: "DELIVERED",
  RENTAL_ACTIVE: "ACTIVE",
};

async function advanceForStep(
  app: FastifyInstance,
  auth: AuthContext,
  bookingId: string,
  step: MilestoneStep,
  reason: string,
) {
  const target = MILESTONE_TARGET[step];
  if (!target) return;
  const booking = await app.prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
  if (booking.status === target) return;
  if (!canTransition(BOOKING_TRANSITIONS, booking.status as BookingStatus, target)) return;
  await transitionBooking(app, elevated(auth), bookingId, target, { reason });
}

async function markMilestone(
  app: FastifyInstance,
  bookingId: string,
  step: MilestoneStep,
  data: { notes?: string; evidence?: Record<string, unknown>; occurredAt?: Date; completedById?: string },
) {
  const milestone = await app.prisma.bookingMilestone.findUnique({
    where: { bookingId_step: { bookingId, step } },
  });
  if (!milestone) throw notFound(`Milestone ${step} is not part of this booking`);
  return app.prisma.bookingMilestone.update({
    where: { id: milestone.id },
    data: {
      status: "COMPLETED",
      completedAt: data.occurredAt ?? new Date(),
      completedById: data.completedById ?? null,
      notes: data.notes ?? milestone.notes,
      evidenceJson: (data.evidence ?? milestone.evidenceJson ?? undefined) as DbPrisma.InputJsonValue | undefined,
    },
  });
}

/** Create or refresh the most recent PDI order for a booking. */
async function upsertPdiOrder(
  app: FastifyInstance,
  booking: { id: string; technicianProfileId: string | null; startAt: Date },
  input: { technicianProfileId?: string; scheduledAt?: Date },
) {
  const existing = await app.prisma.pDIOrder.findFirst({
    where: { bookingId: booking.id },
    orderBy: { createdAt: "desc" },
  });
  return existing
    ? app.prisma.pDIOrder.update({
        where: { id: existing.id },
        data: {
          technicianProfileId: input.technicianProfileId ?? existing.technicianProfileId,
          scheduledAt: input.scheduledAt ?? existing.scheduledAt,
          status: "SCHEDULED",
        },
      })
    : app.prisma.pDIOrder.create({
        data: {
          bookingId: booking.id,
          technicianProfileId: input.technicianProfileId ?? booking.technicianProfileId,
          scheduledAt: input.scheduledAt ?? booking.startAt,
          status: "SCHEDULED",
        },
      });
}

/** Notify the assigned technician that a PDI is scheduled (no-op without a phone). */
async function notifyPdiScheduled(
  app: FastifyInstance,
  booking: { id: string; reference: string },
  order: { id: string; technicianProfileId: string | null; scheduledAt: Date | null },
) {
  if (!order.technicianProfileId) return;
  const tech = await app.prisma.technicianProfile.findUnique({ where: { id: order.technicianProfileId } });
  if (!tech?.phoneE164) return;
  const template = await app.prisma.notificationTemplate.findUnique({
    where: { key_channel: { key: "pdi.scheduled", channel: "WHATSAPP" } },
  });
  // The seed template renders `{{scheduledAt}}`; supply it so the message never
  // reads "scheduled for .". The order always carries a scheduled time, but fall
  // back to a readable phrase if it is ever null.
  const scheduledAt = order.scheduledAt
    ? `${order.scheduledAt.toISOString().slice(0, 16).replace("T", " ")} UTC`
    : "the agreed time";
  await dispatchNotification(app, {
    channel: "WHATSAPP",
    to: tech.phoneE164,
    body: renderTemplate(template?.body ?? "PDI for booking {{reference}} scheduled. Complete the checklist: {{link}}", {
      reference: booking.reference,
      scheduledAt,
      // The destination route authenticates the visitor, so a forwarded link
      // reveals nothing on its own (pilot hardening, Part 2).
      link: pdiDeepLink(env.WEB_PUBLIC_URL, order.id),
    }),
    templateKey: "pdi.scheduled",
    relatedType: "Booking",
    relatedId: booking.id,
  });
}

/** Schedule (or re-schedule) the pre-delivery inspection for a paid booking. */
export async function schedulePdi(
  app: FastifyInstance,
  auth: AuthContext,
  bookingId: string,
  input: { technicianProfileId?: string; scheduledAt?: Date },
) {
  const booking = await loadBooking(app, auth, bookingId);
  if (["CANCELLED", "REFUNDED", "DECLINED", "EXPIRED", "COMPLETED"].includes(booking.status)) {
    throw conflict(`A ${booking.status} booking cannot be scheduled for PDI`);
  }

  // Server-side eligibility (pilot hardening, Part 4 §10). An unverified,
  // suspended, credential-expired or already-committed technician can never be
  // assigned to an inspection, whatever the caller's UI offered. Enforced for
  // the technician being assigned *and* for one already carried over from the
  // booking, so a stale selection is caught at assignment time.
  const technicianProfileId = input.technicianProfileId ?? booking.technicianProfileId;
  if (technicianProfileId) {
    const eligibility = await technicianEligibility(app, technicianProfileId, {
      excludeBookingId: booking.id,
      window: { startAt: booking.startAt, endAt: booking.endAt },
    });
    if (!eligibility.eligible) {
      throw conflict("The selected technician is not eligible for this inspection", {
        code: "TECHNICIAN_NOT_ELIGIBLE",
        issues: eligibility.issues,
      });
    }
  }

  const order = await upsertPdiOrder(app, booking, input);

  if (booking.status === "PAID") {
    await transitionBooking(app, elevated(auth), bookingId, "PDI_PENDING", { reason: "PDI scheduled" });
  }
  await markMilestone(app, bookingId, "PDI_SCHEDULED", { completedById: auth.userId, occurredAt: input.scheduledAt });
  await notifyPdiScheduled(app, booking, order);

  await app.audit.record({
    actorUserId: auth.userId,
    action: "pdi.scheduled",
    entityType: "PDIOrder",
    entityId: order.id,
    after: { bookingId, technicianProfileId: order.technicianProfileId, scheduledAt: order.scheduledAt },
  });

  return order;
}

/**
 * Automatically raise the pre-delivery inspection for a booking whose policy
 * (or the customer's quote) requires one, and move it into PDI_PENDING. Called
 * the moment payment settles (brief §4): a `pdiRequired` flag on its own is not
 * enough, because an inspection that is never created is an inspection that
 * never happens. Idempotent — a booking that already carries a PDI order is
 * left untouched, so a replayed webhook cannot create a second inspection.
 */
export async function ensureRequiredPdi(
  app: FastifyInstance,
  bookingId: string,
  opts: { reason?: string } = {},
) {
  const booking = await app.prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking || !booking.pdiRequired) return null;

  const existing = await app.prisma.pDIOrder.findFirst({ where: { bookingId } });
  if (existing) return existing;

  const order = await upsertPdiOrder(app, booking, {});
  await markMilestone(app, bookingId, "PDI_SCHEDULED", { occurredAt: booking.startAt });
  if (booking.status === "PAID") {
    await transitionBooking(app, null, bookingId, "PDI_PENDING", {
      reason: opts.reason ?? "pre-delivery inspection required by policy",
    });
  }
  await notifyPdiScheduled(app, booking, order);

  await app.audit.record({
    action: "pdi.auto_created",
    entityType: "PDIOrder",
    entityId: order.id,
    after: { bookingId, technicianProfileId: order.technicianProfileId, reason: opts.reason ?? null },
    sourceChannel: "SYSTEM",
  });
  await app.track.event({ event: "pdi_auto_created", cityId: booking.cityId, properties: { bookingId } });

  return order;
}

/**
 * Formally waive a required pre-delivery inspection (brief §4). A waiver is an
 * *authorised* override: the reason and the approving user are recorded, the
 * PDI order is marked WAIVED, and only then may the booking reach dispatch. A
 * PDI-required booking can therefore never become dispatch-ready without either
 * a passed inspection or this recorded override.
 */
export async function waivePdi(
  app: FastifyInstance,
  auth: AuthContext,
  bookingId: string,
  input: { reason: string },
) {
  const booking = await loadBooking(app, auth, bookingId);
  if (!booking.pdiRequired) {
    throw conflict("This booking does not require a pre-delivery inspection");
  }

  const existing = await app.prisma.pDIOrder.findFirst({
    where: { bookingId },
    orderBy: { createdAt: "desc" },
  });
  const waiver = {
    status: "WAIVED" as const,
    waiverReason: input.reason,
    approvedById: auth.userId,
    completedAt: new Date(),
  };
  const order = existing
    ? await app.prisma.pDIOrder.update({ where: { id: existing.id }, data: waiver })
    : await app.prisma.pDIOrder.create({ data: { bookingId, scheduledAt: booking.startAt, ...waiver } });

  await markMilestone(app, bookingId, "PDI_PASSED", {
    completedById: auth.userId,
    notes: `PDI waived: ${input.reason}`,
  });
  if (booking.status === "PDI_PENDING") {
    await transitionBooking(app, elevated(auth), bookingId, "DISPATCH_READY", {
      reason: `PDI waived: ${input.reason}`,
      override: true,
    });
  }

  await app.audit.record({
    actorUserId: auth.userId,
    action: "pdi.waived",
    entityType: "PDIOrder",
    entityId: order.id,
    after: { bookingId, reason: input.reason, approvedById: auth.userId },
  });
  await app.track.event({
    event: "pdi_waived",
    actorUserId: auth.userId,
    cityId: booking.cityId,
    properties: { bookingId, reason: input.reason },
  });

  return order;
}

/** Submit a PDI checklist. A pass advances the booking to dispatch-ready. */
export async function submitPdi(
  app: FastifyInstance,
  auth: AuthContext,
  pdiOrderId: string,
  input: { summary?: string; items: { code: string; label: string; passed: boolean; note?: string; assetId?: string }[] },
) {
  const order = await app.prisma.pDIOrder.findUnique({ where: { id: pdiOrderId } });
  if (!order) throw notFound("PDI order not found");
  const booking = await app.prisma.booking.findUniqueOrThrow({ where: { id: order.bookingId } });

  const passed = input.items.every((i) => i.passed);
  const resultJson = {
    passed,
    failed: input.items.filter((i) => !i.passed).map((i) => i.code),
    total: input.items.length,
  };

  await app.prisma.$transaction([
    app.prisma.pDIChecklistItem.deleteMany({ where: { pdiOrderId } }),
    app.prisma.pDIChecklistItem.createMany({
      data: input.items.map((item, index) => ({
        pdiOrderId,
        code: item.code,
        label: item.label,
        passed: item.passed,
        note: item.note ?? null,
        assetId: item.assetId ?? null,
        sortOrder: index,
      })),
    }),
    app.prisma.pDIOrder.update({
      where: { id: pdiOrderId },
      data: {
        status: passed ? "PASSED" : "FAILED",
        summary: input.summary ?? order.summary,
        resultJson: resultJson as DbPrisma.InputJsonValue,
        startedAt: order.startedAt ?? new Date(),
        completedAt: new Date(),
        approvedById: auth.userId,
      },
    }),
  ]);

  if (passed) {
    await markMilestone(app, order.bookingId, "PDI_PASSED", { completedById: auth.userId });
    if (booking.status === "PDI_PENDING") {
      await transitionBooking(app, elevated(auth), order.bookingId, "DISPATCH_READY", { reason: "PDI passed" });
    }
  } else if (booking.status === "PDI_PENDING") {
    await transitionBooking(app, elevated(auth), order.bookingId, "PDI_FAILED", { reason: "PDI failed" });
  }

  await app.audit.record({
    actorUserId: auth.userId,
    action: passed ? "pdi.passed" : "pdi.failed",
    entityType: "PDIOrder",
    entityId: pdiOrderId,
    before: { status: order.status },
    after: { status: passed ? "PASSED" : "FAILED" },
    reason: input.summary,
  });
  await app.track.event({
    event: passed ? "pdi_passed" : "pdi_failed",
    actorUserId: auth.userId,
    cityId: booking.cityId,
    properties: { bookingId: booking.id },
  });

  return app.prisma.pDIOrder.findUniqueOrThrow({ where: { id: pdiOrderId }, include: { checklist: true } });
}

// ---------------------------------------------------------------------------
// Technician-facing pre-delivery inspection (pilot hardening, Parts 2 & 3)
// ---------------------------------------------------------------------------

/**
 * The shape the technician workspace reads. It joins the booking, machine and
 * checklist a technician needs to carry out the inspection, but never another
 * organisation's rows: access is decided on the server by `assertPdiReadable`
 * (and `technicianProfileIdsForUser` for the list), not by the caller's UI.
 */
const PDI_ORDER_INCLUDE = {
  booking: {
    select: {
      id: true,
      reference: true,
      status: true,
      startAt: true,
      endAt: true,
      siteAddress: true,
      cityId: true,
      pdiRequired: true,
      machine: {
        select: {
          id: true,
          title: true,
          category: { select: { code: true, name: true } },
          class: { select: { code: true, name: true } },
        },
      },
    },
  },
  checklist: { orderBy: { sortOrder: "asc" as const } },
};

/** The technician profiles linked to a signed-in user (a user may hold several). */
async function technicianProfileIdsForUser(app: FastifyInstance, userId: string): Promise<string[]> {
  const profiles = await app.prisma.technicianProfile.findMany({ where: { userId }, select: { id: true } });
  return profiles.map((p) => p.id);
}

/** True when the signed-in user is the technician this inspection is assigned to. */
async function isAssignedTechnician(
  app: FastifyInstance,
  auth: AuthContext,
  order: { technicianProfileId: string | null },
): Promise<boolean> {
  if (!order.technicianProfileId) return false;
  const tech = await app.prisma.technicianProfile.findUnique({
    where: { id: order.technicianProfileId },
    select: { userId: true },
  });
  return Boolean(tech?.userId && tech.userId === auth.userId);
}

/** Server-side read gate: assigned technician, platform oversight, or the booking's own customer. */
async function assertPdiReadable(
  app: FastifyInstance,
  auth: AuthContext,
  order: { bookingId: string; technicianProfileId: string | null },
): Promise<void> {
  if (auth.isPlatformStaff) return;
  if (await isAssignedTechnician(app, auth, order)) return;
  // A customer / participant of the booking may read its own inspection; loadBooking
  // throws a 403 when the caller has no relationship to the booking.
  await loadBooking(app, auth, order.bookingId);
}

/**
 * List the inspections assigned to the signed-in technician. Platform staff see
 * the open queue across tenants for oversight; everyone else only ever sees rows
 * whose `technicianProfileId` belongs to one of their own technician profiles.
 */
export async function listAssignedPdi(app: FastifyInstance, auth: AuthContext) {
  if (auth.isPlatformStaff) {
    return app.prisma.pDIOrder.findMany({
      where: { status: { in: ["SCHEDULED", "IN_PROGRESS"] } },
      include: PDI_ORDER_INCLUDE,
      orderBy: [{ status: "asc" }, { scheduledAt: "asc" }],
      take: 200,
    });
  }

  const profileIds = await technicianProfileIdsForUser(app, auth.userId);
  if (profileIds.length === 0) return [];
  return app.prisma.pDIOrder.findMany({
    where: { technicianProfileId: { in: profileIds } },
    include: PDI_ORDER_INCLUDE,
    orderBy: [{ status: "asc" }, { scheduledAt: "asc" }],
    take: 200,
  });
}

/** A single inspection the caller is allowed to read. */
export async function getPdiOrderForActor(app: FastifyInstance, auth: AuthContext, pdiOrderId: string) {
  const order = await app.prisma.pDIOrder.findUnique({
    where: { id: pdiOrderId },
    include: PDI_ORDER_INCLUDE,
  });
  if (!order) throw notFound("PDI order not found");
  await assertPdiReadable(app, auth, order);
  return order;
}

/**
 * Accept/start a scheduled inspection: the smallest safe transition
 * `SCHEDULED → IN_PROGRESS` (pilot hardening, Part 3). Idempotent — repeating
 * the call returns the already-started order without a second audit event or a
 * rewritten `startedAt`. Only the assigned technician (or platform oversight)
 * may start it, and only a live, still-scheduled inspection is startable.
 */
export async function acceptPdi(app: FastifyInstance, auth: AuthContext, pdiOrderId: string) {
  const order = await app.prisma.pDIOrder.findUnique({ where: { id: pdiOrderId } });
  if (!order) throw notFound("PDI order not found");

  // Idempotent: an inspection already under way is returned unchanged.
  if (order.status === "IN_PROGRESS") {
    return app.prisma.pDIOrder.findUniqueOrThrow({ where: { id: pdiOrderId }, include: PDI_ORDER_INCLUDE });
  }
  if (order.status !== "SCHEDULED") {
    throw conflict(`A ${order.status} inspection cannot be accepted`, { code: "PDI_NOT_ACCEPTABLE" });
  }

  const booking = await app.prisma.booking.findUniqueOrThrow({ where: { id: order.bookingId } });
  if (["CANCELLED", "REFUNDED", "EXPIRED"].includes(booking.status)) {
    throw conflict(`This booking is ${booking.status}; its inspection can no longer be started`, {
      code: "PDI_BOOKING_CLOSED",
    });
  }

  // Only the assigned technician may start the inspection; platform staff retain
  // an explicit oversight override (existing policy), never the technician role alone.
  if (!auth.isPlatformStaff && !(await isAssignedTechnician(app, auth, order))) {
    throw forbidden("Only the technician assigned to this inspection can accept it");
  }

  // Guarded write: if another request starts it first, we lose the race cleanly
  // and return the started order rather than writing a second event.
  const started = await app.prisma.pDIOrder.updateMany({
    where: { id: pdiOrderId, status: "SCHEDULED" },
    data: { status: "IN_PROGRESS", startedAt: order.startedAt ?? new Date() },
  });
  if (started.count === 0) {
    return app.prisma.pDIOrder.findUniqueOrThrow({ where: { id: pdiOrderId }, include: PDI_ORDER_INCLUDE });
  }

  await app.audit.record({
    actorUserId: auth.userId,
    action: "pdi.started",
    entityType: "PDIOrder",
    entityId: pdiOrderId,
    before: { status: order.status },
    after: { status: "IN_PROGRESS" },
    sourceChannel: "API",
  });
  await app.track.event({
    event: "pdi_started",
    actorUserId: auth.userId,
    cityId: booking.cityId,
    properties: { bookingId: order.bookingId, pdiOrderId },
  });

  return app.prisma.pDIOrder.findUniqueOrThrow({ where: { id: pdiOrderId }, include: PDI_ORDER_INCLUDE });
}

/** Complete one step of the 12-step dispatch chain. */
export async function completeMilestone(
  app: FastifyInstance,
  auth: AuthContext,
  bookingId: string,
  step: MilestoneStep,
  input: { notes?: string; evidence?: Record<string, unknown>; occurredAt?: Date },
) {
  await loadBooking(app, auth, bookingId);
  const milestone = await markMilestone(app, bookingId, step, {
    notes: input.notes,
    evidence: input.evidence,
    occurredAt: input.occurredAt,
    completedById: auth.userId,
  });
  await advanceForStep(app, auth, bookingId, step, `milestone ${step}`);

  await app.audit.record({
    actorUserId: auth.userId,
    action: "dispatch.milestone_completed",
    entityType: "BookingMilestone",
    entityId: milestone.id,
    after: { bookingId, step, status: milestone.status },
  });
  await app.track.event({
    event: "dispatch_milestone_completed",
    actorUserId: auth.userId,
    properties: { bookingId, step },
  });

  return milestone;
}

/** Record or update a day's operational check-in (offline-safe via upsert). */
export async function recordDailyCheckIn(
  app: FastifyInstance,
  auth: AuthContext,
  bookingId: string,
  input: {
    occurredOn: Date;
    status: "ACTIVE_WORK" | "CLIENT_STANDBY" | "MACHINE_BREAKDOWN";
    hoursWorked?: number;
    hourMeterReading?: number | null;
    standbyReason?: string;
    breakdownNote?: string;
    notes?: string;
    photoAssetId?: string;
    clientGeneratedId?: string;
    /** Device capture time; when set, enables late-sync review (Workstream J). */
    clientSubmittedAt?: Date | null;
    /** Where this record entered: API (default), WEB, SYNC, SMS_FALLBACK. */
    sourceChannel?: string;
  },
) {
  const booking = await loadBooking(app, auth, bookingId);
  const occurredOn = new Date(Date.UTC(input.occurredOn.getUTCFullYear(), input.occurredOn.getUTCMonth(), input.occurredOn.getUTCDate()));
  const receivedAt = new Date();

  const data = {
    status: input.status,
    hoursWorked: input.hoursWorked ?? 0,
    hourMeterReading: input.hourMeterReading ?? null,
    standbyReason: input.standbyReason ?? null,
    breakdownNote: input.breakdownNote ?? null,
    notes: input.notes ?? null,
    photoAssetId: input.photoAssetId ?? null,
    clientGeneratedId: input.clientGeneratedId ?? null,
    clientSubmittedAt: input.clientSubmittedAt ?? null,
    lateSync: isLateSync(input.clientSubmittedAt ?? null, receivedAt, env.CHECKIN_LATE_SYNC_HOURS * 3_600_000),
    sourceChannel: input.sourceChannel ?? "API",
    submittedById: auth.userId,
    syncState: "SYNCED" as const,
    submittedAt: receivedAt,
  };

  const checkIn = await app.prisma.dailyCheckIn.upsert({
    where: { bookingId_occurredOn: { bookingId, occurredOn } },
    create: { bookingId, occurredOn, ...data },
    update: data,
  });

  // A breakdown check-in opens an incident and moves the booking to BREAKDOWN.
  if (input.status === "MACHINE_BREAKDOWN") {
    const open = await app.prisma.breakdownIncident.findFirst({ where: { bookingId, status: { in: ["OPEN", "INVESTIGATING"] } } });
    if (!open) {
      await app.prisma.breakdownIncident.create({
        data: {
          bookingId,
          reportedById: auth.userId,
          occurredAt: occurredOn,
          description: input.breakdownNote ?? "Breakdown reported via daily check-in",
          status: "OPEN",
        },
      });
      if (canTransition(BOOKING_TRANSITIONS, booking.status as BookingStatus, "BREAKDOWN")) {
        await transitionBooking(app, elevated(auth), bookingId, "BREAKDOWN", { reason: "daily check-in breakdown" });
      }
    }
  }

  await app.track.event({
    event: "daily_check_in_submitted",
    actorUserId: auth.userId,
    cityId: booking.cityId,
    properties: { bookingId, status: input.status },
  });

  return checkIn;
}

// ---------------------------------------------------------------------------
// Offline / low-bandwidth check-in sync (Workstream J)
// ---------------------------------------------------------------------------

export interface SyncItemOutcome {
  /** Position of the item in the batch the client sent. */
  index: number;
  clientGeneratedId: string | null;
  occurredOn: string;
  outcome: "applied" | "updated" | "duplicate" | "merged" | "rejected";
  checkInId: string | null;
  lateSync: boolean;
  /** Present for `rejected` and for the no-write outcomes. */
  reason?: string;
}

export interface SyncCheckInResult {
  bookingId: string;
  receivedAt: string;
  applied: number;
  updated: number;
  duplicates: number;
  merged: number;
  rejected: number;
  late: number;
  results: SyncItemOutcome[];
}

/**
 * Idempotent batch ingest for check-ins captured while offline (Workstream J).
 *
 * A device replays its whole queue on every reconnect, so the contract is
 * "apply each item at most once": an item whose `clientGeneratedId` is already
 * stored is reported as a duplicate and produces no side effects, and a new item
 * for a day already synced supersedes it (last device capture wins). The pure
 * normalise/dedupe/merge step lives in `lib/offline` so this stays a thin loop.
 */
export async function syncDailyCheckIns(
  app: FastifyInstance,
  auth: AuthContext,
  bookingId: string,
  rawItems: RawCheckInItem[],
  opts: { sourceChannel?: string } = {},
): Promise<SyncCheckInResult> {
  const booking = await loadBooking(app, auth, bookingId); // authorises; 404s if absent
  const receivedAt = new Date();

  // Normalise, remembering where each survivor came from in the caller's batch.
  const normalized: NormalizedCheckIn[] = [];
  const originIndex: number[] = [];
  const results: SyncItemOutcome[] = [];
  rawItems.forEach((raw, index) => {
    const parsed = normalizeCheckIn(raw);
    if (!parsed.ok) {
      results.push({
        index,
        clientGeneratedId: raw.clientGeneratedId ?? null,
        occurredOn: "",
        outcome: "rejected",
        checkInId: null,
        lateSync: false,
        reason: parsed.reason,
      });
      return;
    }
    normalized.push(parsed.value);
    originIndex.push(index);
  });

  const plan = planBatch(normalized);
  const push = (
    pos: number,
    outcome: SyncItemOutcome["outcome"],
    checkInId: string | null,
    late: boolean,
    reason?: string,
  ): void => {
    const item = normalized[pos]!;
    results.push({
      index: originIndex[pos]!,
      clientGeneratedId: item.clientGeneratedId,
      occurredOn: item.occurredOn.toISOString().slice(0, 10),
      outcome,
      checkInId,
      lateSync: late,
      ...(reason ? { reason } : {}),
    });
  };

  // Items dropped inside the batch itself never touch the database.
  for (const pos of plan.duplicates) {
    push(pos, "duplicate", null, false, "repeated clientGeneratedId within this batch");
  }
  for (const pos of plan.merged) {
    push(pos, "merged", null, false, "superseded by a later item for the same day");
  }

  let applied = 0;
  let updated = 0;
  // In-batch exact replays are duplicates too; count them alongside any
  // already-synced record the loop below recognises.
  let duplicates = plan.duplicates.length;
  let late = 0;

  for (const { index: pos } of plan.accepted) {
    const item = normalized[pos]!;
    const existing = await app.prisma.dailyCheckIn.findUnique({
      where: { bookingId_occurredOn: { bookingId, occurredOn: item.occurredOn } },
    });

    // Exact replay of an already-synced record: no write, no side effects.
    if (item.clientGeneratedId && existing?.clientGeneratedId === item.clientGeneratedId) {
      duplicates += 1;
      push(pos, "duplicate", existing.id, existing.lateSync, "already synced");
      continue;
    }

    const checkIn = await recordDailyCheckIn(app, auth, bookingId, {
      occurredOn: item.occurredOn,
      status: item.status,
      hoursWorked: item.hoursWorked,
      hourMeterReading: item.hourMeterReading,
      standbyReason: item.standbyReason ?? undefined,
      breakdownNote: item.breakdownNote ?? undefined,
      notes: item.notes ?? undefined,
      photoAssetId: item.photoAssetId ?? undefined,
      clientGeneratedId: item.clientGeneratedId ?? undefined,
      clientSubmittedAt: item.clientSubmittedAt,
      sourceChannel: opts.sourceChannel ?? "SYNC",
    });

    if (existing) updated += 1;
    else applied += 1;
    if (checkIn.lateSync) late += 1;
    push(pos, existing ? "updated" : "applied", checkIn.id, checkIn.lateSync);
  }

  results.sort((a, b) => a.index - b.index);

  await app.audit.record({
    actorUserId: auth.userId,
    action: "check_in.synced",
    entityType: "Booking",
    entityId: bookingId,
    after: { reference: booking.reference, applied, updated, duplicates, merged: plan.merged.length, rejected: results.filter((r) => r.outcome === "rejected").length, late },
  });
  await app.track.event({
    event: "check_in_sync_batch",
    actorUserId: auth.userId,
    cityId: booking.cityId,
    properties: {
      bookingId,
      applied,
      updated,
      duplicates,
      merged: plan.merged.length,
      rejected: results.filter((r) => r.outcome === "rejected").length,
      late,
    },
  });

  return {
    bookingId,
    receivedAt: receivedAt.toISOString(),
    applied,
    updated,
    duplicates,
    merged: plan.merged.length,
    rejected: results.filter((r) => r.outcome === "rejected").length,
    late,
    results,
  };
}

export interface SmsCheckInOutcome {
  ok: boolean;
  duplicate?: boolean;
  bookingId?: string;
  bookingReference?: string;
  checkInId?: string;
  reason?: string;
}

/**
 * A system actor for calls that arrive from a channel with no signed-in user
 * (an inbound SMS). Platform-staff scope lets the check-in service resolve the
 * booking by reference without an ownership check; `submittedById` records the
 * synthetic id so the source is never mistaken for a real operator.
 */
const SMS_SYSTEM_USER = "system:sms";

function systemAuth(): AuthContext {
  return {
    userId: SMS_SYSTEM_USER,
    sessionId: "system",
    roles: [],
    orgRoles: [],
    activeOrganisationId: null,
    permissions: new Set(),
    platformPermissions: new Set(),
    organisationIds: [],
    isPlatformStaff: true,
  };
}

/**
 * Ingest a check-in that arrived as an SMS because the device had no data at all
 * (Workstream J). Idempotent on the provider's message id, so a redelivered SMS
 * cannot double-log the day.
 */
export async function recordCheckInFromSms(
  app: FastifyInstance,
  input: { messageId: string; from: string; body: string },
): Promise<SmsCheckInOutcome> {
  const parsed = parseCheckInSms(input.body);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };

  const booking = await app.prisma.booking.findFirst({ where: { reference: parsed.value.bookingReference } });
  if (!booking) return { ok: false, reason: `no booking found for reference ${parsed.value.bookingReference}` };

  const clientGeneratedId = `sms:${input.messageId}`;
  const existing = await app.prisma.dailyCheckIn.findFirst({
    where: { bookingId: booking.id, clientGeneratedId },
  });
  if (existing) {
    return {
      ok: true,
      duplicate: true,
      bookingId: booking.id,
      bookingReference: booking.reference,
      checkInId: existing.id,
    };
  }

  const checkIn = await recordDailyCheckIn(app, systemAuth(), booking.id, {
    occurredOn: parsed.value.occurredOn,
    status: parsed.value.status,
    hoursWorked: parsed.value.hoursWorked,
    hourMeterReading: parsed.value.hourMeterReading,
    breakdownNote: parsed.value.status === "MACHINE_BREAKDOWN" ? parsed.value.note ?? undefined : undefined,
    standbyReason: parsed.value.status === "CLIENT_STANDBY" ? parsed.value.note ?? undefined : undefined,
    notes: parsed.value.note ?? undefined,
    clientGeneratedId,
    clientSubmittedAt: new Date(),
    sourceChannel: "SMS_FALLBACK",
  });

  await app.audit.record({
    actorUserId: null,
    action: "check_in.sms_received",
    entityType: "Booking",
    entityId: booking.id,
    after: { reference: booking.reference, from: input.from, messageId: input.messageId, status: parsed.value.status },
    sourceChannel: "SMS",
  });
  await app.track.event({
    event: "check_in_sms_fallback",
    cityId: booking.cityId,
    properties: { bookingId: booking.id, status: parsed.value.status },
  });

  return {
    ok: true,
    duplicate: false,
    bookingId: booking.id,
    bookingReference: booking.reference,
    checkInId: checkIn.id,
  };
}

export async function reportBreakdown(
  app: FastifyInstance,
  auth: AuthContext,
  bookingId: string,
  input: { occurredAt: Date; category?: string; description: string; evidence?: Record<string, unknown> },
) {
  const booking = await loadBooking(app, auth, bookingId);
  const incident = await app.prisma.breakdownIncident.create({
    data: {
      bookingId,
      reportedById: auth.userId,
      occurredAt: input.occurredAt,
      category: input.category ?? null,
      description: input.description,
      status: "OPEN",
      evidenceJson: (input.evidence ?? undefined) as DbPrisma.InputJsonValue | undefined,
    },
  });

  if (canTransition(BOOKING_TRANSITIONS, booking.status as BookingStatus, "BREAKDOWN")) {
    await transitionBooking(app, elevated(auth), bookingId, "BREAKDOWN", { reason: input.description });
  }

  await app.audit.record({
    actorUserId: auth.userId,
    action: "breakdown.reported",
    entityType: "BreakdownIncident",
    entityId: incident.id,
    after: { bookingId, category: input.category },
  });
  await app.track.event({
    event: "breakdown_reported",
    actorUserId: auth.userId,
    cityId: booking.cityId,
    properties: { bookingId, category: input.category },
  });

  return incident;
}

export async function resolveBreakdown(
  app: FastifyInstance,
  auth: AuthContext,
  incidentId: string,
  input: { resolution: string; downtimeHours?: number },
) {
  const incident = await app.prisma.breakdownIncident.findUnique({ where: { id: incidentId } });
  if (!incident) throw notFound("Breakdown incident not found");

  const updated = await app.prisma.breakdownIncident.update({
    where: { id: incidentId },
    data: {
      status: "RESOLVED",
      resolution: input.resolution,
      downtimeHours: input.downtimeHours ?? incident.downtimeHours,
      resolvedById: auth.userId,
      resolvedAt: new Date(),
    },
  });

  const booking = await app.prisma.booking.findUniqueOrThrow({ where: { id: incident.bookingId } });
  if (booking.status === "BREAKDOWN") {
    await transitionBooking(app, elevated(auth), booking.id, "ACTIVE", { reason: "breakdown resolved" });
  }

  await app.audit.record({
    actorUserId: auth.userId,
    action: "breakdown.resolved",
    entityType: "BreakdownIncident",
    entityId: incidentId,
    after: { resolution: input.resolution, downtimeHours: input.downtimeHours ?? null },
  });

  return updated;
}

export async function openDispute(
  app: FastifyInstance,
  auth: AuthContext,
  bookingId: string,
  input: { category: string; description: string },
) {
  const booking = await app.prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking) throw notFound("Booking not found");
  if (!auth.isPlatformStaff && booking.customerUserId !== auth.userId) {
    // Suppliers / operators may also raise a dispute against their own booking.
    const participant = await app.prisma.bookingParticipant.findFirst({ where: { bookingId, userId: auth.userId } });
    if (!participant) throw conflict("You do not have access to this booking");
  }

  const dispute = await app.prisma.disputeCase.create({
    data: {
      bookingId,
      openedById: auth.userId,
      category: input.category,
      description: input.description,
      status: "OPEN",
    },
  });

  if (canTransition(BOOKING_TRANSITIONS, booking.status as BookingStatus, "DISPUTED")) {
    await transitionBooking(app, elevated(auth), bookingId, "DISPUTED", { reason: input.description });
  }

  await app.audit.record({
    actorUserId: auth.userId,
    action: "dispute.opened",
    entityType: "DisputeCase",
    entityId: dispute.id,
    after: { bookingId, category: input.category },
  });
  await app.track.event({
    event: "dispute_opened",
    actorUserId: auth.userId,
    cityId: booking.cityId,
    properties: { bookingId, category: input.category },
  });

  return dispute;
}

export async function resolveDispute(
  app: FastifyInstance,
  auth: AuthContext,
  disputeId: string,
  input: { status: "UNDER_REVIEW" | "RESOLVED" | "REJECTED" | "ESCALATED"; resolution?: string },
) {
  const dispute = await app.prisma.disputeCase.findUnique({ where: { id: disputeId } });
  if (!dispute) throw notFound("Dispute not found");

  const terminal = input.status === "RESOLVED" || input.status === "REJECTED";
  const updated = await app.prisma.disputeCase.update({
    where: { id: disputeId },
    data: {
      status: input.status,
      resolution: input.resolution ?? dispute.resolution,
      resolvedById: terminal ? auth.userId : null,
      resolvedAt: terminal ? new Date() : null,
    },
  });

  const booking = await app.prisma.booking.findUniqueOrThrow({ where: { id: dispute.bookingId } });
  if (terminal && booking.status === "DISPUTED" && input.status === "RESOLVED") {
    if (canTransition(BOOKING_TRANSITIONS, booking.status, "COMPLETED")) {
      await transitionBooking(app, elevated(auth), booking.id, "COMPLETED", { reason: input.resolution ?? "dispute resolved" });
    }
  }

  await app.audit.record({
    actorUserId: auth.userId,
    action: "dispute.updated",
    entityType: "DisputeCase",
    entityId: disputeId,
    before: { status: dispute.status },
    after: { status: input.status },
    reason: input.resolution,
  });

  return updated;
}

/** Aggregate operational record for a booking (used by the ops board). */
export async function operationsForBooking(app: FastifyInstance, bookingId: string) {
  const [pdiOrders, checkIns, incidents, disputes, milestones] = await Promise.all([
    app.prisma.pDIOrder.findMany({ where: { bookingId }, include: { checklist: true }, orderBy: { createdAt: "desc" } }),
    app.prisma.dailyCheckIn.findMany({ where: { bookingId }, orderBy: { occurredOn: "desc" } }),
    app.prisma.breakdownIncident.findMany({ where: { bookingId }, orderBy: { occurredAt: "desc" } }),
    app.prisma.disputeCase.findMany({ where: { bookingId }, orderBy: { createdAt: "desc" } }),
    app.prisma.bookingMilestone.findMany({ where: { bookingId }, orderBy: { sortOrder: "asc" } }),
  ]);
  return { pdiOrders, checkIns, incidents, disputes, milestones };
}
