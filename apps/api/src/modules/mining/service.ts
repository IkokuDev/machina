import type { FastifyInstance } from "fastify";
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  evaluateComplianceGate,
  evaluateOperatorEligibility,
  isMaterialChange,
  validateProductionQuantity,
  downtimeMinutes,
} from "@abuja/shared";
import type { AuthContext } from "../../plugins/auth.js";
import { resolvePolicy } from "../../lib/policy.js";
import { bookingReference, secureToken } from "../../lib/reference.js";
import { dispatchNotification, renderTemplate } from "../../lib/notifications.js";
import { MILESTONE_STEPS } from "../bookings/service.js";
import { computeMiningQuote, resolveBaseRateMinor, validateMiningPricingInput, type MiningPricingInput } from "../pricing/mining.js";
import type {
  CreateMiningBookingInput,
} from "./schemas.js";

/**
 * Mining vertical service layer.
 *
 * Everything here extends the existing platform rather than replacing it:
 * bookings are ordinary `Booking` rows carrying `vertical = MINING`, mobilisation
 * is ordinary `Payout`/milestone machinery, and money is the platform's integer
 * minor units. The mining-specific concepts (project, site, requirement, shift
 * log, production record, downtime, change order, operational event) are the only
 * new tables.
 *
 * Trust rules enforced here (never in the browser):
 *   - A machine must be explicitly marked mining-eligible before it can be booked.
 *   - A mandatory site requirement that is missing / pending / rejected / expired
 *     blocks confirmation and is reported with its reason.
 *   - An operator must be qualified on the machine class and (where required)
 *     hold a verified site induction.
 *   - Equipment pricing is recomputed server-side from the catalogue rate card —
 *     a client-supplied rate is never trusted for a booking.
 */

export async function assertProjectAccess(app: FastifyInstance, auth: AuthContext, projectId: string) {
  const project = await app.prisma.miningProject.findUnique({ where: { id: projectId } });
  if (!project) throw notFound("Mining project not found");
  if (!auth.isPlatformStaff && !auth.organisationIds.includes(project.customerOrgId)) {
    throw forbidden("You do not have access to this mining project");
  }
  return project;
}

export async function assertSiteAccess(app: FastifyInstance, auth: AuthContext, siteId: string) {
  const site = await app.prisma.mineSite.findUnique({ where: { id: siteId }, include: { project: true } });
  if (!site) throw notFound("Mine site not found");
  if (!auth.isPlatformStaff && !auth.organisationIds.includes(site.project.customerOrgId)) {
    throw forbidden("You do not have access to this mine site");
  }
  return site;
}

export async function assertMiningBookingAccess(app: FastifyInstance, auth: AuthContext, bookingId: string) {
  const booking = await app.prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking) throw notFound("Booking not found");
  if (booking.vertical !== "MINING") throw badRequest("This booking is not a mining booking");
  if (!auth.isPlatformStaff && booking.customerUserId !== auth.userId) {
    const participant = await app.prisma.bookingParticipant.findFirst({
      where: { bookingId, userId: auth.userId },
    });
    if (!participant) throw forbidden("You do not have access to this booking");
  }
  return booking;
}

/**
 * Site requirements that actually apply to a set of resources. A requirement
 * with a `resourceId` binds to one resource; one without applies site-wide.
 */
export async function collectApplicableRequirements(
  app: FastifyInstance,
  scope: { mineSiteId?: string | null; machineId?: string | null; operatorProfileId?: string | null; technicianProfileId?: string | null },
) {
  if (!scope.mineSiteId) return [];
  const all = await app.prisma.mineSiteRequirement.findMany({ where: { mineSiteId: scope.mineSiteId } });
  return all.filter((r) => {
    if (!r.resourceId) return true;
    if (r.scope === "MACHINE") return r.resourceId === scope.machineId;
    if (r.scope === "OPERATOR") return r.resourceId === scope.operatorProfileId;
    if (r.scope === "TECHNICIAN") return r.resourceId === scope.technicianProfileId;
    return false;
  });
}

/**
 * Resolve the equipment rate for a pricing basis from the machine's rate card.
 * Output-linked pricing is the exception: its rate is a negotiated commercial
 * term supplied on the request and validated to be positive.
 */
export { resolveBaseRateMinor } from "../pricing/mining.js";

async function supplierContactPhone(app: FastifyInstance, supplierProfileId: string): Promise<string | null> {
  const profile = await app.prisma.supplierProfile.findUnique({
    where: { id: supplierProfileId },
    include: { organisation: { include: { memberships: { include: { user: true } } } } },
  });
  const user = profile?.organisation.memberships.find((m) => m.status === "ACTIVE")?.user;
  return user?.phoneE164 ?? null;
}

/**
 * Create a mining booking. Reuses the platform's `Booking` row, the 12-step
 * dispatch chain, participant confirmation and the payment/payout architecture.
 * The mining-specific layer is a `MiningBookingProfile` plus the vertical/site
 * links. Idempotent on the supplied key.
 */
export async function createMiningBooking(app: FastifyInstance, auth: AuthContext, input: CreateMiningBookingInput) {
  const idempotencyKey = input.idempotencyKey ?? `${input.machineId}:${input.startAt.toISOString()}`;
  const existing = await app.prisma.idempotencyKey.findUnique({
    where: { scope_key: { scope: "mining.booking.create", key: idempotencyKey } },
  });
  if (existing?.responseJson) {
    const stored = existing.responseJson as { bookingId?: string };
    if (stored.bookingId) {
      const booking = await app.prisma.booking.findUnique({ where: { id: stored.bookingId } });
      if (booking) return { booking, duplicate: true };
    }
  }

  if (input.endAt.getTime() <= input.startAt.getTime()) {
    throw badRequest("End date must be after the start date");
  }

  const machine = await app.prisma.machine.findUnique({
    where: { id: input.machineId },
    include: {
      class: true,
      supplierProfile: true,
      rateCards: { where: { effectiveTo: null }, orderBy: { effectiveFrom: "desc" }, take: 1 },
    },
  });
  if (!machine) throw notFound("Machine not found");
  if (!machine.availableForMining) {
    throw conflict("This machine is not offered for mining work — select a mining-eligible machine");
  }
  if (machine.status !== "PUBLISHED") throw conflict("This machine is not currently published");

  // Project / site tenancy — a caller may only book against their own project.
  let project = null as Awaited<ReturnType<typeof assertProjectAccess>> | null;
  if (input.miningProjectId) project = await assertProjectAccess(app, auth, input.miningProjectId);
  let site = null as Awaited<ReturnType<typeof assertSiteAccess>> | null;
  if (input.mineSiteId) {
    site = await assertSiteAccess(app, auth, input.mineSiteId);
    if (project && site.projectId !== project.id) throw badRequest("The site does not belong to the selected project");
  }

  // Operator resolution + eligibility (server-enforced).
  const operatorSource = input.operatorSource ?? (machine.operatorLockRule === "OWNER_MANDATED" ? "OWNER_MANDATED" : "PLATFORM");
  let operatorProfileId: string | null = input.operatorProfileId ?? null;
  if (machine.operatorLockRule === "OWNER_MANDATED") {
    // An owner-mandated machine is bound to the operator the owner has locked to
    // their supplier profile (the same link the directory and construction path
    // use); fall back to an explicitly supplied operator.
    if (!operatorProfileId) {
      const locked = await app.prisma.operatorProfile.findFirst({
        where: { ownerLockedBySupplierId: machine.supplierProfileId, status: "VERIFIED" },
      });
      operatorProfileId = locked?.id ?? null;
    }
    if (!operatorProfileId) throw conflict("This machine requires its owner-mandated operator");
  }
  let operatorDailyRateMinor: bigint | null = null;
  if (operatorSource === "PLATFORM" || operatorSource === "OWNER_MANDATED") {
    if (!operatorProfileId) throw badRequest("Select a platform operator or provide your own");
    const operator = await app.prisma.operatorProfile.findUnique({
      where: { id: operatorProfileId },
      include: { competencies: true, miningExperiences: true },
    });
    if (!operator) throw notFound("Operator not found");
    if (operator.status !== "VERIFIED") throw conflict("The selected operator is not verified");

    const eligibility = evaluateOperatorEligibility({
      requiredMachineClassIds: [machine.classId],
      operatorMachineClassIds: operator.competencies.map((c) => c.classId),
      requiredExperienceYears: 0,
      operatorExperienceYears: operator.yearsExperience ?? 0,
      operatorMiningExperienceYears: operator.miningExperienceYears ?? 0,
      requiresRemoteSite: false,
      inductionRequired: Boolean(site?.inductionRequired),
      inductionVerified: false,
    });
    // Class qualification is a hard gate; induction is handled by the compliance
    // gate below (it is a site requirement, not an operator attribute).
    const classBlocker = eligibility.blockers.find((b) => b.startsWith("Not qualified"));
    if (classBlocker) throw conflict(`Operator is not eligible: ${classBlocker}`);

    const rateRow = await app.prisma.operatorRate.findFirst({
      where: { operatorProfileId, effectiveTo: null },
      orderBy: { effectiveFrom: "desc" },
    });
    operatorDailyRateMinor = rateRow?.dailyRateMinor ?? null;
  } else if (operatorSource === "CUSTOMER_PROVIDED") {
    if (!input.customerOperatorJson) throw badRequest("Provide the customer operator's details");
  }

  // Compliance gate — a mandatory site requirement that is missing, pending,
  // rejected or expired blocks confirmation and is reported with its reason.
  const requirements = await collectApplicableRequirements(app, {
    mineSiteId: input.mineSiteId ?? null,
    machineId: machine.id,
    operatorProfileId,
    technicianProfileId: input.technicianProfileId ?? null,
  });
  const gate = evaluateComplianceGate(
    requirements.map((r) => ({ type: r.requirementType, title: r.title, mandatory: r.isMandatory, status: r.status, expiresAt: r.expiresAt })),
  );
  if (!gate.cleared) throw conflict("Site compliance requirements block this booking", { blockers: gate.blockers });

  // Server-side pricing — recomputed from the catalogue rate card.
  const shiftsPerDay = input.shiftsPerDay ?? 1;
  const baseRateMinor =
    input.pricingBasis === "OUTPUT_LINKED" ? 0n : resolveBaseRateMinor(input.pricingBasis, machine.rateCards[0] ?? null, shiftsPerDay);

  // A service city is required for both the policy set and the booking row.
  const cityId =
    project?.cityId ??
    machine.primaryCityId ??
    (await app.prisma.city.findFirst({ where: { isActive: true }, select: { id: true } }))?.id ??
    null;
  if (!cityId) throw badRequest("No service city is configured for this mining request");

  const policy = await resolvePolicy(app, cityId);
  const pricingInput: MiningPricingInput = {
    policy,
    pricingBasis: input.pricingBasis,
    quantity: input.quantity,
    baseRateMinor,
    machineCount: input.machineCount ?? 1,
    operatorDays: input.operatorDays ?? 0,
    operatorSource,
    operatorDailyRateMinor,
    includePdi: input.includePdi ?? false,
    mobilisationMinor: input.mobilisationMinor ?? null,
    remoteSiteSurchargeMinor: input.remoteSiteSurchargeMinor ?? null,
    standbyRateMinorPerHour: input.standbyRateMinor ?? null,
    overtimeRateMinorPerHour: input.overtimeRateMinorPerHour ?? null,
    fuelSurchargeMinor: input.fuelSurchargeMinor ?? null,
    productionUnit: input.productionUnit ?? null,
    outputRateMinorPerUnit: input.outputRateMinorPerUnit ?? null,
  };
  const issues = validateMiningPricingInput(pricingInput);
  if (issues.length > 0) throw conflict("This mining request is not yet quotable", { issues });
  const pricing = computeMiningQuote(pricingInput);

  const pdiRequired = Boolean(input.includePdi);
  const reference = bookingReference();
  const booking = await app.prisma.booking.create({
    data: {
      reference,
      customerUserId: auth.userId,
      customerOrgId: project?.customerOrgId ?? auth.organisationIds[0] ?? null,
      vertical: "MINING",
      miningProjectId: project?.id ?? null,
      mineSiteId: site?.id ?? null,
      cityId,
      siteAddress: site?.addressLine ?? null,
      machineId: machine.id,
      operatorSource,
      operatorProfileId,
      customerOperatorJson: (input.customerOperatorJson ?? undefined) as never,
      lowbedVehicleId: input.lowbedVehicleId ?? null,
      technicianProfileId: input.technicianProfileId ?? null,
      startAt: input.startAt,
      endAt: input.endAt,
      rentalDays: pricing.rentalDays || 1,
      fuelMode: "DRY",
      status: "PENDING_CONFIRMATION",
      pdiRequired,
      currencyCode: (pricing.meta.currencyCode as string) ?? "NGN",
      policySetId: (pricing.meta.policySetId as string | null) ?? null,
      policyVersion: (pricing.meta.policyVersion as string | null) ?? null,
      pricingSnapshotJson: {
        vertical: "MINING",
        pricingBasis: input.pricingBasis,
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
        supplierPayoutMinor: pricing.supplierPayoutMinor.toString(),
        operatorPayoutMinor: pricing.operatorPayoutMinor.toString(),
        lowbedPayoutMinor: pricing.lowbedPayoutMinor.toString(),
        pdiPayoutMinor: pricing.pdiPayoutMinor.toString(),
      },
      subtotalMinor: pricing.subtotalMinor,
      customerTotalMinor: pricing.customerTotalMinor,
      depositMinor: pricing.depositMinor,
      platformFeeMinor: pricing.platformFeeMinor,
      supplierPayoutMinor: pricing.supplierPayoutMinor,
      cancellationPolicyJson: { freeCancellationHours: 48, cancellationFeePct: 20 },
      miningProfile: {
        create: {
          pricingBasis: input.pricingBasis,
          shiftTemplateId: input.shiftTemplateId ?? null,
          shiftsPerDay,
          expectedHoursPerDay: input.expectedHoursPerDay ?? null,
          productionUnit: input.productionUnit ?? null,
          outputRateMinorPerUnit: input.outputRateMinorPerUnit ?? null,
          remoteSiteSurchargeMinor: input.remoteSiteSurchargeMinor ?? null,
          standbyRateMinor: input.standbyRateMinor ?? null,
          overtimeRateMinorPerHour: input.overtimeRateMinorPerHour ?? null,
          notes: input.notes ?? null,
        },
      },
    },
  });

  // Participants — one confirmation demand per mandatory party (reuses the
  // platform's ping-to-confirm loop and tokenised links).
  const participants: Array<{ partyType: "SUPPLIER" | "OPERATOR" | "LOWBED" | "TECHNICIAN"; partyRefId: string; phoneE164: string | null; displayName: string }> = [
    {
      partyType: "SUPPLIER",
      partyRefId: machine.supplierProfile.id,
      phoneE164: await supplierContactPhone(app, machine.supplierProfile.id),
      displayName: machine.supplierProfile.displayName,
    },
  ];
  if (operatorProfileId) {
    const operator = await app.prisma.operatorProfile.findUnique({ where: { id: operatorProfileId } });
    if (operator) participants.push({ partyType: "OPERATOR", partyRefId: operator.id, phoneE164: operator.phoneE164, displayName: operator.fullName });
  }
  if (input.lowbedVehicleId) {
    const lowbed = await app.prisma.lowbedVehicle.findUnique({ where: { id: input.lowbedVehicleId }, include: { supplierProfile: true } });
    if (lowbed) participants.push({ partyType: "LOWBED", partyRefId: lowbed.id, phoneE164: await supplierContactPhone(app, lowbed.supplierProfileId), displayName: `Lowbed ${lowbed.plateNumber}` });
  }
  if (input.technicianProfileId) {
    const tech = await app.prisma.technicianProfile.findUnique({ where: { id: input.technicianProfileId } });
    if (tech) participants.push({ partyType: "TECHNICIAN", partyRefId: tech.id, phoneE164: tech.phoneE164, displayName: tech.fullName });
  }

  const template = await app.prisma.notificationTemplate.findUnique({ where: { key_channel: { key: "supplier.confirm", channel: "WHATSAPP" } } });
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
      const link = `${process.env.WEB_PUBLIC_URL ?? "http://localhost:3000"}/confirm/${token}`;
      await dispatchNotification(app, {
        channel: "WHATSAPP",
        to: p.phoneE164,
        body: renderTemplate(template?.body ?? "New mining request {{reference}} for {{machine}}. Confirm: {{link}}", {
          reference,
          machine: machine.title,
          link,
        }),
        templateKey: "supplier.confirm",
        relatedType: "Booking",
        relatedId: booking.id,
      });
    }
  }

  await app.prisma.bookingMilestone.createMany({
    data: MILESTONE_STEPS.map((step, i) => ({ bookingId: booking.id, step, status: "PENDING" as const, sortOrder: i })),
  });

  // Opening operational event so the mining timeline starts with the dispatch
  // acknowledgement rather than an empty board.
  await app.prisma.miningOperationalEvent.create({
    data: {
      bookingId: booking.id,
      projectId: project?.id ?? null,
      mineSiteId: site?.id ?? null,
      type: "DISPATCH_CONFIRMED",
      actorUserId: auth.userId,
      reason: "Mining booking raised",
    },
  });

  await app.prisma.idempotencyKey.create({
    data: { scope: "mining.booking.create", key: idempotencyKey, responseJson: { bookingId: booking.id, reference } },
  });

  await app.audit.record({
    actorUserId: auth.userId,
    organisationId: booking.customerOrgId,
    action: "mining.booking.created",
    entityType: "Booking",
    entityId: booking.id,
    after: { reference, vertical: "MINING", pricingBasis: input.pricingBasis, customerTotalMinor: booking.customerTotalMinor.toString() },
  });
  await app.track.event({
    event: "mining_booking_created",
    actorUserId: auth.userId,
    cityId: booking.cityId,
    properties: { bookingId: booking.id, pricingBasis: input.pricingBasis, projectId: project?.id ?? null },
  });

  return { booking, duplicate: false };
}

// --- Operational records ----------------------------------------------------

export async function recordShiftLog(
  app: FastifyInstance,
  auth: AuthContext,
  bookingId: string,
  input: {
    machineId?: string;
    operatorProfileId?: string;
    shiftTemplateId?: string;
    shiftDate: Date;
    shiftName: string;
    startAt: Date;
    endAt: Date;
    breakMinutes?: number;
    operatingHours: number;
    idleHours?: number;
    standbyHours?: number;
    meterStart?: number;
    meterEnd?: number;
    fuelIssuedLitres?: number;
    fuelConsumedLitres?: number;
    workArea?: string;
    weatherCondition?: string;
    delayReason?: string;
    safetyIncident?: boolean;
    breakdownFlag?: boolean;
    notes?: string;
  },
) {
  const booking = await assertMiningBookingAccess(app, auth, bookingId);
  if (input.endAt.getTime() <= input.startAt.getTime()) throw badRequest("Shift end must be after shift start");
  if (input.operatingHours < 0) throw badRequest("Operating hours cannot be negative");

  const log = await app.prisma.miningShiftLog.create({
    data: {
      bookingId,
      machineId: input.machineId ?? booking.machineId,
      operatorProfileId: input.operatorProfileId ?? booking.operatorProfileId,
      shiftTemplateId: input.shiftTemplateId ?? null,
      shiftDate: input.shiftDate,
      shiftName: input.shiftName,
      startAt: input.startAt,
      endAt: input.endAt,
      breakMinutes: input.breakMinutes ?? 0,
      operatingHours: input.operatingHours,
      idleHours: input.idleHours ?? null,
      standbyHours: input.standbyHours ?? null,
      meterStart: input.meterStart ?? null,
      meterEnd: input.meterEnd ?? null,
      fuelIssuedLitres: input.fuelIssuedLitres ?? null,
      fuelConsumedLitres: input.fuelConsumedLitres ?? null,
      workArea: input.workArea ?? null,
      weatherCondition: input.weatherCondition ?? null,
      delayReason: input.delayReason ?? null,
      safetyIncident: input.safetyIncident ?? false,
      breakdownFlag: input.breakdownFlag ?? false,
      notes: input.notes ?? null,
      recordedById: auth.userId,
    },
  });

  await app.prisma.miningOperationalEvent.create({
    data: { bookingId, projectId: booking.miningProjectId, mineSiteId: booking.mineSiteId, type: "SHIFT_END", actorUserId: auth.userId, reference: log.id },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    organisationId: booking.customerOrgId,
    action: "mining.shift_logged",
    entityType: "MiningShiftLog",
    entityId: log.id,
    after: { bookingId, operatingHours: input.operatingHours, shiftName: input.shiftName },
  });
  return log;
}

export async function recordProduction(
  app: FastifyInstance,
  auth: AuthContext,
  bookingId: string,
  input: { shiftLogId?: string; machineId?: string; productionDate: Date; quantity: number; unit: string; workArea?: string; notes?: string },
) {
  const booking = await assertMiningBookingAccess(app, auth, bookingId);
  const check = validateProductionQuantity({ quantity: input.quantity, unit: input.unit });
  if (!check.ok) throw badRequest(check.error ?? "Invalid production record");

  const record = await app.prisma.miningProductionRecord.create({
    data: {
      bookingId,
      shiftLogId: input.shiftLogId ?? null,
      machineId: input.machineId ?? booking.machineId,
      productionDate: input.productionDate,
      quantity: input.quantity,
      unit: input.unit as never,
      workArea: input.workArea ?? null,
      notes: input.notes ?? null,
      recordedById: auth.userId,
    },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    organisationId: booking.customerOrgId,
    action: "mining.production_recorded",
    entityType: "MiningProductionRecord",
    entityId: record.id,
    after: { bookingId, quantity: input.quantity, unit: input.unit },
  });
  return record;
}

export async function recordMiningEvent(
  app: FastifyInstance,
  auth: AuthContext,
  bookingId: string,
  input: { type: string; status?: string; occurredAt?: Date; reason?: string; reference?: string; metadata?: Record<string, unknown> },
) {
  const booking = await assertMiningBookingAccess(app, auth, bookingId);
  const event = await app.prisma.miningOperationalEvent.create({
    data: {
      bookingId,
      projectId: booking.miningProjectId,
      mineSiteId: booking.mineSiteId,
      type: input.type as never,
      status: (input.status as never) ?? "DONE",
      actorUserId: auth.userId,
      occurredAt: input.occurredAt ?? new Date(),
      reason: input.reason ?? null,
      reference: input.reference ?? null,
      metadataJson: (input.metadata ?? undefined) as never,
    },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    organisationId: booking.customerOrgId,
    action: "mining.event_recorded",
    entityType: "MiningOperationalEvent",
    entityId: event.id,
    after: { bookingId, type: input.type },
  });
  return event;
}

export async function reportDowntime(
  app: FastifyInstance,
  auth: AuthContext,
  bookingId: string,
  input: { machineId?: string; type?: string; faultDescription: string; severity?: string; startedAt: Date; replacementDecided?: boolean; customerNotified?: boolean },
) {
  const booking = await assertMiningBookingAccess(app, auth, bookingId);
  const record = await app.prisma.miningDowntimeRecord.create({
    data: {
      bookingId,
      machineId: input.machineId ?? booking.machineId,
      type: (input.type as never) ?? "UNPLANNED",
      status: "REPORTED",
      faultDescription: input.faultDescription,
      severity: input.severity ?? null,
      startedAt: input.startedAt,
      reportedById: auth.userId,
      replacementDecided: input.replacementDecided ?? false,
      customerNotified: input.customerNotified ?? false,
    },
  });
  // A reported breakdown is also an operational event, so the ops board and the
  // event timeline never disagree.
  await app.prisma.miningOperationalEvent.create({
    data: { bookingId, projectId: booking.miningProjectId, mineSiteId: booking.mineSiteId, type: "BREAKDOWN_REPORTED", actorUserId: auth.userId, reason: input.faultDescription, reference: record.id },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    organisationId: booking.customerOrgId,
    action: "mining.downtime_reported",
    entityType: "MiningDowntimeRecord",
    entityId: record.id,
    after: { bookingId, faultDescription: input.faultDescription },
  });
  return record;
}

export async function updateDowntime(
  app: FastifyInstance,
  auth: AuthContext,
  downtimeId: string,
  input: { status?: string; endedAt?: Date; technicianProfileId?: string; replacementDecided?: boolean; customerNotified?: boolean; resolutionNotes?: string },
) {
  const record = await app.prisma.miningDowntimeRecord.findUnique({ where: { id: downtimeId } });
  if (!record) throw notFound("Downtime record not found");
  if (!record.bookingId) throw badRequest("This downtime record is not linked to a booking");
  const bookingId = record.bookingId;
  const booking = await app.prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking) throw notFound("Booking not found");
  if (!auth.isPlatformStaff && booking.customerUserId !== auth.userId) throw forbidden("You do not have access to this record");

  const endedAt = input.endedAt ?? null;
  const durationMinutes = endedAt ? downtimeMinutes(record.startedAt, endedAt) : record.durationMinutes;
  const updated = await app.prisma.miningDowntimeRecord.update({
    where: { id: downtimeId },
    data: {
      status: (input.status as never) ?? undefined,
      endedAt: endedAt ?? undefined,
      durationMinutes: durationMinutes ?? undefined,
      technicianProfileId: input.technicianProfileId ?? undefined,
      replacementDecided: input.replacementDecided ?? undefined,
      customerNotified: input.customerNotified ?? undefined,
      resolutionNotes: input.resolutionNotes ?? undefined,
      acknowledgedById: input.status === "ACKNOWLEDGED" && !record.acknowledgedById ? auth.userId : undefined,
    },
  });
  if (input.status === "ACKNOWLEDGED") {
    await app.prisma.miningOperationalEvent.create({
      data: { bookingId, projectId: booking.miningProjectId ?? undefined, mineSiteId: booking.mineSiteId ?? undefined, type: "BREAKDOWN_ACKNOWLEDGED", actorUserId: auth.userId, reference: record.id },
    });
  }
  if (input.status === "RESOLVED") {
    await app.prisma.miningOperationalEvent.create({
      data: { bookingId, projectId: booking.miningProjectId ?? undefined, mineSiteId: booking.mineSiteId ?? undefined, type: "WORK_RESUMED", actorUserId: auth.userId, reference: record.id },
    });
  }
  await app.audit.record({
    actorUserId: auth.userId,
    organisationId: booking.customerOrgId,
    action: "mining.downtime_updated",
    entityType: "MiningDowntimeRecord",
    entityId: record.id,
    before: { status: record.status },
    after: { status: updated.status, durationMinutes },
  });
  return updated;
}

// --- Change orders ----------------------------------------------------------

export async function createChangeOrder(
  app: FastifyInstance,
  auth: AuthContext,
  bookingId: string,
  input: { reason: string; change: Record<string, unknown> },
) {
  await assertMiningBookingAccess(app, auth, bookingId);
  const booking = await app.prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
  const changedFields = Array.isArray(input.change.fields) ? (input.change.fields as string[]) : Object.keys(input.change);
  if (!isMaterialChange(changedFields)) {
    throw badRequest("This change is not material — dates, shifts, machines, quantities or rates must change to raise a change order");
  }
  const co = await app.prisma.miningChangeOrder.create({
    data: {
      reference: `MCO-${reference_suffix()}`,
      bookingId,
      projectId: booking.miningProjectId,
      requestedById: auth.userId,
      reason: input.reason,
      status: "AWAITING_CUSTOMER",
      changeJson: input.change as never,
      originalSnapshotJson: {
        startAt: booking.startAt,
        endAt: booking.endAt,
        customerTotalMinor: booking.customerTotalMinor.toString(),
      } as never,
    },
  });
  await app.prisma.miningChangeOrderEvent.create({ data: { changeOrderId: co.id, actorUserId: auth.userId, action: "requested", note: input.reason } });
  await app.audit.record({
    actorUserId: auth.userId,
    organisationId: booking.customerOrgId,
    action: "mining.change_order_created",
    entityType: "MiningChangeOrder",
    entityId: co.id,
    after: { bookingId, reference: co.reference, reason: input.reason },
  });
  return co;
}

function reference_suffix(): string {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

export async function decideChangeOrder(
  app: FastifyInstance,
  auth: AuthContext,
  changeOrderId: string,
  actingParty: "CUSTOMER" | "OPERATIONS",
  input: { decision: "APPROVE" | "REJECT"; reason?: string },
) {
  const co = await app.prisma.miningChangeOrder.findUnique({ where: { id: changeOrderId } });
  if (!co) throw notFound("Change order not found");
  const booking = await app.prisma.booking.findUnique({ where: { id: co.bookingId } });
  if (!booking) throw notFound("Booking not found");

  if (actingParty === "CUSTOMER") {
    if (!auth.isPlatformStaff && booking.customerUserId !== auth.userId) throw forbidden("Only the customer may approve this change order");
    if (co.status !== "AWAITING_CUSTOMER") throw conflict(`Change order is ${co.status}, not awaiting customer approval`);
  } else {
    // Operations approval is a platform action — a customer may never act as
    // operations even if they hold mining:read.
    if (!auth.isPlatformStaff && !auth.permissions.has("mining:approve")) {
      throw forbidden("Only operations may approve on behalf of the platform");
    }
    if (co.status !== "AWAITING_OPERATIONS") throw conflict(`Change order is ${co.status}, not awaiting operations approval`);
  }

  const from = co.status;
  let to: "AWAITING_OPERATIONS" | "APPROVED" | "REJECTED";
  if (input.decision === "REJECT") to = "REJECTED";
  else if (actingParty === "CUSTOMER") to = "AWAITING_OPERATIONS";
  else to = "APPROVED";

  const updated = await app.prisma.miningChangeOrder.update({
    where: { id: changeOrderId },
    data: {
      status: to,
      ...(actingParty === "CUSTOMER"
        ? { customerApprovedById: input.decision === "APPROVE" ? auth.userId : null, customerApprovedAt: input.decision === "APPROVE" ? new Date() : null }
        : { operationsApprovedById: input.decision === "APPROVE" ? auth.userId : null, operationsApprovedAt: input.decision === "APPROVE" ? new Date() : null }),
      decisionReason: input.reason ?? null,
    },
  });

  await app.prisma.miningChangeOrderEvent.create({
    data: { changeOrderId, actorUserId: auth.userId, action: `${actingParty.toLowerCase()}.${input.decision.toLowerCase()}`, note: input.reason ?? null },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    organisationId: booking.customerOrgId,
    action: "mining.change_order_decided",
    entityType: "MiningChangeOrder",
    entityId: changeOrderId,
    before: { status: from },
    after: { status: to },
    reason: input.reason,
  });
  return updated;
}
