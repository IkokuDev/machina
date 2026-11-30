import type { FastifyInstance } from "fastify";
import {
  BOOKING_TRANSITIONS,
  canTransition,
  conflict,
  notFound,
  type BookingStatus,
} from "@abuja/shared";
import type { Prisma as DbPrisma } from "@abuja/db";
import type { AuthContext } from "../../plugins/auth.js";
import { dispatchNotification, renderTemplate } from "../../lib/notifications.js";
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

  const existing = await app.prisma.pDIOrder.findFirst({ where: { bookingId }, orderBy: { createdAt: "desc" } });
  const order = existing
    ? await app.prisma.pDIOrder.update({
        where: { id: existing.id },
        data: {
          technicianProfileId: input.technicianProfileId ?? existing.technicianProfileId,
          scheduledAt: input.scheduledAt ?? existing.scheduledAt,
          status: "SCHEDULED",
        },
      })
    : await app.prisma.pDIOrder.create({
        data: {
          bookingId,
          technicianProfileId: input.technicianProfileId ?? booking.technicianProfileId,
          scheduledAt: input.scheduledAt ?? booking.startAt,
          status: "SCHEDULED",
        },
      });

  if (booking.status === "PAID") {
    await transitionBooking(app, elevated(auth), bookingId, "PDI_PENDING", { reason: "PDI scheduled" });
  }
  await markMilestone(app, bookingId, "PDI_SCHEDULED", { completedById: auth.userId, occurredAt: input.scheduledAt });

  if (order.technicianProfileId) {
    const tech = await app.prisma.technicianProfile.findUnique({ where: { id: order.technicianProfileId } });
    if (tech?.phoneE164) {
      const template = await app.prisma.notificationTemplate.findUnique({
        where: { key_channel: { key: "pdi.scheduled", channel: "WHATSAPP" } },
      });
      await dispatchNotification(app, {
        channel: "WHATSAPP",
        to: tech.phoneE164,
        body: renderTemplate(template?.body ?? "PDI for booking {{reference}} scheduled. Complete the checklist: {{link}}", {
          reference: booking.reference,
          link: `${env.WEB_PUBLIC_URL}/pdi/${order.id}`,
        }),
        templateKey: "pdi.scheduled",
        relatedType: "Booking",
        relatedId: bookingId,
      });
    }
  }

  await app.audit.record({
    actorUserId: auth.userId,
    action: "pdi.scheduled",
    entityType: "PDIOrder",
    entityId: order.id,
    after: { bookingId, technicianProfileId: order.technicianProfileId, scheduledAt: order.scheduledAt },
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
  },
) {
  const booking = await loadBooking(app, auth, bookingId);
  const occurredOn = new Date(Date.UTC(input.occurredOn.getUTCFullYear(), input.occurredOn.getUTCMonth(), input.occurredOn.getUTCDate()));

  const data = {
    status: input.status,
    hoursWorked: input.hoursWorked ?? 0,
    hourMeterReading: input.hourMeterReading ?? null,
    standbyReason: input.standbyReason ?? null,
    breakdownNote: input.breakdownNote ?? null,
    notes: input.notes ?? null,
    photoAssetId: input.photoAssetId ?? null,
    clientGeneratedId: input.clientGeneratedId ?? null,
    submittedById: auth.userId,
    syncState: "SYNCED" as const,
    submittedAt: new Date(),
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
