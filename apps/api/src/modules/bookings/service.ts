import type { FastifyInstance } from "fastify";
import { assertTransition, BOOKING_TRANSITIONS, conflict, forbidden, notFound, type BookingStatus } from "@abuja/shared";
import { env } from "../../env.js";
import type { AuthContext } from "../../plugins/auth.js";
import { bookingReference, secureToken } from "../../lib/reference.js";
import { dispatchNotification, renderTemplate } from "../../lib/notifications.js";
import { loadQuote, recomputeQuote, resolvePricingContext } from "../quotes/service.js";
import type { PricingResult } from "../pricing/engine.js";
import { recordBookingFinancials } from "../finance/service.js";
import { TERMINAL_BOOKING_STATUSES, evaluateBookingControls } from "../../lib/pilot/index.js";
import { getPilotConfigView, recordIntervention } from "../pilot/service.js";
import type { CreateBookingInput } from "./schemas.js";

/** Canonical 12-step dispatch chain (brief §5.6). Order defines sortOrder. */
export const MILESTONE_STEPS = [
  "BOOKING_CONFIRMED",
  "PDI_SCHEDULED",
  "PDI_PASSED",
  "YARD_RELEASE",
  "LOWBED_ASSIGNED",
  "LOADING_STARTED",
  "MACHINE_DEPARTED",
  "MACHINE_ARRIVED",
  "MACHINE_UNLOADED",
  "OPERATOR_ARRIVED",
  "HANDOVER_ACCEPTED",
  "RENTAL_ACTIVE",
] as const;

export type MilestoneStep = (typeof MILESTONE_STEPS)[number];

function pricingSnapshot(pricing: PricingResult) {
  return {
    policySetId: pricing.meta.policySetId ?? null,
    policyVersion: pricing.meta.policyVersion ?? null,
    currencyCode: pricing.meta.currencyCode ?? "NGN",
    lines: pricing.lines.map((l) => ({
      code: l.code,
      label: l.label,
      quantity: l.quantity,
      unitAmountMinor: l.unitAmountMinor.toString(),
      amountMinor: l.amountMinor.toString(),
    })),
    subtotalMinor: pricing.subtotalMinor.toString(),
    customerFeeMinor: pricing.customerFeeMinor.toString(),
    customerTotalMinor: pricing.customerTotalMinor.toString(),
    depositMinor: pricing.depositMinor.toString(),
    platformFeeMinor: pricing.platformFeeMinor.toString(),
    supplierCommissionMinor: pricing.supplierCommissionMinor.toString(),
    operatorServiceFeeMinor: pricing.operatorServiceFeeMinor.toString(),
    supplierPayoutMinor: pricing.supplierPayoutMinor.toString(),
    operatorPayoutMinor: pricing.operatorPayoutMinor.toString(),
    lowbedPayoutMinor: pricing.lowbedPayoutMinor.toString(),
    pdiPayoutMinor: pricing.pdiPayoutMinor.toString(),
    estimatedFuelLitresPerDay: pricing.estimatedFuelLitresPerDay,
    estimatedFuelCostMinor: pricing.estimatedFuelCostMinor.toString(),
  };
}

async function supplierContactPhone(app: FastifyInstance, supplierProfileId: string): Promise<string | null> {
  const profile = await app.prisma.supplierProfile.findUnique({
    where: { id: supplierProfileId },
    include: { organisation: { include: { memberships: { include: { user: true } } } } },
  });
  const user = profile?.organisation.memberships.find((m) => m.status === "ACTIVE")?.user;
  return user?.phoneE164 ?? null;
}

/**
 * Create a booking from a held quote (brief §5.3). Reserves inventory, raises a
 * confirmation demand for every mandatory party, and seeds the 12-step dispatch
 * chain. Idempotent on the supplied key so a flaky network cannot double-book.
 */
export async function createBookingFromQuote(app: FastifyInstance, auth: AuthContext, input: CreateBookingInput) {
  const idempotencyKey = input.idempotencyKey ?? input.quoteId;
  const existingKey = await app.prisma.idempotencyKey.findUnique({
    where: { scope_key: { scope: "booking.create", key: idempotencyKey } },
  });
  if (existingKey?.responseJson) {
    const stored = existingKey.responseJson as { bookingId?: string };
    if (stored.bookingId) {
      const booking = await app.prisma.booking.findUnique({ where: { id: stored.bookingId } });
      if (booking) return { booking, duplicate: true };
    }
  }

  const quote = await loadQuote(app, auth, input.quoteId);
  const { pricing, issues, ctx } = await recomputeQuote(app, quote);
  if (!pricing || !ctx.input || issues.length > 0 || !ctx.machineId || !ctx.startAt || !ctx.endAt) {
    throw conflict("This quote is not yet bookable", { issues });
  }

  const hold = await app.prisma.availabilityHold.findUnique({ where: { quoteSessionId: quote.id } });
  if (!hold || hold.status !== "ACTIVE" || hold.expiresAt.getTime() < Date.now()) {
    throw conflict("An active hold is required before booking — reserve the machine first");
  }

  const machine = await app.prisma.machine.findUniqueOrThrow({
    where: { id: ctx.machineId },
    include: { supplierProfile: true },
  });

  // --- Controlled-pilot controls (Workstream K, brief Phase 8) --------------
  // The pilot is human-assisted: a concurrent-booking cap, a manual supplier
  // verification gate, and a forced PDI above a value threshold. The config is
  // read live, so arming the pilot never affects historical bookings. When no
  // `pilot_config` row exists the controls are off and this is a no-op.
  const pilotConfig = await getPilotConfigView(app);
  const activeBookingCount = await app.prisma.booking.count({
    where: { status: { notIn: [...TERMINAL_BOOKING_STATUSES] } },
  });
  const control = evaluateBookingControls(pilotConfig, {
    activeBookingCount,
    supplierStatus: machine.supplierProfile.status,
    bookingTotalMinor: pricing.customerTotalMinor,
  });
  if (!control.allowed) throw conflict(control.reason ?? "Blocked by pilot controls");

  const reference = bookingReference();
  const booking = await app.prisma.booking.create({
    data: {
      reference,
      customerUserId: auth.userId,
      customerOrgId: auth.organisationIds[0] ?? null,
      cityId: quote.cityId,
      quoteSessionId: quote.id,
      serviceAreaId: quote.serviceAreaId,
      siteLocationId: quote.siteLocationId,
      siteAddress: quote.siteAddress,
      machineId: ctx.machineId,
      operatorSource: ctx.input.operatorSource,
      operatorProfileId: ctx.operatorProfileId,
      customerOperatorJson: quote.customerOperatorJson ?? undefined,
      lowbedVehicleId: ctx.lowbedVehicleId,
      technicianProfileId: ctx.technicianProfileId,
      startAt: ctx.startAt,
      endAt: ctx.endAt,
      rentalDays: pricing.rentalDays,
      fuelMode: quote.fuelMode ?? "DRY",
      status: "PENDING_CONFIRMATION",
      pdiRequired: control.pdiRequired || Boolean(quote.includePdi),
      currencyCode: (pricing.meta.currencyCode as string) ?? "NGN",
      policySetId: (pricing.meta.policySetId as string | null) ?? null,
      policyVersion: (pricing.meta.policyVersion as string | null) ?? null,
      pricingSnapshotJson: pricingSnapshot(pricing),
      subtotalMinor: pricing.subtotalMinor,
      customerTotalMinor: pricing.customerTotalMinor,
      depositMinor: pricing.depositMinor,
      platformFeeMinor: pricing.platformFeeMinor,
      supplierPayoutMinor: pricing.supplierPayoutMinor,
      cancellationPolicyJson: {
        freeCancellationHours: 48,
        cancellationFeePct: 20,
      },
    },
  });

  // Repoint the hold from the quote to the booking so inventory stays reserved.
  await app.prisma.availabilityHold.update({
    where: { id: hold.id },
    data: { quoteSessionId: null, bookingId: booking.id },
  });
  await app.prisma.quoteSession.update({ where: { id: quote.id }, data: { status: "CONVERTED" } });

  // --- Immutable financial record (audit remediation §6–§8) -----------------
  // Stamp a first-class, immutable PricingSnapshot plus the booking's
  // contribution calculation. Both writes are additive: the booking response is
  // unchanged and a later pricing-rule change never rewrites this snapshot.
  await recordBookingFinancials(app, {
    bookingId: booking.id,
    quoteSessionId: quote.id,
    actorUserId: auth.userId,
    currencyCode: booking.currencyCode,
    vertical: "CONSTRUCTION",
    feePct: Number(pricing.meta.feePct ?? 0),
    commissionPct: Number(pricing.meta.commissionPct ?? 0),
    subtotalMinor: pricing.subtotalMinor,
    customerFeeMinor: pricing.customerFeeMinor,
    customerTotalMinor: pricing.customerTotalMinor,
    platformFeeMinor: pricing.platformFeeMinor,
    supplierCommissionMinor: pricing.supplierCommissionMinor,
    operatorServiceFeeMinor: pricing.operatorServiceFeeMinor,
    supplierPayoutMinor: pricing.supplierPayoutMinor,
    operatorPayoutMinor: pricing.operatorPayoutMinor,
    lowbedPayoutMinor: pricing.lowbedPayoutMinor,
    pdiTechnicianCostMinor: pricing.pdiPayoutMinor,
  });

  // --- Participants (one confirmation demand per mandatory party) -----------
  const participants: Array<{ partyType: "SUPPLIER" | "OPERATOR" | "LOWBED" | "TECHNICIAN"; partyRefId: string; phoneE164: string | null; displayName: string }> = [];
  participants.push({
    partyType: "SUPPLIER",
    partyRefId: machine.supplierProfile.id,
    phoneE164: await supplierContactPhone(app, machine.supplierProfile.id),
    displayName: machine.supplierProfile.displayName,
  });
  if (ctx.operatorProfileId) {
    const operator = await app.prisma.operatorProfile.findUnique({ where: { id: ctx.operatorProfileId } });
    if (operator) participants.push({ partyType: "OPERATOR", partyRefId: operator.id, phoneE164: operator.phoneE164, displayName: operator.fullName });
  }
  if (ctx.lowbedVehicleId) {
    const lowbed = await app.prisma.lowbedVehicle.findUnique({ where: { id: ctx.lowbedVehicleId }, include: { supplierProfile: true } });
    if (lowbed)
      participants.push({
        partyType: "LOWBED",
        partyRefId: lowbed.id,
        phoneE164: await supplierContactPhone(app, lowbed.supplierProfileId),
        displayName: `Lowbed ${lowbed.plateNumber}`,
      });
  }
  if (ctx.technicianProfileId) {
    const tech = await app.prisma.technicianProfile.findUnique({ where: { id: ctx.technicianProfileId } });
    if (tech) participants.push({ partyType: "TECHNICIAN", partyRefId: tech.id, phoneE164: tech.phoneE164, displayName: tech.fullName });
  }

  const template = await app.prisma.notificationTemplate.findUnique({
    where: { key_channel: { key: "supplier.confirm", channel: "WHATSAPP" } },
  });

  for (const p of participants) {
    const token = secureToken();
    await app.prisma.bookingParticipant.create({
      data: {
        bookingId: booking.id,
        partyType: p.partyType,
        partyRefId: p.partyRefId,
        phoneE164: p.phoneE164,
        displayName: p.displayName,
        status: "NOTIFIED",
        token,
        notifiedAt: new Date(),
      },
    });
    if (p.phoneE164) {
      const link = `${env.WEB_PUBLIC_URL}/confirm/${token}`;
      const body = renderTemplate(template?.body ?? "New booking request {{reference}} for {{machine}}. Confirm: {{link}}", {
        reference,
        machine: machine.title,
        link,
      });
      await dispatchNotification(app, {
        channel: "WHATSAPP",
        to: p.phoneE164,
        body,
        templateKey: "supplier.confirm",
        relatedType: "Booking",
        relatedId: booking.id,
      });
    }
  }

  // --- Dispatch milestones --------------------------------------------------
  await app.prisma.bookingMilestone.createMany({
    data: MILESTONE_STEPS.map((step, i) => ({ bookingId: booking.id, step, status: "PENDING" as const, sortOrder: i })),
  });

  await app.prisma.idempotencyKey.create({
    data: { scope: "booking.create", key: idempotencyKey, responseJson: { bookingId: booking.id, reference } },
  });

  await app.audit.record({
    actorUserId: auth.userId,
    organisationId: booking.customerOrgId,
    action: "booking.created",
    entityType: "Booking",
    entityId: booking.id,
    after: { reference, status: booking.status, customerTotalMinor: booking.customerTotalMinor.toString() },
  });
  await app.track.event({ event: "supplier_pinged", actorUserId: auth.userId, cityId: booking.cityId, properties: { bookingId: booking.id, parties: participants.length } });

  // High-value machines require a pre-delivery inspection during the pilot.
  // The PDI order itself is raised from operations (Workstream E); here we
  // surface the requirement as a logged intervention so the daily review
  // catches it before any release.
  if (control.pdiRequired) {
    await recordIntervention(
      app,
      {
        bookingId: booking.id,
        kind: "pdi_required",
        summary: `Pre-delivery inspection required — total ₦${pricing.customerTotalMinor.toString()} meets the pilot PDI threshold`,
      },
      { userId: auth.userId, requestId: "booking.create" },
    );
  }

  return { booking, duplicate: false };
}

/**
 * Apply a participant's decision. When every mandatory party has confirmed the
 * booking advances to AWAITING_PAYMENT; any decline releases the hold and
 * declines the booking (brief §5.3).
 */
export async function resolveParticipant(
  app: FastifyInstance,
  participantToken: string,
  decision: "CONFIRM" | "DECLINE" | "CALLBACK",
  reason?: string,
) {
  const participant = await app.prisma.bookingParticipant.findUnique({ where: { token: participantToken } });
  if (!participant) throw notFound("Confirmation link is invalid or has expired");
  if (participant.status === "CONFIRMED" || participant.status === "DECLINED") {
    return { bookingId: participant.bookingId, alreadyResolved: true };
  }

  const status = decision === "CONFIRM" ? "CONFIRMED" : decision === "DECLINE" ? "DECLINED" : "NOTIFIED";
  await app.prisma.bookingParticipant.update({
    where: { id: participant.id },
    data: { status, respondedAt: new Date(), reason: reason ?? null },
  });

  const booking = await app.prisma.booking.findUniqueOrThrow({ where: { id: participant.bookingId } });

  if (decision === "DECLINE") {
    await declineBooking(app, booking.id, `Declined by ${participant.partyType}: ${reason ?? "no reason given"}`);
    return { bookingId: booking.id, declined: true };
  }

  const pending = await app.prisma.bookingParticipant.count({
    where: { bookingId: booking.id, status: { in: ["PENDING", "NOTIFIED"] } },
  });
  if (pending === 0 && booking.status === "PENDING_CONFIRMATION") {
    assertTransition(BOOKING_TRANSITIONS, booking.status as BookingStatus, "AWAITING_PAYMENT");
    await app.prisma.booking.update({
      where: { id: booking.id },
      data: { status: "AWAITING_PAYMENT", confirmedAt: new Date() },
    });
    await app.audit.record({
      action: "booking.confirmed",
      entityType: "Booking",
      entityId: booking.id,
      before: { status: booking.status },
      after: { status: "AWAITING_PAYMENT" },
      sourceChannel: "SYSTEM",
    });
    await app.track.event({ event: "supplier_confirmed", cityId: booking.cityId, properties: { bookingId: booking.id } });

    const template = await app.prisma.notificationTemplate.findUnique({
      where: { key_channel: { key: "booking.confirmed", channel: "WHATSAPP" } },
    });
    const customer = await app.prisma.user.findUnique({ where: { id: booking.customerUserId } });
    if (customer) {
      await dispatchNotification(app, {
        channel: "WHATSAPP",
        to: customer.phoneE164,
        body: renderTemplate(template?.body ?? "Booking {{reference}} is confirmed.", { reference: booking.reference }),
        templateKey: "booking.confirmed",
        relatedType: "Booking",
        relatedId: booking.id,
      });
    }
    return { bookingId: booking.id, allConfirmed: true };
  }

  return { bookingId: booking.id, pendingParties: pending };
}

export async function declineBooking(app: FastifyInstance, bookingId: string, reason: string) {
  const booking = await app.prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
  assertTransition(BOOKING_TRANSITIONS, booking.status as BookingStatus, "DECLINED");
  await app.prisma.booking.update({ where: { id: bookingId }, data: { status: "DECLINED", cancelReason: reason } });
  await app.prisma.availabilityHold.updateMany({
    where: { bookingId, status: "ACTIVE" },
    data: { status: "RELEASED", reason },
  });
  await app.audit.record({
    action: "booking.declined",
    entityType: "Booking",
    entityId: bookingId,
    before: { status: booking.status },
    after: { status: "DECLINED" },
    reason,
    sourceChannel: "SYSTEM",
  });
}

/** Guarded booking state transition — every status change flows through here. */
export async function transitionBooking(
  app: FastifyInstance,
  auth: AuthContext | null,
  bookingId: string,
  toStatus: BookingStatus,
  options: { reason?: string; override?: boolean } = {},
) {
  const booking = await app.prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking) throw notFound("Booking not found");
  if (auth && !auth.isPlatformStaff && booking.customerUserId !== auth.userId && !options.override) {
    throw forbidden("You do not have access to this booking");
  }

  if (booking.status === toStatus) return booking;

  // A pre-delivery inspection that policy requires must pass — or be formally
  // waived by an authorised user — before a booking can become dispatch-ready
  // (brief §4). The stored `pdiRequired` flag is not itself a control; this is.
  if (toStatus === "DISPATCH_READY" && booking.pdiRequired) {
    const cleared = await app.prisma.pDIOrder.findFirst({
      where: { bookingId, status: { in: ["PASSED", "WAIVED"] } },
    });
    if (!cleared) {
      throw conflict(
        "This booking requires a pre-delivery inspection: it cannot become dispatch-ready until the PDI has passed or been formally waived.",
      );
    }
  }

  assertTransition(BOOKING_TRANSITIONS, booking.status as BookingStatus, toStatus);

  const timestamps: Record<string, Date> = {};
  if (toStatus === "PAID") timestamps.paidAt = new Date();
  if (toStatus === "DISPATCH_READY") timestamps.dispatchedAt = new Date();
  if (toStatus === "ACTIVE") timestamps.activatedAt = new Date();
  if (toStatus === "COMPLETED") timestamps.completedAt = new Date();
  if (toStatus === "CANCELLED") timestamps.cancelledAt = new Date();

  const updated = await app.prisma.booking.update({
    where: { id: bookingId },
    data: { status: toStatus, ...timestamps, ...(options.reason && toStatus === "CANCELLED" ? { cancelReason: options.reason } : {}) },
  });

  // Releasing inventory on terminal outcomes keeps the calendar honest.
  if (["COMPLETED", "CANCELLED", "REFUNDED", "DECLINED", "EXPIRED"].includes(toStatus)) {
    await app.prisma.availabilityHold.updateMany({
      where: { bookingId, status: "ACTIVE" },
      data: { status: "RELEASED", reason: options.reason ?? `booking ${toStatus.toLowerCase()}` },
    });
  }

  await app.audit.record({
    actorUserId: auth?.userId ?? null,
    organisationId: booking.customerOrgId,
    action: options.override ? "booking.overrode" : "booking.status_changed",
    entityType: "Booking",
    entityId: bookingId,
    before: { status: booking.status },
    after: { status: toStatus },
    reason: options.reason,
    sourceChannel: auth ? "API" : "SYSTEM",
  });

  if (toStatus === "COMPLETED") {
    await app.track.event({ event: "booking_completed", actorUserId: auth?.userId ?? null, cityId: booking.cityId, properties: { bookingId } });
  }

  return updated;
}

export async function loadBooking(app: FastifyInstance, auth: AuthContext, id: string) {
  const booking = await app.prisma.booking.findUnique({ where: { id } });
  if (!booking) throw notFound("Booking not found");
  if (!auth.isPlatformStaff && booking.customerUserId !== auth.userId) {
    // Suppliers / operators / lowbeds may also view via their participants.
    const participant = await app.prisma.bookingParticipant.findFirst({
      where: {
        bookingId: id,
        OR: [{ userId: auth.userId }],
      },
    });
    if (!participant) throw forbidden("You do not have access to this booking");
  }
  return booking;
}
