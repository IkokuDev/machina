import type { FastifyInstance } from "fastify";
import { badRequest, conflict, forbidden, notFound } from "@abuja/shared";
import { env } from "../../env.js";
import type { AuthContext } from "../../plugins/auth.js";
import { resolvePolicy } from "../../lib/policy.js";
import { findConflicts, rentalDaysBetween, type ResourceConflict } from "../../lib/availability.js";
import { technicianEligibility } from "../../lib/technician-eligibility.js";
import { roundKm, roadDistanceKm } from "../../lib/geo/index.js";
import { distanceZoneForCity } from "../locations/service.js";
import { computeQuote, type PricingInput, type PricingResult } from "../pricing/engine.js";
import { assertMachineBookable } from "../finance/operations.js";

/**
 * Five-step configurator service (brief §5.1, Phase 4). A quote is recomputed on
 * every read from the bound policy set + current rate cards, and the exact
 * policy version used is stamped so the number is always explainable.
 */

type QuoteRow = Awaited<ReturnType<FastifyInstance["prisma"]["quoteSession"]["findUniqueOrThrow"]>>;

export interface QuoteDistance {
  km: number | null;
  zoneId: string | null;
  zoneCode: string | null;
  source: "PROVIDER" | "MANUAL" | null;
}

/**
 * Resolve the mobilisation distance for a quote (Workstream E). An operator's
 * manual override wins; otherwise the distance runs from the city centre (the
 * lowbed depot proxy) to the pinned site coordinates, scaled to road distance.
 * The resulting distance zone selects the matching lowbed rate card.
 */
async function resolveQuoteDistance(app: FastifyInstance, quote: QuoteRow): Promise<QuoteDistance> {
  const manual = quote.distanceSource === "MANUAL" ? quote.distanceKm : null;
  let km: number | null = null;
  let source: QuoteDistance["source"] = null;

  if (manual !== null && manual !== undefined) {
    km = roundKm(Number(manual));
    source = "MANUAL";
  } else if (quote.siteLatitude !== null && quote.siteLongitude !== null) {
    const city = await app.prisma.city.findUnique({ where: { id: quote.cityId } });
    const cityLat = city?.latitude != null ? Number(city.latitude) : null;
    const cityLng = city?.longitude != null ? Number(city.longitude) : null;
    if (cityLat !== null && cityLng !== null) {
      km = roundKm(
        roadDistanceKm(
          { latitude: cityLat, longitude: cityLng },
          { latitude: Number(quote.siteLatitude), longitude: Number(quote.siteLongitude) },
          env.GEO_ROAD_FACTOR,
        ),
      );
      source = "PROVIDER";
    }
  }

  if (km === null) return { km: null, zoneId: null, zoneCode: null, source: null };
  const zone = await distanceZoneForCity(app, quote.cityId, km);
  return { km, zoneId: zone?.id ?? null, zoneCode: zone?.code ?? null, source };
}

export async function loadQuote(app: FastifyInstance, auth: AuthContext, id: string) {
  const quote = await app.prisma.quoteSession.findUnique({
    where: { id },
    include: { lineItems: { orderBy: { sortOrder: "asc" } } },
  });
  if (!quote) throw notFound("Quote not found");
  if (!auth.isPlatformStaff && quote.customerUserId !== auth.userId) {
    throw forbidden("You do not have access to this quote");
  }
  return quote;
}

interface PricingContext {
  input: PricingInput | null;
  issues: string[];
  machineId: string | null;
  operatorProfileId: string | null;
  lowbedVehicleId: string | null;
  technicianProfileId: string | null;
  startAt: Date | null;
  endAt: Date | null;
  distance: QuoteDistance;
}

/**
 * Resolve every catalogued input the pricing engine needs, collecting the
 * reasons a configuration is not yet quotable rather than throwing — the
 * configurator shows partial prices with clear failure messages (Phase 4 gate).
 */
export async function resolvePricingContext(app: FastifyInstance, quote: QuoteRow): Promise<PricingContext> {
  const issues: string[] = [];
  const policy = await resolvePolicy(app, quote.cityId);
  const distance = await resolveQuoteDistance(app, quote);

  let startAt = quote.startAt;
  let endAt = quote.endAt;
  let rentalDays = quote.rentalDays ?? 0;
  if (startAt && endAt) {
    if (endAt.getTime() <= startAt.getTime()) {
      issues.push("End date must be after the start date");
    } else {
      rentalDays = rentalDaysBetween(startAt, endAt);
    }
  } else {
    issues.push("Start and end dates are required");
  }

  const machineId = quote.machineId;
  if (!machineId) {
    issues.push("Select a machine to price this request");
    return { input: null, issues, machineId: null, operatorProfileId: null, lowbedVehicleId: null, technicianProfileId: null, startAt, endAt, distance };
  }

  const machine = await app.prisma.machine.findUnique({
    where: { id: machineId },
    include: {
      class: true,
      rateCards: { where: { effectiveTo: null }, orderBy: { effectiveFrom: "desc" }, take: 1 },
      attachments: { include: { attachmentType: true } },
    },
  });
  if (!machine) {
    issues.push("Selected machine is no longer available");
    return { input: null, issues, machineId, operatorProfileId: null, lowbedVehicleId: null, technicianProfileId: null, startAt, endAt, distance };
  }

  const rate = machine.rateCards[0];
  if (!rate) issues.push("Machine has no current rate card");
  if (rentalDays > 0 && rentalDays < machine.minRentalDays) {
    issues.push(`This machine requires a minimum of ${machine.minRentalDays} rental day(s)`);
  }

  // --- Operator ------------------------------------------------------------
  let operatorSource = quote.operatorSource ?? "PLATFORM";
  let operatorProfileId: string | null = quote.operatorProfileId;
  let operatorDailyRateMinor: bigint | null = null;

  if (machine.operatorLockRule === "OWNER_MANDATED") {
    if (operatorSource === "CUSTOMER_PROVIDED") {
      issues.push("This machine requires the owner's operator — a customer-provided operator is not permitted");
    }
    operatorSource = "OWNER_MANDATED";
    if (!operatorProfileId) issues.push("An owner-mandated operator must be assigned");
  } else if (machine.operatorLockRule === "PLATFORM_REQUIRED") {
    if (operatorSource === "CUSTOMER_PROVIDED") {
      issues.push("This machine requires a platform operator");
    }
  }

  if (operatorSource === "PLATFORM" || operatorSource === "OWNER_MANDATED") {
    if (operatorProfileId) {
      const rateRow = await app.prisma.operatorRate.findFirst({
        where: { operatorProfileId, effectiveTo: null },
        orderBy: { effectiveFrom: "desc" },
      });
      operatorDailyRateMinor = rateRow?.dailyRateMinor ?? null;
    } else {
      issues.push("Select an operator or provide your own");
    }
  } else if (operatorSource === "CUSTOMER_PROVIDED") {
    if (!quote.customerOperatorJson) issues.push("Provide the customer operator's details");
  }

  // --- Technician (pre-delivery inspection) --------------------------------
  // A customer may select the technician who carries out the pre-delivery
  // inspection. The selection is re-validated on the server (pilot hardening,
  // Part 3 §9) so a stale, unverified, suspended or credential-expired
  // technician can never be priced into a booking — a UI/directory filter alone
  // is not enough. Availability conflicts are still reported by `findConflicts`
  // when the hold is created, so this only gates identity/credential standing.
  if (quote.technicianProfileId) {
    const eligibility = await technicianEligibility(app, quote.technicianProfileId);
    for (const issue of eligibility.issues) issues.push(issue.message);
  }

  // --- Attachments ---------------------------------------------------------
  const selectedAttachmentIds = Array.isArray(quote.attachmentTypeIds)
    ? (quote.attachmentTypeIds as string[])
    : [];
  let attachmentPerDayMinor = 0n;
  for (const attachmentId of selectedAttachmentIds) {
    const link = machine.attachments.find((a) => a.attachmentTypeId === attachmentId);
    if (!link) {
      const type = await app.prisma.attachmentType.findUnique({ where: { id: attachmentId } });
      issues.push(`Attachment ${type?.name ?? attachmentId} is not available on this machine`);
      continue;
    }
    if (!link.isIncluded && link.surchargePerDayMinor) attachmentPerDayMinor += link.surchargePerDayMinor;
  }

  // --- Lowbed --------------------------------------------------------------
  const includeLowbed = quote.includeLowbed;
  let lowbedBaseMinor: bigint | null = null;
  let lowbedPerTonMinor: bigint | null = null;
  let lowbedPerKmMinor: bigint | null = null;
  if (includeLowbed) {
    // Card resolution order (Workstream E): a zone-specific card for the chosen
    // vehicle, then a zone-specific city-wide card (distance determines the
    // price), then the vehicle's own card, then the plain city-wide fallback.
    const pickCard = (vehicleId: string | null, fromZoneId: string | null) =>
      app.prisma.lowbedRateCard.findFirst({
        where: { cityId: quote.cityId, effectiveTo: null, lowbedVehicleId: vehicleId, fromDistanceZoneId: fromZoneId },
        orderBy: { effectiveFrom: "desc" },
      });
    const vehicleId = quote.lowbedVehicleId;
    const card =
      (vehicleId && distance.zoneId ? await pickCard(vehicleId, distance.zoneId) : null) ??
      (distance.zoneId ? await pickCard(null, distance.zoneId) : null) ??
      (vehicleId ? await pickCard(vehicleId, null) : null) ??
      (await pickCard(null, null));
    if (!card) issues.push("No lowbed rate is configured for this corridor");
    else {
      lowbedBaseMinor = card.baseMinor;
      lowbedPerTonMinor = card.perTonMinor ?? null;
      lowbedPerKmMinor = card.perKmMinor ?? null;
    }
  }

  const machineWeightTons = machine.class.tonnageMax ? Number(machine.class.tonnageMax) : machine.class.tonnageMin ? Number(machine.class.tonnageMin) : null;

  if (!rate) {
    return {
      input: null,
      issues,
      machineId,
      operatorProfileId,
      lowbedVehicleId: quote.lowbedVehicleId,
      technicianProfileId: quote.technicianProfileId,
      startAt,
      endAt,
      distance,
    };
  }

  const input: PricingInput = {
    policy,
    rentalDays: Math.max(1, rentalDays),
    dailyRateMinor: rate.dailyRateMinor,
    machineMinRentalDays: machine.minRentalDays,
    fuelMode: quote.fuelMode ?? "DRY",
    operatorSource,
    operatorDailyRateMinor,
    includeLowbed,
    lowbedBaseMinor,
    lowbedPerTonMinor,
    lowbedPerKmMinor,
    distanceKm: distance.km,
    machineWeightTons,
    includePdi: quote.includePdi,
    attachmentPerDayMinor: attachmentPerDayMinor > 0n ? attachmentPerDayMinor : null,
  };

  return { input, issues, machineId, operatorProfileId, lowbedVehicleId: quote.lowbedVehicleId, technicianProfileId: quote.technicianProfileId, startAt, endAt, distance };
}

/**
 * Recompute the quote's price from its stored configuration and persist the
 * itemised lines + pricing snapshot. Returns the engine result and any
 * configuration issues blocking a firm quote.
 */
export async function recomputeQuote(app: FastifyInstance, quote: QuoteRow) {
  const ctx = await resolvePricingContext(app, quote);
  if (!ctx.input || ctx.issues.length > 0) {
    return { pricing: null as PricingResult | null, issues: ctx.issues, ctx };
  }
  const pricing = computeQuote(ctx.input);

  await app.prisma.quoteLineItem.deleteMany({ where: { quoteSessionId: quote.id } });
  await app.prisma.quoteLineItem.createMany({
    data: pricing.lines.map((l, i) => ({
      quoteSessionId: quote.id,
      code: l.code,
      label: l.label,
      quantity: l.quantity,
      unitAmountMinor: l.unitAmountMinor,
      amountMinor: l.amountMinor,
      metaJson: l.meta as object | undefined,
      sortOrder: i,
    })),
  });

  return { pricing, issues: ctx.issues, ctx };
}

/** Persist the recomputed totals, policy stamp, distance and expiry onto the quote row. */
export async function persistQuoteTotals(
  app: FastifyInstance,
  quote: QuoteRow,
  pricing: PricingResult | null,
  distance: QuoteDistance | null = null,
) {
  const distanceData = {
    distanceKm: distance?.km ?? null,
    distanceZoneId: distance?.zoneId ?? null,
    distanceSource: distance?.source ?? null,
  };
  if (!pricing) {
    return app.prisma.quoteSession.update({
      where: { id: quote.id },
      data: { status: "DRAFT", estimatorJson: undefined, ...distanceData },
    });
  }
  return app.prisma.quoteSession.update({
    where: { id: quote.id },
    data: {
      status: quote.status === "HOLD_CREATED" ? "HOLD_CREATED" : "QUOTED",
      policySetId: (pricing.meta.policySetId as string | null) ?? null,
      policyVersion: (pricing.meta.policyVersion as string | null) ?? null,
      estimatorJson: {
        subtotalMinor: pricing.subtotalMinor.toString(),
        customerFeeMinor: pricing.customerFeeMinor.toString(),
        customerTotalMinor: pricing.customerTotalMinor.toString(),
        depositMinor: pricing.depositMinor.toString(),
        platformFeeMinor: pricing.platformFeeMinor.toString(),
        supplierPayoutMinor: pricing.supplierPayoutMinor.toString(),
      },
      rentalDays: pricing.rentalDays,
      ...distanceData,
    },
  });
}

/**
 * Create the temporary hold (brief §5.2). Availability is checked across every
 * required resource; if any conflict exists the caller gets a clear failure
 * with the conflicting resource instead of a silent double-booking.
 */
export async function createHold(
  app: FastifyInstance,
  auth: AuthContext,
  quote: QuoteRow,
  minutes?: number,
) {
  const ctx = await resolvePricingContext(app, quote);
  if (ctx.issues.length > 0) throw conflict("This configuration is not yet bookable", { issues: ctx.issues });
  if (!ctx.machineId || !ctx.startAt || !ctx.endAt) throw badRequest("Machine and dates are required to hold");

  // Machine lifecycle guard (audit-remediation §14): a machine under
  // maintenance, damaged, suspended, unverified or retired must never be
  // booked, regardless of the availability calendar.
  await assertMachineBookable(app, ctx.machineId);

  const policy = await resolvePolicy(app, quote.cityId);
  const defaultMinutes = typeof policy.values.BOOKING_HOLD_MINUTES === "number" ? (policy.values.BOOKING_HOLD_MINUTES as number) : 45;
  const holdMinutes = minutes ?? defaultMinutes;

  const window = { startAt: ctx.startAt, endAt: ctx.endAt };
  const conflicts: ResourceConflict[] = await findConflicts(
    app,
    {
      window,
      machineId: ctx.machineId,
      operatorProfileId: ctx.operatorProfileId,
      lowbedVehicleId: ctx.lowbedVehicleId,
      technicianProfileId: ctx.technicianProfileId,
    },
    { holdId: undefined },
  );
  if (conflicts.length > 0) {
    throw conflict("One or more resources are unavailable for the requested window", { conflicts });
  }

  const existing = await app.prisma.availabilityHold.findUnique({ where: { quoteSessionId: quote.id } });
  if (existing && existing.status === "ACTIVE") {
    // Refresh the expiry rather than stacking holds.
    return app.prisma.availabilityHold.update({
      where: { id: existing.id },
      data: { expiresAt: new Date(Date.now() + holdMinutes * 60_000) },
    });
  }

  const hold = await app.prisma.availabilityHold.create({
    data: {
      cityId: quote.cityId,
      quoteSessionId: quote.id,
      machineId: ctx.machineId,
      operatorProfileId: ctx.operatorProfileId,
      lowbedVehicleId: ctx.lowbedVehicleId,
      technicianProfileId: ctx.technicianProfileId,
      startAt: ctx.startAt,
      endAt: ctx.endAt,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + holdMinutes * 60_000),
      createdById: auth.userId,
    },
  });

  await app.prisma.quoteSession.update({
    where: { id: quote.id },
    data: { status: "HOLD_CREATED", expiryAt: hold.expiresAt },
  });

  await app.audit.record({
    actorUserId: auth.userId,
    action: "hold.created",
    entityType: "AvailabilityHold",
    entityId: hold.id,
    after: { machineId: ctx.machineId, expiresAt: hold.expiresAt },
  });
  await app.track.event({ event: "hold_created", actorUserId: auth.userId, cityId: quote.cityId, properties: { quoteId: quote.id } });

  return hold;
}

export async function releaseHold(app: FastifyInstance, auth: AuthContext, quote: QuoteRow, reason?: string) {
  const hold = await app.prisma.availabilityHold.findUnique({ where: { quoteSessionId: quote.id } });
  if (!hold || hold.status !== "ACTIVE") return null;
  const updated = await app.prisma.availabilityHold.update({
    where: { id: hold.id },
    data: { status: "RELEASED", reason: reason ?? "released by customer" },
  });
  await app.prisma.quoteSession.update({ where: { id: quote.id }, data: { status: "QUOTED" } });
  await app.audit.record({
    actorUserId: auth.userId,
    action: "hold.released",
    entityType: "AvailabilityHold",
    entityId: hold.id,
    reason,
  });
  return updated;
}
