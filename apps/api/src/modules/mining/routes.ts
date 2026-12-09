import type { FastifyInstance } from "fastify";
import { badRequest, notFound, evaluateOperatorEligibility, evaluateComplianceGate } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { cursorArgs, toCursorPage } from "../../lib/pagination.js";
import { resolvePolicy } from "../../lib/policy.js";
import { secureToken } from "../../lib/reference.js";
import { computeMiningQuote, validateMiningPricingInput, type MiningPricingInput } from "../pricing/mining.js";
import {
  createMiningProjectSchema,
  updateMiningProjectSchema,
  createMineSiteSchema,
  updateMineSiteSchema,
  createRequirementSchema,
  verifyRequirementSchema,
  createShiftTemplateSchema,
  miningQuoteSchema,
  createMiningBookingSchema,
  createShiftLogSchema,
  createProductionSchema,
  createMiningEventSchema,
  createDowntimeSchema,
  updateDowntimeSchema,
  createChangeOrderSchema,
  changeOrderDecisionSchema,
  equipmentFilterSchema,
  operatorEligibilityQuerySchema,
  listQuerySchema,
} from "./schemas.js";
import {
  assertMiningBookingAccess,
  assertProjectAccess,
  assertSiteAccess,
  createMiningBooking,
  createChangeOrder,
  decideChangeOrder,
  recordMiningEvent,
  recordProduction,
  recordShiftLog,
  reportDowntime,
  resolveBaseRateMinor,
  updateDowntime,
} from "./service.js";
import {
  customerMiningDashboard,
  financeMiningDashboard,
  machineOwnerMiningDashboard,
  operationsMiningDashboard,
  operatorMiningDashboard,
  technicianMiningDashboard,
} from "./dashboards.js";

/**
 * Mining vertical HTTP surface (brief §18). Every route is permission-gated and
 * versioned under `/v1/mining`. Lists are cursor-paginated; mutations go through
 * the service layer, which is the only place trust rules are enforced.
 */

function projectReference(): string {
  return `MP-${secureToken(4).replace(/[^A-Z0-9]/gi, "").slice(0, 6).toUpperCase()}`;
}

export async function miningRoutes(app: FastifyInstance) {
  // --- Projects -------------------------------------------------------------
  app.post("/v1/mining/projects", { preHandler: app.requirePermission("mining:project") }, async (request, reply) => {
    const auth = request.auth!;
    const input = parseOrThrow(createMiningProjectSchema, request.body ?? {});
    const customerOrgId = input.customerOrgId ?? auth.organisationIds[0];
    if (!customerOrgId) throw badRequest("A customer organisation is required to create a mining project");
    if (!auth.isPlatformStaff && !auth.organisationIds.includes(customerOrgId)) {
      throw badRequest("You may only create projects for your own organisation");
    }
    const project = await app.prisma.miningProject.create({
      data: {
        reference: input.reference ?? projectReference(),
        name: input.name,
        customerOrgId,
        status: input.status ?? "PLANNED",
        currencyCode: input.currencyCode ?? "NGN",
        startDate: input.startDate ?? null,
        expectedEndDate: input.expectedEndDate ?? null,
        cityId: input.cityId ?? null,
        procurementNotes: input.procurementNotes ?? null,
        procApprovalRequired: input.procApprovalRequired ?? false,
        primaryContactName: input.primaryContactName ?? null,
        primaryContactPhone: input.primaryContactPhone ?? null,
        operationalContactName: input.operationalContactName ?? null,
        operationalContactPhone: input.operationalContactPhone ?? null,
        billingContactName: input.billingContactName ?? null,
        billingContactPhone: input.billingContactPhone ?? null,
        notes: input.notes ?? null,
        constraints: input.constraints ?? null,
        createdById: auth.userId,
      },
    });
    await app.audit.record({
      actorUserId: auth.userId,
      organisationId: customerOrgId,
      action: "mining.project_created",
      entityType: "MiningProject",
      entityId: project.id,
      after: { name: project.name, reference: project.reference },
    });
    return reply.code(201).send(jsonSafe(project));
  });

  app.get("/v1/mining/projects", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const auth = request.auth!;
    const query = parseOrThrow(listQuerySchema, request.query);
    const rows = await app.prisma.miningProject.findMany({
      where: {
        ...(auth.isPlatformStaff ? {} : { customerOrgId: { in: auth.organisationIds } }),
        ...(query.status ? { status: query.status as never } : {}),
      },
      include: { sites: { select: { id: true, name: true, isActive: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...cursorArgs(query),
    });
    return reply.send(jsonSafe(toCursorPage(rows, query.limit)));
  });

  app.get("/v1/mining/projects/:id", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await assertProjectAccess(app, request.auth!, id);
    const project = await app.prisma.miningProject.findUniqueOrThrow({
      where: { id },
      include: {
        sites: { include: { requirements: true } },
        shiftTemplates: true,
        bookings: { where: { vertical: "MINING" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50 },
        changeOrders: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50 },
      },
    });
    return reply.send(jsonSafe(project));
  });

  app.patch("/v1/mining/projects/:id", { preHandler: app.requirePermission("mining:project") }, async (request, reply) => {
    const auth = request.auth!;
    const { id } = request.params as { id: string };
    await assertProjectAccess(app, auth, id);
    const input = parseOrThrow(updateMiningProjectSchema, request.body ?? {});
    const project = await app.prisma.miningProject.update({ where: { id }, data: input as never });
    await app.audit.record({
      actorUserId: auth.userId,
      organisationId: project.customerOrgId,
      action: "mining.project_updated",
      entityType: "MiningProject",
      entityId: id,
      after: input as never,
    });
    return reply.send(jsonSafe(project));
  });

  // --- Mine sites -----------------------------------------------------------
  app.post("/v1/mining/projects/:projectId/sites", { preHandler: app.requirePermission("mining:project") }, async (request, reply) => {
    const auth = request.auth!;
    const { projectId } = request.params as { projectId: string };
    const project = await assertProjectAccess(app, auth, projectId);
    const input = parseOrThrow(createMineSiteSchema, request.body ?? {});
    const site = await app.prisma.mineSite.create({
      data: {
        projectId,
        organisationId: project.customerOrgId,
        name: input.name,
        addressLine: input.addressLine,
        cityId: input.cityId ?? null,
        region: input.region ?? null,
        countryCode: input.countryCode ?? "NG",
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
        accessInstructions: input.accessInstructions ?? null,
        restrictedAccess: input.restrictedAccess ?? false,
        operatingHours: input.operatingHours ?? null,
        shiftWindows: input.shiftWindows ?? null,
        emergencyContactName: input.emergencyContactName ?? null,
        emergencyContactPhone: input.emergencyContactPhone ?? null,
        inductionRequired: input.inductionRequired ?? true,
        ppeRequirements: input.ppeRequirements ?? [],
        medicalRequirements: input.medicalRequirements ?? null,
        permitRequirements: input.permitRequirements ?? null,
        accommodationNotes: input.accommodationNotes ?? null,
        transportNotes: input.transportNotes ?? null,
        connectivityNotes: input.connectivityNotes ?? null,
        ownership: input.ownership ?? "CUSTOMER_OWNED",
        createdById: auth.userId,
      },
    });
    await app.audit.record({
      actorUserId: auth.userId,
      organisationId: project.customerOrgId,
      action: "mining.site_created",
      entityType: "MineSite",
      entityId: site.id,
      after: { name: site.name, projectId },
    });
    return reply.code(201).send(jsonSafe(site));
  });

  app.get("/v1/mining/projects/:projectId/sites", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    await assertProjectAccess(app, request.auth!, projectId);
    const query = parseOrThrow(listQuerySchema, request.query);
    const rows = await app.prisma.mineSite.findMany({
      where: { projectId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...cursorArgs(query),
    });
    return reply.send(jsonSafe(toCursorPage(rows, query.limit)));
  });

  app.get("/v1/mining/sites/:id", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await assertSiteAccess(app, request.auth!, id);
    const site = await app.prisma.mineSite.findUniqueOrThrow({
      where: { id },
      include: { requirements: { orderBy: [{ status: "asc" }, { createdAt: "desc" }] } },
    });
    return reply.send(jsonSafe(site));
  });

  app.patch("/v1/mining/sites/:id", { preHandler: app.requirePermission("mining:project") }, async (request, reply) => {
    const auth = request.auth!;
    const { id } = request.params as { id: string };
    const site = await assertSiteAccess(app, auth, id);
    const input = parseOrThrow(updateMineSiteSchema, request.body ?? {});
    const updated = await app.prisma.mineSite.update({ where: { id }, data: input as never });
    await app.audit.record({
      actorUserId: auth.userId,
      organisationId: site.project.customerOrgId,
      action: "mining.site_updated",
      entityType: "MineSite",
      entityId: id,
      after: input as never,
    });
    return reply.send(jsonSafe(updated));
  });

  // --- Site requirements & compliance ---------------------------------------
  app.post("/v1/mining/sites/:siteId/requirements", { preHandler: app.requirePermission("mining:manage") }, async (request, reply) => {
    const auth = request.auth!;
    const { siteId } = request.params as { siteId: string };
    await assertSiteAccess(app, auth, siteId);
    const input = parseOrThrow(createRequirementSchema, request.body ?? {});
    const requirement = await app.prisma.mineSiteRequirement.create({
      data: {
        mineSiteId: siteId,
        requirementType: input.requirementType,
        scope: input.scope ?? "SITE",
        title: input.title,
        description: input.description ?? null,
        isMandatory: input.isMandatory ?? true,
        expiresAt: input.expiresAt ?? null,
        resourceType: input.resourceType ?? null,
        resourceId: input.resourceId ?? null,
      },
    });
    await app.audit.record({
      actorUserId: auth.userId,
      action: "mining.requirement_created",
      entityType: "MineSiteRequirement",
      entityId: requirement.id,
      after: { siteId, title: requirement.title, requirementType: requirement.requirementType },
    });
    return reply.code(201).send(jsonSafe(requirement));
  });

  app.get("/v1/mining/sites/:siteId/requirements", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const { siteId } = request.params as { siteId: string };
    await assertSiteAccess(app, request.auth!, siteId);
    const rows = await app.prisma.mineSiteRequirement.findMany({
      where: { mineSiteId: siteId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return reply.send(jsonSafe({ items: rows }));
  });

  app.post("/v1/mining/requirements/:id/verify", { preHandler: app.requirePermission("mining:manage") }, async (request, reply) => {
    const auth = request.auth!;
    const { id } = request.params as { id: string };
    const existing = await app.prisma.mineSiteRequirement.findUnique({ where: { id } });
    if (!existing) throw notFound("Requirement not found");
    await assertSiteAccess(app, auth, existing.mineSiteId);
    const input = parseOrThrow(verifyRequirementSchema, request.body ?? {});
    const requirement = await app.prisma.mineSiteRequirement.update({
      where: { id },
      data: {
        status: input.status,
        verifiedById: auth.userId,
        verifiedAt: new Date(),
        rejectionReason: input.status === "REJECTED" ? input.reason ?? "Rejected" : null,
      },
    });
    await app.audit.record({
      actorUserId: auth.userId,
      action: "mining.requirement_verified",
      entityType: "MineSiteRequirement",
      entityId: id,
      before: { status: existing.status },
      after: { status: requirement.status, reason: input.reason },
    });
    return reply.send(jsonSafe(requirement));
  });

  // --- Shift templates ------------------------------------------------------
  app.post("/v1/mining/shift-templates", { preHandler: app.requirePermission("mining:manage") }, async (request, reply) => {
    const auth = request.auth!;
    const input = parseOrThrow(createShiftTemplateSchema, request.body ?? {});
    if (input.projectId) await assertProjectAccess(app, auth, input.projectId);
    const template = await app.prisma.miningShiftTemplate.create({
      data: {
        name: input.name,
        projectId: input.projectId ?? null,
        organisationId: input.projectId ? null : auth.organisationIds[0] ?? null,
        startTime: input.startTime,
        endTime: input.endTime,
        breakMinutes: input.breakMinutes ?? 60,
        isNight: input.isNight ?? false,
        overtimeAfterHours: input.overtimeAfterHours ?? null,
        shiftPremiumPct: input.shiftPremiumPct ?? 0,
        maxScheduledHours: input.maxScheduledHours ?? 12,
      },
    });
    return reply.code(201).send(jsonSafe(template));
  });

  app.get("/v1/mining/shift-templates", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const auth = request.auth!;
    const query = parseOrThrow(listQuerySchema, request.query);
    const rows = await app.prisma.miningShiftTemplate.findMany({
      where: {
        ...(query.projectId ? { projectId: query.projectId } : {}),
        ...(auth.isPlatformStaff ? {} : { organisationId: { in: auth.organisationIds } }),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...cursorArgs(query),
    });
    return reply.send(jsonSafe(toCursorPage(rows, query.limit)));
  });

  // --- Mining equipment filter ----------------------------------------------
  app.get("/v1/mining/equipment", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const query = parseOrThrow(equipmentFilterSchema, request.query);
    const rows = await app.prisma.machine.findMany({
      where: {
        status: "PUBLISHED",
        supplierProfile: { status: "VERIFIED" },
        ...(query.miningOnly === false ? {} : { availableForMining: true }),
        ...(query.cityId ? { primaryCityId: query.cityId } : {}),
        ...(query.categoryCode ? { category: { code: query.categoryCode } } : {}),
      },
      include: {
        category: { select: { code: true, name: true } },
        class: { select: { code: true, name: true, tonnageMin: true, tonnageMax: true } },
        specValues: { include: { specDefinition: true } },
        supplierProfile: { select: { displayName: true, type: true } },
        rateCards: { where: { effectiveTo: null }, orderBy: { effectiveFrom: "desc" }, take: 1 },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...cursorArgs(query),
    });
    return reply.send(jsonSafe(toCursorPage(rows, query.limit)));
  });

  // --- Operator eligibility -------------------------------------------------
  app.get("/v1/mining/operators", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const query = parseOrThrow(operatorEligibilityQuerySchema, request.query);
    const site = query.siteId
      ? await app.prisma.mineSite.findUnique({ where: { id: query.siteId }, include: { requirements: true } })
      : null;
    if (query.siteId && !site) throw notFound("Mine site not found");

    const profiles = await app.prisma.operatorProfile.findMany({
      where: {
        status: "VERIFIED",
        isPublic: true,
        ...(query.classId ? { competencies: { some: { classId: query.classId } } } : {}),
      },
      include: {
        competencies: { select: { classId: true } },
        miningExperiences: { select: { siteType: true } },
      },
      orderBy: [{ completedJobs: "desc" }, { id: "desc" }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const page = profiles.length > query.limit ? profiles.slice(0, query.limit) : profiles;
    const items = page.map((p) => {
      const inductionReq = site?.requirements.find(
        (r) => r.scope === "OPERATOR" && r.resourceId === p.id && r.requirementType === "INDUCTION",
      );
      const eligibility = evaluateOperatorEligibility({
        requiredMachineClassIds: query.classId ? [query.classId] : [],
        operatorMachineClassIds: p.competencies.map((c) => c.classId),
        requiredExperienceYears: query.requiredExperienceYears ?? 0,
        operatorExperienceYears: p.yearsExperience ?? 0,
        operatorMiningExperienceYears: p.miningExperienceYears ?? 0,
        requiredSiteTypes: [],
        operatorSiteTypes: [...new Set(p.miningExperiences.map((e) => e.siteType))],
        requiresRemoteSite: query.requiresRemoteSite ?? false,
        operatorRemoteSiteAvailable: p.remoteSiteAvailable,
        inductionRequired: Boolean(site?.inductionRequired),
        inductionVerified: inductionReq?.status === "VERIFIED",
      });
      return {
        id: p.id,
        fullName: p.fullName,
        headline: p.headline,
        yearsExperience: p.yearsExperience,
        miningExperienceYears: p.miningExperienceYears,
        miningSiteTypes: p.miningSiteTypes,
        remoteSiteAvailable: p.remoteSiteAvailable,
        availabilityStatus: p.availabilityStatus,
        completedJobs: p.completedJobs,
        rating: p.ratingCount > 0 ? Number((p.ratingSum / p.ratingCount).toFixed(2)) : null,
        ratingCount: p.ratingCount,
        eligible: eligibility.eligible,
        blockers: eligibility.blockers,
        highlights: eligibility.highlights,
      };
    });

    return reply.send(jsonSafe({ items, nextCursor: profiles.length > query.limit ? page[page.length - 1]?.id ?? null : null }));
  });

  // --- Quote preview --------------------------------------------------------
  app.post("/v1/mining/quote", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const input = parseOrThrow(miningQuoteSchema, request.body ?? {});
    let baseRateMinor = input.baseRateMinor ?? 0n;
    if (input.machineId) {
      const machine = await app.prisma.machine.findUnique({
        where: { id: input.machineId },
        include: { rateCards: { where: { effectiveTo: null }, orderBy: { effectiveFrom: "desc" }, take: 1 } },
      });
      if (!machine) throw notFound("Machine not found");
      baseRateMinor = resolveBaseRateMinor(input.pricingBasis, machine.rateCards[0] ?? null, 1);
    }
    const policy = await resolvePolicy(app, input.cityId ?? (await app.prisma.city.findFirst({ where: { isActive: true }, select: { id: true } }))?.id ?? "");
    const pricingInput: MiningPricingInput = {
      policy,
      pricingBasis: input.pricingBasis,
      quantity: input.quantity,
      baseRateMinor,
      machineCount: input.machineCount ?? 1,
      operatorDays: input.operatorDays ?? 0,
      operatorSource: input.operatorSource ?? "NONE",
      operatorDailyRateMinor: input.operatorDailyRateMinor ?? null,
      includePdi: input.includePdi ?? false,
      pdiFeeMinor: input.pdiFeeMinor ?? null,
      mobilisationMinor: input.mobilisationMinor ?? null,
      remoteSiteSurchargeMinor: input.remoteSiteSurchargeMinor ?? null,
      standbyHours: input.standbyHours ?? null,
      standbyRateMinorPerHour: input.standbyRateMinorPerHour ?? null,
      overtimeHours: input.overtimeHours ?? null,
      overtimeRateMinorPerHour: input.overtimeRateMinorPerHour ?? null,
      fuelSurchargeMinor: input.fuelSurchargeMinor ?? null,
      productionUnit: input.productionUnit ?? null,
      outputRateMinorPerUnit: input.outputRateMinorPerUnit ?? null,
    };
    const issues = validateMiningPricingInput(pricingInput);
    if (issues.length > 0) return reply.code(422).send(jsonSafe({ error: "This mining request is not yet quotable", issues }));
    return reply.send(jsonSafe(computeMiningQuote(pricingInput)));
  });

  // --- Mining bookings ------------------------------------------------------
  app.post("/v1/mining/bookings", { preHandler: app.requirePermission("mining:project") }, async (request, reply) => {
    const input = parseOrThrow(createMiningBookingSchema, request.body ?? {});
    const result = await createMiningBooking(app, request.auth!, input);
    return reply.code(result.duplicate ? 200 : 201).send(jsonSafe(result));
  });

  app.get("/v1/mining/bookings", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const auth = request.auth!;
    const query = parseOrThrow(listQuerySchema, request.query);
    const rows = await app.prisma.booking.findMany({
      where: {
        vertical: "MINING",
        ...(auth.isPlatformStaff ? {} : { customerUserId: auth.userId }),
        ...(query.status ? { status: query.status as never } : {}),
        ...(query.projectId ? { miningProjectId: query.projectId } : {}),
        ...(query.machineId ? { machineId: query.machineId } : {}),
      },
      include: { machine: { select: { id: true, title: true } }, mineSite: { select: { id: true, name: true } }, miningProfile: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...cursorArgs(query),
    });
    return reply.send(jsonSafe(toCursorPage(rows, query.limit)));
  });

  app.get("/v1/mining/bookings/:id", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await assertMiningBookingAccess(app, request.auth!, id);
    const booking = await app.prisma.booking.findUniqueOrThrow({
      where: { id },
      include: {
        machine: { select: { id: true, title: true, availableForMining: true } },
        miningProject: true,
        mineSite: true,
        miningProfile: true,
        miningShiftLogs: { orderBy: [{ shiftDate: "desc" }, { id: "desc" }], take: 100 },
        miningProductionRecords: { orderBy: [{ productionDate: "desc" }, { id: "desc" }], take: 200 },
        miningDowntimeRecords: { orderBy: [{ startedAt: "desc" }, { id: "desc" }], take: 100 },
        miningChangeOrders: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50 },
        miningOperationalEvents: { orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: 100 },
      },
    });
    return reply.send(jsonSafe(booking));
  });

  // --- Shift logs -----------------------------------------------------------
  app.post("/v1/mining/bookings/:id/shift-logs", { preHandler: app.requirePermission("mining:operate") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(createShiftLogSchema, request.body ?? {});
    const log = await recordShiftLog(app, request.auth!, id, input);
    return reply.code(201).send(jsonSafe(log));
  });

  app.get("/v1/mining/bookings/:id/shift-logs", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await assertMiningBookingAccess(app, request.auth!, id);
    const rows = await app.prisma.miningShiftLog.findMany({
      where: { bookingId: id },
      orderBy: [{ shiftDate: "desc" }, { id: "desc" }],
      take: 200,
    });
    return reply.send(jsonSafe({ items: rows }));
  });

  // --- Production -----------------------------------------------------------
  app.post("/v1/mining/bookings/:id/production", { preHandler: app.requirePermission("mining:operate") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(createProductionSchema, request.body ?? {});
    const record = await recordProduction(app, request.auth!, id, input);
    return reply.code(201).send(jsonSafe(record));
  });

  app.get("/v1/mining/bookings/:id/production", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await assertMiningBookingAccess(app, request.auth!, id);
    const rows = await app.prisma.miningProductionRecord.findMany({
      where: { bookingId: id },
      orderBy: [{ productionDate: "desc" }, { id: "desc" }],
      take: 500,
    });
    return reply.send(jsonSafe({ items: rows }));
  });

  // --- Operational events ---------------------------------------------------
  app.post("/v1/mining/bookings/:id/events", { preHandler: app.requirePermission("mining:operate") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(createMiningEventSchema, request.body ?? {});
    const event = await recordMiningEvent(app, request.auth!, id, input);
    return reply.code(201).send(jsonSafe(event));
  });

  app.get("/v1/mining/bookings/:id/events", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await assertMiningBookingAccess(app, request.auth!, id);
    const query = parseOrThrow(listQuerySchema, request.query);
    const rows = await app.prisma.miningOperationalEvent.findMany({
      where: { bookingId: id, ...(query.status ? { type: query.status as never } : {}) },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      ...cursorArgs(query),
    });
    return reply.send(jsonSafe(toCursorPage(rows, query.limit)));
  });

  // --- Downtime & maintenance ----------------------------------------------
  app.post("/v1/mining/bookings/:id/downtime", { preHandler: app.requirePermission("mining:operate") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(createDowntimeSchema, request.body ?? {});
    const record = await reportDowntime(app, request.auth!, id, input);
    return reply.code(201).send(jsonSafe(record));
  });

  app.get("/v1/mining/bookings/:id/downtime", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await assertMiningBookingAccess(app, request.auth!, id);
    const rows = await app.prisma.miningDowntimeRecord.findMany({
      where: { bookingId: id },
      orderBy: [{ startedAt: "desc" }, { id: "desc" }],
      take: 200,
    });
    return reply.send(jsonSafe({ items: rows }));
  });

  app.patch("/v1/mining/downtime/:id", { preHandler: app.requirePermission("mining:manage") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(updateDowntimeSchema, request.body ?? {});
    const updated = await updateDowntime(app, request.auth!, id, input);
    return reply.send(jsonSafe(updated));
  });

  app.get("/v1/mining/downtime", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const query = parseOrThrow(listQuerySchema, request.query);
    const rows = await app.prisma.miningDowntimeRecord.findMany({
      where: {
        ...(query.status ? { status: query.status as never } : {}),
        ...(query.machineId ? { machineId: query.machineId } : {}),
      },
      orderBy: [{ startedAt: "desc" }, { id: "desc" }],
      ...cursorArgs(query),
    });
    return reply.send(jsonSafe(toCursorPage(rows, query.limit)));
  });

  // --- Change orders --------------------------------------------------------
  app.post("/v1/mining/bookings/:id/change-orders", { preHandler: app.requirePermission("mining:project") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(createChangeOrderSchema, request.body ?? {});
    const co = await createChangeOrder(app, request.auth!, id, input);
    return reply.code(201).send(jsonSafe(co));
  });

  app.get("/v1/mining/bookings/:id/change-orders", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await assertMiningBookingAccess(app, request.auth!, id);
    const rows = await app.prisma.miningChangeOrder.findMany({
      where: { bookingId: id },
      include: { events: { orderBy: { createdAt: "asc" } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
    });
    return reply.send(jsonSafe({ items: rows }));
  });

  // The acting party is validated inside the service: only the booking's own
  // customer may give customer approval, and operations approval needs staff.
  app.post("/v1/mining/change-orders/:id/decision", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const auth = request.auth!;
    const { id } = request.params as { id: string };
    const input = parseOrThrow(changeOrderDecisionSchema, request.body ?? {});
    // The acting party may be supplied explicitly; otherwise a platform-staff
    // caller acts as operations and everyone else as the customer. Authorisation
    // for the chosen party is enforced in the service layer.
    const party = (request.body as { party?: string } | undefined)?.party;
    const resolved = party === "OPERATIONS" || party === "CUSTOMER" ? party : auth.isPlatformStaff ? "OPERATIONS" : "CUSTOMER";
    const updated = await decideChangeOrder(app, auth, id, resolved, input);
    return reply.send(jsonSafe(updated));
  });

  // --- Compliance status ----------------------------------------------------
  app.get("/v1/mining/compliance", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const query = parseOrThrow(listQuerySchema, request.query);
    const rows = await app.prisma.mineSiteRequirement.findMany({
      where: {
        isMandatory: true,
        ...(query.status ? { status: query.status as never } : {}),
      },
      include: { mineSite: { select: { id: true, name: true, projectId: true } } },
      orderBy: [{ status: "asc" }, { expiresAt: "asc" }, { id: "desc" }],
      ...cursorArgs(query),
    });
    const gate = evaluateComplianceGate(
      rows.map((r) => ({ type: r.requirementType, title: r.title, mandatory: r.isMandatory, status: r.status, expiresAt: r.expiresAt })),
    );
    return reply.send(jsonSafe({ ...toCursorPage(rows, query.limit), cleared: gate.cleared, blockers: gate.blockers }));
  });

  // --- Dashboards -----------------------------------------------------------
  // Customer/machine-owner/operator/technician dashboards are self-scoped by the
  // caller's own org / user id, so `mining:read` is sufficient. The operations
  // and finance boards are cross-tenant and therefore require `mining:manage`.
  app.get("/v1/mining/dashboards/customer", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    return reply.send(jsonSafe(await customerMiningDashboard(app, request.auth!)));
  });

  app.get("/v1/mining/dashboards/operations", { preHandler: app.requirePermission("mining:manage") }, async (request, reply) => {
    return reply.send(jsonSafe(await operationsMiningDashboard(app)));
  });

  app.get("/v1/mining/dashboards/finance", { preHandler: app.requirePermission("mining:manage") }, async (request, reply) => {
    return reply.send(jsonSafe(await financeMiningDashboard(app)));
  });

  app.get("/v1/mining/dashboards/machine-owner", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    return reply.send(jsonSafe(await machineOwnerMiningDashboard(app, request.auth!)));
  });

  app.get("/v1/mining/dashboards/operator", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    return reply.send(jsonSafe(await operatorMiningDashboard(app, request.auth!)));
  });

  app.get("/v1/mining/dashboards/technician", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    return reply.send(jsonSafe(await technicianMiningDashboard(app, request.auth!)));
  });
}
