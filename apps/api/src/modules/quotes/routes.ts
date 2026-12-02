import type { FastifyInstance } from "fastify";
import { badRequest, notFound } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { findConflicts } from "../../lib/availability.js";
import { cursorArgs, cursorPaginationSchema, toCursorPage } from "../../lib/pagination.js";
import { createQuoteSchema, createHoldSchema, releaseHoldSchema, updateQuoteSchema } from "./schemas.js";
import {
  createHold,
  loadQuote,
  persistQuoteTotals,
  recomputeQuote,
  releaseHold,
  resolvePricingContext,
} from "./service.js";

/**
 * Quote & configurator module (Phase 4). Every route recomputes the itemised
 * price from the bound policy version; availability failures carry the exact
 * conflicting resource so the customer sees a clear message (Phase 4 gate).
 */
export async function quoteRoutes(app: FastifyInstance) {
  async function buildView(quoteId: string) {
    const quote = await app.prisma.quoteSession.findUniqueOrThrow({
      where: { id: quoteId },
      include: { lineItems: { orderBy: { sortOrder: "asc" } } },
    });
    const { pricing, issues } = await recomputeQuote(app, quote);
    const hold = await app.prisma.availabilityHold.findUnique({ where: { quoteSessionId: quote.id } });
    return {
      id: quote.id,
      status: quote.status,
      currentStep: quote.currentStep,
      cityId: quote.cityId,
      configuration: {
        serviceAreaId: quote.serviceAreaId,
        corridorId: quote.corridorId,
        siteLocationId: quote.siteLocationId,
        siteAddress: quote.siteAddress,
        siteLatitude: quote.siteLatitude?.toString() ?? null,
        siteLongitude: quote.siteLongitude?.toString() ?? null,
        distanceKm: quote.distanceKm?.toString() ?? null,
        distanceZoneId: quote.distanceZoneId,
        distanceSource: quote.distanceSource,
        machineCategoryId: quote.machineCategoryId,
        machineClassId: quote.machineClassId,
        attachmentTypeIds: quote.attachmentTypeIds,
        machineId: quote.machineId,
        operatorSource: quote.operatorSource,
        operatorProfileId: quote.operatorProfileId,
        customerOperatorJson: quote.customerOperatorJson,
        startAt: quote.startAt,
        endAt: quote.endAt,
        rentalDays: quote.rentalDays,
        fuelMode: quote.fuelMode,
        includeLowbed: quote.includeLowbed,
        lowbedVehicleId: quote.lowbedVehicleId,
        includePdi: quote.includePdi,
        technicianProfileId: quote.technicianProfileId,
        notes: quote.notes,
      },
      pricing,
      issues,
      hold: hold && hold.status === "ACTIVE" ? { id: hold.id, status: hold.status, expiresAt: hold.expiresAt } : null,
      policyVersion: quote.policyVersion,
      expiryAt: quote.expiryAt,
    };
  }

  app.post("/v1/quotes", { preHandler: app.requirePermission("quote:create"), config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request, reply) => {
    const auth = request.auth!;
    const input = parseOrThrow(createQuoteSchema, request.body);

    let cityId = input.cityId;
    if (!cityId && input.cityCode) {
      const city = await app.prisma.city.findFirst({ where: { code: input.cityCode, isActive: true } });
      if (!city) throw notFound(`City ${input.cityCode} not found`);
      cityId = city.id;
    }
    if (!cityId) {
      const city = await app.prisma.city.findFirst({ where: { isActive: true }, orderBy: { name: "asc" } });
      if (!city) throw notFound("No active city configured — run the seed");
      cityId = city.id;
    }

    const quote = await app.prisma.quoteSession.create({
      data: {
        customerUserId: auth.userId,
        customerOrgId: auth.organisationIds[0] ?? null,
        cityId,
        status: "DRAFT",
        currentStep: 1,
      },
    });

    await app.audit.record({
      actorUserId: auth.userId,
      organisationId: quote.customerOrgId,
      action: "quote.created",
      entityType: "QuoteSession",
      entityId: quote.id,
      after: { cityId },
    });

    return reply.code(201).send(jsonSafe(await buildView(quote.id)));
  });

  app.get("/v1/quotes", { preHandler: app.requirePermission("quote:read") }, async (request, reply) => {
    const auth = request.auth!;
    const query = parseOrThrow(cursorPaginationSchema, request.query);
    const rows = await app.prisma.quoteSession.findMany({
      where: auth.isPlatformStaff ? undefined : { customerUserId: auth.userId },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      ...cursorArgs(query),
    });
    const { items, nextCursor } = toCursorPage(rows, query.limit);
    return reply.send(jsonSafe({ items, nextCursor }));
  });

  app.get("/v1/quotes/:id", { preHandler: app.requirePermission("quote:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await loadQuote(app, request.auth!, id);
    return reply.send(jsonSafe(await buildView(id)));
  });

  app.patch("/v1/quotes/:id", { preHandler: app.requirePermission("quote:create") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(updateQuoteSchema, request.body);
    const quote = await loadQuote(app, request.auth!, id);
    if (["CONVERTED", "EXPIRED", "ABANDONED"].includes(quote.status)) {
      throw badRequest(`Quote is ${quote.status} and can no longer be edited`);
    }

    const { customerOperator, manualDistanceKm, ...rest } = input;
    const data: Record<string, unknown> = { ...rest };
    if (customerOperator !== undefined) data.customerOperatorJson = customerOperator ?? null;

    // Manual mobilisation-distance override (Workstream E). Setting it marks the
    // distance as MANUAL so it survives later recomputes; null clears the
    // override and reverts to the coordinates/provider estimate.
    if (manualDistanceKm !== undefined) {
      data.distanceSource = manualDistanceKm === null ? null : "MANUAL";
      data.distanceKm = manualDistanceKm;
      data.distanceZoneId = null;
    }

    // Recompute rental length whenever both dates are present.
    const startAt = (data.startAt as Date | null | undefined) ?? quote.startAt;
    const endAt = (data.endAt as Date | null | undefined) ?? quote.endAt;
    if (startAt && endAt && endAt.getTime() > startAt.getTime()) {
      data.rentalDays = Math.ceil((endAt.getTime() - startAt.getTime()) / 86_400_000);
    }

    await app.prisma.quoteSession.update({ where: { id }, data });
    const updated = await app.prisma.quoteSession.findUniqueOrThrow({ where: { id } });
    const { pricing, ctx } = await recomputeQuote(app, updated);
    await persistQuoteTotals(app, updated, pricing, ctx.distance);

    if (input.currentStep !== undefined) {
      await app.track.event({
        event: "configuration_step_completed",
        actorUserId: request.auth!.userId,
        cityId: quote.cityId,
        properties: { quoteId: id, step: input.currentStep },
      });
    }

    return reply.send(jsonSafe(await buildView(id)));
  });

  app.get(
    "/v1/quotes/:id/availability",
    { preHandler: app.requirePermission("availability:read"), config: { rateLimit: { max: 120, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const quote = await loadQuote(app, request.auth!, id);
      const ctx = await resolvePricingContext(app, quote);
      if (!ctx.machineId || !ctx.startAt || !ctx.endAt) {
        return reply.send({ available: false, issues: ctx.issues, conflicts: [] });
      }
      const conflicts = await findConflicts(app, {
        window: { startAt: ctx.startAt, endAt: ctx.endAt },
        machineId: ctx.machineId,
        operatorProfileId: ctx.operatorProfileId,
        lowbedVehicleId: ctx.lowbedVehicleId,
        technicianProfileId: ctx.technicianProfileId,
      });
      return reply.send(
        jsonSafe({
          available: conflicts.length === 0 && ctx.issues.length === 0,
          issues: ctx.issues,
          conflicts,
        }),
      );
    },
  );

  app.post("/v1/quotes/:id/hold", { preHandler: app.requirePermission("hold:create"), config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(createHoldSchema, request.body);
    const quote = await loadQuote(app, request.auth!, id);
    const hold = await createHold(app, request.auth!, quote, input.minutes);
    return reply.code(201).send(jsonSafe(hold));
  });

  app.post("/v1/quotes/:id/release", { preHandler: app.requirePermission("hold:create") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(releaseHoldSchema, request.body);
    const quote = await loadQuote(app, request.auth!, id);
    const hold = await releaseHold(app, request.auth!, quote, input.reason);
    return reply.send(jsonSafe({ released: hold !== null, hold }));
  });

  // Convenience: the current customer's active quotes, newest first.
  app.get("/v1/quotes/mine/active", { preHandler: app.requirePermission("quote:read") }, async (request, reply) => {
    const query = parseOrThrow(cursorPaginationSchema, request.query);
    const rows = await app.prisma.quoteSession.findMany({
      where: { customerUserId: request.auth!.userId, status: { in: ["DRAFT", "QUOTED", "HOLD_CREATED"] } },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      ...cursorArgs(query),
    });
    const { items, nextCursor } = toCursorPage(rows, query.limit);
    return reply.send(jsonSafe({ items, nextCursor }));
  });
}
