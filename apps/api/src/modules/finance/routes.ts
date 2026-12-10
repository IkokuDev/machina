import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { badRequest } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import {
  approveCostAllocation,
  approvePricingRule,
  approveProfitabilityException,
  approveTaxConfiguration,
  cashflowForecast,
  computeAndStoreProfitability,
  createPricingRule,
  createTaxConfiguration,
  financialOverview,
  getFundsCustodyPolicy,
  getLatestPricingSnapshot,
  getPricingRule,
  listBookingProfitability,
  listCostAllocations,
  listPricingRules,
  listSettlementSchedules,
  listTaxConfigurations,
  payablesView,
  profitabilityByDimension,
  recordCostAllocation,
  refundsAndDisputesView,
  retirePricingRule,
  settlementsView,
  setFundsCustodyPolicy,
  submitPricingRule,
  upsertSettlementSchedule,
} from "./service.js";
import {
  changeMachineStatus,
  checkBookingResourceConflicts,
  createDamageAssessment,
  createMiningComplianceRecord,
  getMachineLifecycle,
  listDamageAssessments,
  listMiningComplianceRecords,
  listResourceRequirements,
  machinesAdvertisedButBlocked,
  miningComplianceDashboard,
  reviewMiningComplianceRecord,
  setResourceRequirements,
  updateDamageAssessment,
  DAMAGE_DISCLAIMER,
  MINING_COMPLIANCE_DISCLAIMER,
} from "./operations.js";

// ---------------------------------------------------------------------------
// Shared parsers
// ---------------------------------------------------------------------------

const rangeQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  currencyCode: z.string().min(3).max(8).optional(),
});

function parseRange(query: unknown) {
  const q = parseOrThrow(rangeQuerySchema, query ?? {});
  return {
    from: q.from ? new Date(q.from) : undefined,
    to: q.to ? new Date(q.to) : undefined,
    currencyCode: q.currencyCode,
  };
}

const minorUnits = z
  .union([z.string().regex(/^\d+$/), z.number().int().nonnegative()])
  .transform((v) => BigInt(v));

const pricingRuleCreateSchema = z.object({
  name: z.string().min(3).max(160),
  vertical: z.enum(["CONSTRUCTION", "MINING"]).nullable().optional(),
  equipmentCategoryId: z.string().min(1).nullable().optional(),
  customerType: z.string().min(1).nullable().optional(),
  supplierType: z.string().min(1).nullable().optional(),
  pricingBasis: z.enum(["HOURLY", "DAILY", "PER_SHIFT", "WEEKLY", "PROJECT", "STANDBY", "OUTPUT_LINKED"]).nullable().optional(),
  currencyCode: z.string().regex(/^[A-Z]{3}$/),
  customerConvenienceFeePct: z.number().int().min(0).max(100).nullable().optional(),
  supplierCommissionPct: z.number().int().min(0).max(100).nullable().optional(),
  operatorServiceChargePct: z.number().int().min(0).max(100).nullable().optional(),
  pdiChargeMinor: minorUnits.nullable().optional(),
  mobilisationChargePct: z.number().int().min(0).max(100).nullable().optional(),
  miningPremiumPct: z.number().int().min(0).max(100).nullable().optional(),
  minPlatformFeeMinor: minorUnits.nullable().optional(),
  maxPlatformFeeMinor: minorUnits.nullable().optional(),
  taxTreatment: z.string().max(120).nullable().optional(),
  priority: z.number().int().min(0).max(1000).optional(),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().nullable().optional(),
  reason: z.string().max(500).nullable().optional(),
});

const reasonSchema = z.object({ reason: z.string().min(3).max(500).optional() });

const costCreateSchema = z.object({
  bookingId: z.string().min(1),
  quoteSessionId: z.string().min(1).nullable().optional(),
  vertical: z.enum(["CONSTRUCTION", "MINING"]).optional(),
  costCategory: z.enum([
    "SUPPLIER_PAYOUT",
    "OPERATOR_PAYOUT",
    "LOWBED_PAYOUT",
    "PDI_COST",
    "PAYMENT_PROVIDER_FEE",
    "INSURANCE",
    "BREAKDOWN_RESERVE",
    "REFUND_EXPOSURE",
    "FUEL",
    "ACCOMMODATION_TRANSPORT",
    "MOBILISATION",
    "CUSTOMER_SERVICE_INCIDENT",
    "OTHER_DIRECT_COST",
  ]),
  state: z.enum(["ESTIMATED", "APPROVED", "INVOICED", "PAID", "RECONCILED", "DISPUTED"]).optional(),
  amountMinor: minorUnits,
  currencyCode: z.string().min(3).max(8),
  taxTreatment: z.string().max(120).nullable().optional(),
  supplierProfileId: z.string().nullable().optional(),
  machineId: z.string().nullable().optional(),
  operatorProfileId: z.string().nullable().optional(),
  lowbedVehicleId: z.string().nullable().optional(),
  technicianProfileId: z.string().nullable().optional(),
  projectId: z.string().nullable().optional(),
  miningProjectId: z.string().nullable().optional(),
  providerReference: z.string().max(200).nullable().optional(),
  accountingPeriod: z.string().max(20).nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});

const taxCreateSchema = z.object({
  taxType: z.enum(["VAT", "WITHHOLDING", "OTHER"]),
  name: z.string().min(3).max(160),
  rateBp: z.number().int().min(0).max(10000),
  inclusive: z.boolean().optional(),
  jurisdiction: z.string().max(8).optional(),
  vertical: z.enum(["CONSTRUCTION", "MINING"]).nullable().optional(),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().nullable().optional(),
  reason: z.string().max(500).optional(),
});

const settlementSchema = z.object({
  name: z.string().min(3).max(160),
  vertical: z.enum(["CONSTRUCTION", "MINING"]).nullable().optional(),
  trigger: z.enum(["BOOKING_COMPLETED", "PDI_PASSED", "DISPATCH_READY", "MANUAL"]).optional(),
  delayDays: z.number().int().min(0).max(120).optional(),
  holdbackPct: z.number().int().min(0).max(100).optional(),
  currencyCode: z.string().min(3).max(8).optional(),
  requiresPdiPassed: z.boolean().optional(),
  blockedByDispute: z.boolean().optional(),
  status: z.enum(["DRAFT", "PENDING_APPROVAL", "ACTIVE", "RETIRED"]).optional(),
  reason: z.string().max(500).optional(),
});

const custodySchema = z.object({
  custodyStatus: z.enum(["PAYMENT_PENDING", "GATEWAY_HELD", "SAFEGUARDED_BY_PARTNER", "ELIGIBLE_FOR_SETTLEMENT", "DISPUTE_HOLD", "SETTLED"]),
  provider: z.string().max(120).nullable().optional(),
  partnerName: z.string().max(160).nullable().optional(),
  settlementTerms: z.string().max(1000).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

const resourceSchema = z.object({
  requirements: z
    .array(
      z.object({
        resourceType: z.enum(["MACHINE", "OPERATOR", "LOWBED", "PDI_TECHNICIAN", "SAFETY_OFFICER", "FUEL"]),
        state: z.enum(["REQUIRED", "OPTIONAL", "CUSTOMER_PROVIDED", "NOT_APPLICABLE"]),
        resourceId: z.string().nullable().optional(),
        note: z.string().max(300).nullable().optional(),
      }),
    )
    .max(10),
});

const machineStatusSchema = z.object({
  toStatus: z.enum([
    "DRAFT",
    "PENDING_VERIFICATION",
    "PENDING_INSPECTION",
    "PUBLISHED",
    "RESERVED",
    "DISPATCHED",
    "DEPLOYED",
    "MAINTENANCE_REQUIRED",
    "UNDER_REPAIR",
    "DAMAGED",
    "SUSPENDED",
    "RETIRED",
  ]),
  eventType: z.string().max(60).optional(),
  reason: z.string().max(500).nullable().optional(),
  hourMeterReading: z.number().nonnegative().nullable().optional(),
});

const complianceCreateSchema = z.object({
  type: z.enum(["ORGANISATION_VERIFICATION", "MINERAL_TITLE", "LICENCE", "MINE_SITE_ASSESSMENT", "SAFETY_PLAN", "INSURANCE_POLICY", "EQUIPMENT_SUITABILITY"]),
  title: z.string().min(3).max(200),
  organisationId: z.string().nullable().optional(),
  miningProjectId: z.string().nullable().optional(),
  mineSiteId: z.string().nullable().optional(),
  referenceNumber: z.string().max(200).nullable().optional(),
  issuingAuthority: z.string().max(200).nullable().optional(),
  expiresAt: z.coerce.date().nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

const complianceReviewSchema = z.object({ decision: z.enum(["APPROVED", "REJECTED", "EXPIRED"]), reason: z.string().max(500).optional() });

const damageCreateSchema = z.object({
  machineId: z.string().min(1),
  bookingId: z.string().nullable().optional(),
  incidentId: z.string().nullable().optional(),
  pdiOrderId: z.string().nullable().optional(),
  classification: z.enum(["EXISTING_DAMAGE", "NORMAL_WEAR", "NEW_DAMAGE"]).optional(),
  responsibleParty: z.string().max(80).nullable().optional(),
  description: z.string().min(3).max(1000),
  repairEstimateMinor: minorUnits.nullable().optional(),
  insuranceClaimRef: z.string().max(200).nullable().optional(),
  evidence: z.unknown().optional(),
});

const damageUpdateSchema = z.object({
  status: z.enum(["REPORTED", "UNDER_REVIEW", "ASSESSED", "DISPUTED", "CLAIMED", "RESOLVED"]).optional(),
  responsibleParty: z.string().max(80).nullable().optional(),
  finalCostMinor: minorUnits.nullable().optional(),
  finalCostAllocation: z.string().max(120).nullable().optional(),
  insuranceClaimRef: z.string().max(200).nullable().optional(),
  decisionReason: z.string().max(500).nullable().optional(),
});

const profitabilityRecalcSchema = z.object({ thresholdBp: z.number().int().min(0).max(10000).optional(), recalculate: z.boolean().optional() });
const exceptionSchema = z.object({ reason: z.string().min(3).max(500) });

/**
 * Admin financial control centre (§9, §18) + pricing-rule administration (§5)
 * + the safe operational controls (§13–§16).
 *
 * Every route is gated on a platform permission (the auth plugin treats the
 * `/v1/admin/` prefix as the platform surface, so an organisation role can
 * never satisfy one of these). Money is returned via `jsonSafe` (BigInt → str).
 */
export async function financeRoutes(app: FastifyInstance) {
  // --- Overview & reports --------------------------------------------------
  app.get("/v1/admin/finance/overview", { preHandler: app.requirePermission("financial:read") }, async (request, reply) => {
    return reply.send(jsonSafe(await financialOverview(app, parseRange(request.query))));
  });

  app.get("/v1/admin/finance/revenue", { preHandler: app.requirePermission("financial:read") }, async (request, reply) => {
    const overview = await financialOverview(app, parseRange(request.query));
    return reply.send(jsonSafe({ currencyCode: overview.currencyCode, generatedAt: overview.generatedAt, metrics: overview.metrics, definitions: overview.definitions }));
  });

  app.get("/v1/admin/finance/bookings", { preHandler: app.requirePermission("profitability:read") }, async (request, reply) => {
    const q = parseOrThrow(z.object({ status: z.string().optional(), vertical: z.enum(["CONSTRUCTION", "MINING"]).optional(), limit: z.coerce.number().int().min(1).max(500).optional() }), request.query ?? {});
    return reply.send(jsonSafe({ items: await listBookingProfitability(app, q) }));
  });

  app.get("/v1/admin/finance/bookings/:id/profitability", { preHandler: app.requirePermission("profitability:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = await computeAndStoreProfitability(app, id, { recalculate: false });
    const snapshot = await getLatestPricingSnapshot(app, { bookingId: id });
    const allocations = await listCostAllocations(app, { bookingId: id });
    return reply.send(jsonSafe({ profitability: row, pricingSnapshot: snapshot, costAllocations: allocations }));
  });

  app.post("/v1/admin/finance/bookings/:id/profitability/recalculate", { preHandler: app.requirePermission("profitability:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(profitabilityRecalcSchema, request.body ?? {});
    return reply.send(jsonSafe(await computeAndStoreProfitability(app, id, { thresholdBp: input.thresholdBp, recalculate: true })));
  });

  app.post("/v1/admin/finance/bookings/:id/profitability/exception", { preHandler: app.requirePermission("financial:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(exceptionSchema, request.body ?? {});
    return reply.send(jsonSafe(await approveProfitabilityException(app, request.auth!, id, input.reason)));
  });

  app.get("/v1/admin/finance/costs", { preHandler: app.requirePermission("cost:manage") }, async (request, reply) => {
    const q = parseOrThrow(z.object({ bookingId: z.string().optional(), costCategory: z.string().optional(), state: z.string().optional() }), request.query ?? {});
    return reply.send(jsonSafe({ items: await listCostAllocations(app, q) }));
  });

  app.post("/v1/admin/finance/costs", { preHandler: app.requirePermission("cost:manage") }, async (request, reply) => {
    const input = parseOrThrow(costCreateSchema, request.body ?? {});
    return reply.code(201).send(jsonSafe(await recordCostAllocation(app, request.auth!, input)));
  });

  app.post("/v1/admin/finance/costs/:id/approve", { preHandler: app.requirePermission("cost:manage") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.send(jsonSafe(await approveCostAllocation(app, request.auth!, id)));
  });

  app.get("/v1/admin/finance/payables", { preHandler: app.requirePermission("payables:read") }, async (request, reply) => {
    return reply.send(jsonSafe(await payablesView(app, parseRange(request.query))));
  });

  app.get("/v1/admin/finance/settlements", { preHandler: app.requirePermission("settlement:manage") }, async (request, reply) => {
    return reply.send(jsonSafe(await settlementsView(app, parseRange(request.query))));
  });

  app.get("/v1/admin/finance/reconciliation", { preHandler: app.requirePermission("reconciliation:view") }, async (request, reply) => {
    return reply.send(jsonSafe(await settlementsView(app, parseRange(request.query))));
  });

  app.get("/v1/admin/finance/refunds", { preHandler: app.requirePermission("refund:initiate") }, async (request, reply) => {
    const view = await refundsAndDisputesView(app, parseRange(request.query));
    return reply.send(jsonSafe({ currencyCode: view.currencyCode, generatedAt: view.generatedAt, refunds: view.refunds }));
  });

  app.get("/v1/admin/finance/disputes", { preHandler: app.requirePermission("dispute:read") }, async (request, reply) => {
    const view = await refundsAndDisputesView(app, parseRange(request.query));
    return reply.send(jsonSafe({ currencyCode: view.currencyCode, generatedAt: view.generatedAt, disputes: view.disputes }));
  });

  app.get("/v1/admin/finance/cashflow", { preHandler: app.requirePermission("financial:read") }, async (request, reply) => {
    return reply.send(jsonSafe(await cashflowForecast(app, parseRange(request.query))));
  });

  app.get("/v1/admin/finance/reports", { preHandler: app.requirePermission("profitability:read") }, async (request, reply) => {
    const q = parseOrThrow(
      z.object({
        dimension: z.enum(["vertical", "currency", "city", "equipmentCategory", "customerOrganisation", "status"]).default("vertical"),
        from: z.string().optional(),
        to: z.string().optional(),
        currencyCode: z.string().optional(),
      }),
      request.query ?? {},
    );
    return reply.send(jsonSafe(await profitabilityByDimension(app, q.dimension, { from: q.from ? new Date(q.from) : undefined, to: q.to ? new Date(q.to) : undefined, currencyCode: q.currencyCode })));
  });

  // --- Pricing rules (§5, §9) ----------------------------------------------
  app.get("/v1/admin/pricing-rules", { preHandler: app.requirePermission("pricing:read") }, async (request, reply) => {
    const q = parseOrThrow(z.object({ status: z.string().optional(), vertical: z.string().optional() }), request.query ?? {});
    return reply.send(jsonSafe({ items: await listPricingRules(app, q) }));
  });

  app.get("/v1/admin/pricing-rules/:id", { preHandler: app.requirePermission("pricing:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.send(jsonSafe(await getPricingRule(app, id)));
  });

  app.post("/v1/admin/pricing-rules", { preHandler: app.requirePermission("pricing:manage") }, async (request, reply) => {
    const input = parseOrThrow(pricingRuleCreateSchema, request.body ?? {});
    return reply.code(201).send(jsonSafe(await createPricingRule(app, request.auth!, input)));
  });

  app.post("/v1/admin/pricing-rules/:id/submit", { preHandler: app.requirePermission("pricing:manage") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.send(jsonSafe(await submitPricingRule(app, request.auth!, id)));
  });

  app.post("/v1/admin/pricing-rules/:id/approve", { preHandler: app.requirePermission("pricing:approve") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(reasonSchema, request.body ?? {});
    return reply.send(jsonSafe(await approvePricingRule(app, request.auth!, id, input.reason)));
  });

  app.post("/v1/admin/pricing-rules/:id/retire", { preHandler: app.requirePermission("pricing:approve") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(z.object({ reason: z.string().min(3).max(500) }), request.body ?? {});
    return reply.send(jsonSafe(await retirePricingRule(app, request.auth!, id, input.reason)));
  });

  // --- Tax, settlement schedules, funds custody (§11, §12) -----------------
  app.get("/v1/admin/finance/tax-configurations", { preHandler: app.requirePermission("tax:manage") }, async (_request, reply) => {
    return reply.send(jsonSafe({ items: await listTaxConfigurations(app), nature: "CONFIGURED_ASSUMPTION" }));
  });

  app.post("/v1/admin/finance/tax-configurations", { preHandler: app.requirePermission("tax:manage") }, async (request, reply) => {
    const input = parseOrThrow(taxCreateSchema, request.body ?? {});
    return reply.code(201).send(jsonSafe(await createTaxConfiguration(app, request.auth!, input)));
  });

  app.post("/v1/admin/finance/tax-configurations/:id/approve", { preHandler: app.requirePermission("tax:manage") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.send(jsonSafe(await approveTaxConfiguration(app, request.auth!, id)));
  });

  app.get("/v1/admin/finance/settlement-schedules", { preHandler: app.requirePermission("settlement:manage") }, async (_request, reply) => {
    return reply.send(jsonSafe({ items: await listSettlementSchedules(app) }));
  });

  app.post("/v1/admin/finance/settlement-schedules", { preHandler: app.requirePermission("settlement:manage") }, async (request, reply) => {
    const input = parseOrThrow(settlementSchema, request.body ?? {});
    return reply.code(201).send(jsonSafe(await upsertSettlementSchedule(app, request.auth!, input)));
  });

  app.get("/v1/admin/finance/funds-custody", { preHandler: app.requirePermission("financial:read") }, async (_request, reply) => {
    return reply.send(jsonSafe({ policy: await getFundsCustodyPolicy(app) }));
  });

  app.put("/v1/admin/finance/funds-custody", { preHandler: app.requirePermission("funds:custody:manage") }, async (request, reply) => {
    const input = parseOrThrow(custodySchema, request.body ?? {});
    return reply.send(jsonSafe(await setFundsCustodyPolicy(app, request.auth!, input)));
  });

  // --- Machine lifecycle (§14) --------------------------------------------
  app.get("/v1/admin/machines/:id/lifecycle", { preHandler: app.requirePermission("machine:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.send(jsonSafe(await getMachineLifecycle(app, id)));
  });

  app.post("/v1/admin/machines/:id/status", { preHandler: app.requirePermission("machine:manage") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(machineStatusSchema, request.body ?? {});
    return reply.send(jsonSafe(await changeMachineStatus(app, request.auth!, { machineId: id, ...input })));
  });

  app.get("/v1/admin/operations/machines-advertised-but-blocked", { preHandler: app.requirePermission("observability:read") }, async (_request, reply) => {
    return reply.send(jsonSafe({ items: await machinesAdvertisedButBlocked(app) }));
  });

  // --- Booking resource requirements (§13) --------------------------------
  app.get("/v1/admin/bookings/:id/resources", { preHandler: app.requirePermission("booking:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.send(jsonSafe({ items: await listResourceRequirements(app, id) }));
  });

  app.post("/v1/admin/bookings/:id/resources", { preHandler: app.requirePermission("booking:manage") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(resourceSchema, request.body ?? {});
    return reply.send(jsonSafe({ items: await setResourceRequirements(app, request.auth!, id, input.requirements) }));
  });

  app.get("/v1/admin/bookings/:id/resource-conflicts", { preHandler: app.requirePermission("booking:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.send(jsonSafe(await checkBookingResourceConflicts(app, id)));
  });

  // --- Mining compliance (§15) --------------------------------------------
  app.get("/v1/admin/mining/compliance", { preHandler: app.requirePermission("mining:read") }, async (request, reply) => {
    const q = parseOrThrow(z.object({ type: z.string().optional(), status: z.string().optional(), organisationId: z.string().optional() }), request.query ?? {});
    return reply.send(jsonSafe({ disclaimer: MINING_COMPLIANCE_DISCLAIMER, items: await listMiningComplianceRecords(app, q) }));
  });

  app.get("/v1/admin/mining/compliance/dashboard", { preHandler: app.requirePermission("mining:read") }, async (_request, reply) => {
    return reply.send(jsonSafe(await miningComplianceDashboard(app)));
  });

  app.post("/v1/admin/mining/compliance", { preHandler: app.requirePermission("mining:manage") }, async (request, reply) => {
    const input = parseOrThrow(complianceCreateSchema, request.body ?? {});
    return reply.code(201).send(jsonSafe({ disclaimer: MINING_COMPLIANCE_DISCLAIMER, record: await createMiningComplianceRecord(app, request.auth!, input) }));
  });

  app.post("/v1/admin/mining/compliance/:id/review", { preHandler: app.requirePermission("mining:approve") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(complianceReviewSchema, request.body ?? {});
    return reply.send(jsonSafe(await reviewMiningComplianceRecord(app, request.auth!, id, input.decision, input.reason)));
  });

  // --- Damage assessments (§16) -------------------------------------------
  app.get("/v1/admin/damage-assessments", { preHandler: app.requirePermission("machine:read") }, async (request, reply) => {
    const q = parseOrThrow(z.object({ machineId: z.string().optional(), bookingId: z.string().optional(), status: z.string().optional() }), request.query ?? {});
    return reply.send(jsonSafe({ disclaimer: DAMAGE_DISCLAIMER, items: await listDamageAssessments(app, q) }));
  });

  app.post("/v1/admin/damage-assessments", { preHandler: app.requirePermission("machine:manage") }, async (request, reply) => {
    const input = parseOrThrow(damageCreateSchema, request.body ?? {});
    if (input.classification && !["EXISTING_DAMAGE", "NORMAL_WEAR", "NEW_DAMAGE"].includes(input.classification)) {
      throw badRequest("Invalid damage classification");
    }
    return reply.code(201).send(jsonSafe({ disclaimer: DAMAGE_DISCLAIMER, assessment: await createDamageAssessment(app, request.auth!, input) }));
  });

  app.patch("/v1/admin/damage-assessments/:id", { preHandler: app.requirePermission("machine:manage") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(damageUpdateSchema, request.body ?? {});
    return reply.send(jsonSafe({ disclaimer: DAMAGE_DISCLAIMER, assessment: await updateDamageAssessment(app, request.auth!, id, input) }));
  });
}
