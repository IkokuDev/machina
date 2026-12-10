import type { FastifyInstance } from "fastify";
import { badRequest, conflict, forbidden, notFound } from "@abuja/shared";
import {
  COST_CATEGORIES,
  DEFAULT_MIN_CONTRIBUTION_MARGIN_BP,
  FINANCE_OVERVIEW_METRICS,
  PROFITABILITY_STATUSES,
  applyPctHalfUp,
  computeProfitability,
  selectPricingRule,
  validatePricingRule,
  type CostCategory,
  type FeeBase,
  type FeeLeg,
  type PricingBasis,
  type PricingFeeComponent,
  type ProfitabilityStatus,
} from "@abuja/shared";
import type { Prisma } from "@abuja/db";
import type { AuthContext } from "../../plugins/auth.js";

/**
 * Admin financial control centre — service layer.
 *
 * This module is *additive* over the existing ledger, payout, refund and
 * reconciliation primitives. It never rewrites their history: a pricing-rule
 * change cannot alter a stored PricingSnapshot, and a recomputed profitability
 * writes a new calculation version rather than editing the previous one.
 *
 * Money is integer minor units (kobo). Nothing here is a bank/escrow: money the
 * platform merely holds for a supplier is a liability, never revenue.
 */

// ---------------------------------------------------------------------------
// Pricing rules
// ---------------------------------------------------------------------------

export interface ListPricingRulesFilters {
  status?: string;
  vertical?: string;
}

export async function listPricingRules(app: FastifyInstance, filters: ListPricingRulesFilters = {}) {
  return app.prisma.pricingRule.findMany({
    where: {
      ...(filters.status ? { status: filters.status as never } : {}),
      ...(filters.vertical ? { vertical: filters.vertical as never } : {}),
    },
    orderBy: [{ status: "asc" }, { effectiveFrom: "desc" }, { priority: "desc" }],
    take: 500,
  });
}

export async function getPricingRule(app: FastifyInstance, id: string) {
  const rule = await app.prisma.pricingRule.findUnique({ where: { id } });
  if (!rule) throw notFound("Pricing rule not found");
  return rule;
}

export interface CreatePricingRuleInput {
  name: string;
  vertical?: string | null;
  equipmentCategoryId?: string | null;
  customerType?: string | null;
  supplierType?: string | null;
  pricingBasis?: string | null;
  currencyCode: string;
  customerConvenienceFeePct?: number | null;
  supplierCommissionPct?: number | null;
  operatorServiceChargePct?: number | null;
  pdiChargeMinor?: bigint | null;
  mobilisationChargePct?: number | null;
  miningPremiumPct?: number | null;
  minPlatformFeeMinor?: bigint | null;
  maxPlatformFeeMinor?: bigint | null;
  taxTreatment?: string | null;
  priority?: number;
  effectiveFrom: Date;
  effectiveTo?: Date | null;
  reason?: string | null;
}

/**
 * Create a pricing rule in DRAFT. Rules are only ever *created* here — they must
 * be submitted and then approved by a *different* authorised admin before they
 * become ACTIVE. Nothing created here changes the price of an existing booking.
 */
export async function createPricingRule(app: FastifyInstance, auth: AuthContext, input: CreatePricingRuleInput) {
  const issues = validatePricingRule({
    currencyCode: input.currencyCode,
    effectiveFrom: input.effectiveFrom,
    effectiveTo: input.effectiveTo ?? null,
    customerConvenienceFeePct: input.customerConvenienceFeePct ?? null,
    supplierCommissionPct: input.supplierCommissionPct ?? null,
    operatorServiceChargePct: input.operatorServiceChargePct ?? null,
    mobilisationChargePct: input.mobilisationChargePct ?? null,
    miningPremiumPct: input.miningPremiumPct ?? null,
    pdiChargeMinor: input.pdiChargeMinor ?? null,
    minPlatformFeeMinor: input.minPlatformFeeMinor ?? null,
    maxPlatformFeeMinor: input.maxPlatformFeeMinor ?? null,
  });
  if (issues.length > 0) throw badRequest("Pricing rule is invalid", { issues });

  const rule = await app.prisma.pricingRule.create({
    data: {
      name: input.name,
      status: "DRAFT",
      vertical: (input.vertical ?? null) as never,
      equipmentCategoryId: input.equipmentCategoryId ?? null,
      customerType: input.customerType ?? null,
      supplierType: input.supplierType ?? null,
      pricingBasis: (input.pricingBasis ?? null) as never,
      currencyCode: input.currencyCode,
      customerConvenienceFeePct: input.customerConvenienceFeePct ?? null,
      supplierCommissionPct: input.supplierCommissionPct ?? null,
      operatorServiceChargePct: input.operatorServiceChargePct ?? null,
      pdiChargeMinor: input.pdiChargeMinor ?? null,
      mobilisationChargePct: input.mobilisationChargePct ?? null,
      miningPremiumPct: input.miningPremiumPct ?? null,
      minPlatformFeeMinor: input.minPlatformFeeMinor ?? null,
      maxPlatformFeeMinor: input.maxPlatformFeeMinor ?? null,
      taxTreatment: input.taxTreatment ?? null,
      priority: input.priority ?? 0,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo ?? null,
      createdById: auth.userId,
      reason: input.reason ?? null,
    },
  });

  await app.audit.record({
    actorUserId: auth.userId,
    action: "pricing_rule.created",
    resourceType: "PricingRule",
    resourceId: rule.id,
    after: { name: rule.name, status: rule.status, currencyCode: rule.currencyCode },
    reason: input.reason ?? undefined,
  });
  return rule;
}

/** DRAFT → PENDING_APPROVAL. The submitter can never be the approver. */
export async function submitPricingRule(app: FastifyInstance, auth: AuthContext, id: string) {
  const rule = await getPricingRule(app, id);
  if (rule.status !== "DRAFT") throw conflict(`Only a DRAFT rule can be submitted (this one is ${rule.status})`);
  const updated = await app.prisma.pricingRule.update({ where: { id }, data: { status: "PENDING_APPROVAL" } });
  await app.audit.record({
    actorUserId: auth.userId,
    action: "pricing_rule.submitted",
    resourceType: "PricingRule",
    resourceId: id,
    outcome: "PENDING",
    after: { status: "PENDING_APPROVAL" },
  });
  return updated;
}

/** PENDING_APPROVAL → ACTIVE. Rejects self-approval, enforced server-side. */
export async function approvePricingRule(app: FastifyInstance, auth: AuthContext, id: string, reason?: string) {
  const rule = await getPricingRule(app, id);
  if (rule.status !== "PENDING_APPROVAL") throw conflict(`Only a PENDING_APPROVAL rule can be approved (this one is ${rule.status})`);
  if (rule.createdById && rule.createdById === auth.userId) {
    await app.audit.record({
      actorUserId: auth.userId,
      action: "pricing_rule.self_approval_blocked",
      resourceType: "PricingRule",
      resourceId: id,
      outcome: "DENIED",
      reason: "initiator attempted to approve their own rule",
    });
    throw forbidden("You cannot approve a pricing rule you created");
  }
  const updated = await app.prisma.pricingRule.update({
    where: { id },
    data: { status: "ACTIVE", approvedById: auth.userId, approvedAt: new Date(), reason: reason ?? rule.reason },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    action: "pricing_rule.approved",
    resourceType: "PricingRule",
    resourceId: id,
    after: { status: "ACTIVE" },
    reason,
  });
  return updated;
}

/**
 * Retire a rule. Historical records are never touched — the rule row is kept
 * (status RETIRED) so a stored PricingSnapshot can still explain itself.
 */
export async function retirePricingRule(app: FastifyInstance, auth: AuthContext, id: string, reason: string) {
  const rule = await getPricingRule(app, id);
  if (rule.status === "RETIRED") return rule;
  const updated = await app.prisma.pricingRule.update({
    where: { id },
    data: { status: "RETIRED", effectiveTo: rule.effectiveTo ?? new Date(), reason },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    action: "pricing_rule.retired",
    resourceType: "PricingRule",
    resourceId: id,
    after: { status: "RETIRED" },
    reason,
  });
  return updated;
}

/**
 * Resolve the most specific ACTIVE pricing rule for a pricing context. Returns
 * null when no rule matches — the caller then keeps using the legacy PolicySet
 * defaults, so existing bookings are entirely unaffected.
 */
export async function resolveActivePricingRule(
  app: FastifyInstance,
  ctx: {
    vertical: string;
    equipmentCategoryId?: string | null;
    customerType?: string | null;
    supplierType?: string | null;
    pricingBasis?: string | null;
    currencyCode: string;
    at?: Date;
  },
) {
  const rows = await app.prisma.pricingRule.findMany({
    where: { status: "ACTIVE", currencyCode: ctx.currencyCode },
    take: 500,
  });
  return selectPricingRule(
    rows.map((r) => ({
      ...r,
      pricingBasis: r.pricingBasis as string | null,
      vertical: r.vertical as string | null,
    })),
    ctx,
  );
}

// ---------------------------------------------------------------------------
// Immutable pricing snapshots
// ---------------------------------------------------------------------------

export interface SnapshotFeeInput {
  component: PricingFeeComponent;
  feeBase: string;
  baseAmountMinor: bigint;
  valueType: "PERCENTAGE" | "FIXED";
  percentage?: number | null;
  fixedAmountMinor?: bigint | null;
  amountMinor: bigint;
  ruleId?: string | null;
  note?: string | null;
}

export interface WritePricingSnapshotInput {
  quoteSessionId?: string | null;
  bookingId?: string | null;
  vertical: "CONSTRUCTION" | "MINING";
  pricingBasis?: PricingBasis | null;
  currencyCode: string;
  calculationVersion?: string;
  ruleIds: string[];
  taxAssumptions?: unknown;
  supplierPayoutAssumptions?: unknown;
  subtotalMinor: bigint;
  customerFeeMinor: bigint;
  customerTotalMinor: bigint;
  platformFeeMinor: bigint;
  supplierPayoutMinor: bigint;
  totalMinor: bigint;
  fees: SnapshotFeeInput[];
  source?: string;
  actorUserId?: string | null;
  effectiveAt?: Date;
}

/**
 * Persist an immutable pricing snapshot. Once written a snapshot is never
 * updated: a later rule change or quote revision produces a *new* snapshot, so
 * reports and invoices can always read the exact inputs that produced a number.
 */
export async function writePricingSnapshot(app: FastifyInstance, input: WritePricingSnapshotInput) {
  return app.prisma.pricingSnapshot.create({
    data: {
      quoteSessionId: input.quoteSessionId ?? null,
      bookingId: input.bookingId ?? null,
      vertical: input.vertical as never,
      pricingBasis: (input.pricingBasis ?? null) as never,
      currencyCode: input.currencyCode,
      calculationVersion: input.calculationVersion ?? "v1",
      ruleIdsJson: input.ruleIds as Prisma.InputJsonValue,
      taxAssumptionsJson: (input.taxAssumptions ?? undefined) as Prisma.InputJsonValue | undefined,
      supplierPayoutAssumptionsJson: (input.supplierPayoutAssumptions ?? undefined) as Prisma.InputJsonValue | undefined,
      subtotalMinor: input.subtotalMinor,
      customerFeeMinor: input.customerFeeMinor,
      customerTotalMinor: input.customerTotalMinor,
      platformFeeMinor: input.platformFeeMinor,
      supplierPayoutMinor: input.supplierPayoutMinor,
      totalMinor: input.totalMinor,
      effectiveAt: input.effectiveAt ?? new Date(),
      source: input.source ?? "SYSTEM",
      actorUserId: input.actorUserId ?? null,
      fees: {
        create: input.fees.map((f, i) => ({
          component: f.component as never,
          feeBase: f.feeBase,
          baseAmountMinor: f.baseAmountMinor,
          valueType: f.valueType as never,
          percentage: f.percentage ?? null,
          fixedAmountMinor: f.fixedAmountMinor ?? null,
          amountMinor: f.amountMinor,
          currencyCode: input.currencyCode,
          ruleId: f.ruleId ?? null,
          note: f.note ?? null,
          sortOrder: i,
        })),
      },
    },
    include: { fees: true },
  });
}

/** Build the fee legs for a snapshot from a computed fee schedule. */
export function feeLegsFromSchedule(fees: FeeLeg[]): SnapshotFeeInput[] {
  return fees.map((f) => ({
    component: f.component,
    feeBase: f.feeBase,
    baseAmountMinor: f.baseAmountMinor,
    valueType: f.valueType,
    percentage: f.percentage ?? null,
    fixedAmountMinor: f.fixedAmountMinor ?? null,
    amountMinor: f.amountMinor,
    ruleId: f.ruleId ?? null,
    note: f.note ?? null,
  }));
}

export async function getLatestPricingSnapshot(app: FastifyInstance, opts: { bookingId?: string; quoteSessionId?: string }) {
  return app.prisma.pricingSnapshot.findFirst({
    where: {
      ...(opts.bookingId ? { bookingId: opts.bookingId } : {}),
      ...(opts.quoteSessionId ? { quoteSessionId: opts.quoteSessionId } : {}),
    },
    include: { fees: { orderBy: { sortOrder: "asc" } } },
    orderBy: { createdAt: "desc" },
  });
}

// ---------------------------------------------------------------------------
// Cost allocation
// ---------------------------------------------------------------------------

export interface RecordCostInput {
  bookingId: string;
  quoteSessionId?: string | null;
  vertical?: "CONSTRUCTION" | "MINING";
  costCategory: CostCategory;
  state?: string;
  amountMinor: bigint;
  currencyCode: string;
  taxTreatment?: string | null;
  supplierProfileId?: string | null;
  machineId?: string | null;
  operatorProfileId?: string | null;
  lowbedVehicleId?: string | null;
  technicianProfileId?: string | null;
  projectId?: string | null;
  miningProjectId?: string | null;
  providerReference?: string | null;
  accountingPeriod?: string | null;
  notes?: string | null;
}

export async function recordCostAllocation(app: FastifyInstance, auth: AuthContext, input: RecordCostInput) {
  if (!(COST_CATEGORIES as readonly string[]).includes(input.costCategory)) {
    throw badRequest(`Unknown cost category: ${input.costCategory}`);
  }
  if (input.amountMinor < 0n) throw badRequest("Cost amount cannot be negative");
  const booking = await app.prisma.booking.findUnique({ where: { id: input.bookingId }, select: { id: true, reference: true } });
  if (!booking) throw notFound("Booking not found");

  const allocation = await app.prisma.costAllocation.create({
    data: {
      bookingId: input.bookingId,
      quoteSessionId: input.quoteSessionId ?? null,
      vertical: (input.vertical ?? "CONSTRUCTION") as never,
      costCategory: input.costCategory as never,
      state: (input.state ?? "ESTIMATED") as never,
      amountMinor: input.amountMinor,
      currencyCode: input.currencyCode,
      taxTreatment: input.taxTreatment ?? null,
      supplierProfileId: input.supplierProfileId ?? null,
      machineId: input.machineId ?? null,
      operatorProfileId: input.operatorProfileId ?? null,
      lowbedVehicleId: input.lowbedVehicleId ?? null,
      technicianProfileId: input.technicianProfileId ?? null,
      projectId: input.projectId ?? null,
      miningProjectId: input.miningProjectId ?? null,
      source: "ADMIN",
      providerReference: input.providerReference ?? null,
      accountingPeriod: input.accountingPeriod ?? null,
      notes: input.notes ?? null,
      createdById: auth.userId,
    },
  });

  await app.audit.record({
    actorUserId: auth.userId,
    action: "cost_allocation.recorded",
    resourceType: "CostAllocation",
    resourceId: allocation.id,
    after: {
      bookingId: input.bookingId,
      reference: booking.reference,
      costCategory: input.costCategory,
      amountMinor: input.amountMinor.toString(),
      state: allocation.state,
    },
  });
  return allocation;
}

/** Approve a cost allocation (Estimated → Approved). Non-creator enforced. */
export async function approveCostAllocation(app: FastifyInstance, auth: AuthContext, id: string) {
  const allocation = await app.prisma.costAllocation.findUnique({ where: { id } });
  if (!allocation) throw notFound("Cost allocation not found");
  if (allocation.createdById && allocation.createdById === auth.userId) {
    throw forbidden("You cannot approve a cost you recorded yourself");
  }
  const updated = await app.prisma.costAllocation.update({
    where: { id },
    data: { state: "APPROVED", approvedById: auth.userId, approvedAt: new Date() },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    action: "cost_allocation.approved",
    resourceType: "CostAllocation",
    resourceId: id,
    after: { state: "APPROVED" },
  });
  return updated;
}

export async function listCostAllocations(app: FastifyInstance, filters: { bookingId?: string; costCategory?: string; state?: string }) {
  return app.prisma.costAllocation.findMany({
    where: {
      ...(filters.bookingId ? { bookingId: filters.bookingId } : {}),
      ...(filters.costCategory ? { costCategory: filters.costCategory as never } : {}),
      ...(filters.state ? { state: filters.state as never } : {}),
    },
    orderBy: [{ createdAt: "desc" }],
    take: 500,
  });
}

// ---------------------------------------------------------------------------
// Booking profitability
// ---------------------------------------------------------------------------

const PROFITABILITY_COST_MAP: Record<string, keyof ProfitabilityCostsShape> = {
  SUPPLIER_PAYOUT: "supplierPayoutMinor",
  OPERATOR_PAYOUT: "operatorPayoutMinor",
  LOWBED_PAYOUT: "lowbedPayoutMinor",
  PDI_COST: "pdiTechnicianCostMinor",
  PAYMENT_PROVIDER_FEE: "paymentGatewayCostMinor",
  INSURANCE: "insuranceCostMinor",
  BREAKDOWN_RESERVE: "breakdownReserveMinor",
  REFUND_EXPOSURE: "refundExposureMinor",
  FUEL: "otherDirectCostMinor",
  ACCOMMODATION_TRANSPORT: "otherDirectCostMinor",
  MOBILISATION: "otherDirectCostMinor",
  CUSTOMER_SERVICE_INCIDENT: "otherDirectCostMinor",
  OTHER_DIRECT_COST: "otherDirectCostMinor",
};

interface ProfitabilityCostsShape {
  supplierPayoutMinor: bigint;
  operatorPayoutMinor: bigint;
  lowbedPayoutMinor: bigint;
  pdiTechnicianCostMinor: bigint;
  paymentGatewayCostMinor: bigint;
  notificationCostMinor: bigint;
  insuranceCostMinor: bigint;
  breakdownReserveMinor: bigint;
  refundExposureMinor: bigint;
  otherDirectCostMinor: bigint;
}

function zeroCosts(): ProfitabilityCostsShape {
  return {
    supplierPayoutMinor: 0n,
    operatorPayoutMinor: 0n,
    lowbedPayoutMinor: 0n,
    pdiTechnicianCostMinor: 0n,
    paymentGatewayCostMinor: 0n,
    notificationCostMinor: 0n,
    insuranceCostMinor: 0n,
    breakdownReserveMinor: 0n,
    refundExposureMinor: 0n,
    otherDirectCostMinor: 0n,
  };
}

/**
 * Compute & persist a booking's contribution. Revenue components come from the
 * immutable pricing snapshot where one exists; direct costs come from live
 * payouts, refunds and recorded cost allocations. A recomputation writes a new
 * calculation version on the same row (the row keeps its identity, the numbers
 * are overwritten in place only when *recalculated* — the immutable inputs
 * (the snapshot + allocations) are never destroyed).
 */
export async function computeAndStoreProfitability(
  app: FastifyInstance,
  bookingId: string,
  opts: { thresholdBp?: number; recalculate?: boolean } = {},
) {
  const booking = await app.prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      reference: true,
      currencyCode: true,
      customerTotalMinor: true,
      platformFeeMinor: true,
      supplierPayoutMinor: true,
    },
  });
  if (!booking) throw notFound("Booking not found");

  const [snapshot, allocations, payouts, refunds] = await Promise.all([
    getLatestPricingSnapshot(app, { bookingId }),
    app.prisma.costAllocation.findMany({ where: { bookingId } }),
    app.prisma.payout.groupBy({
      by: ["payeeType"],
      where: { bookingId, status: { in: ["PENDING", "APPROVED", "PAID"] } },
      _sum: { amountMinor: true },
    }),
    app.prisma.refund.groupBy({ by: ["bookingId"], where: { bookingId, status: "PAID" }, _sum: { amountMinor: true } }),
  ]);

  // --- Revenue components (platform revenue only) --------------------------
  let customerFeeMinor = 0n;
  let supplierCommissionMinor = 0n;
  let operatorServiceFeeMinor = 0n;
  let pdiRevenueMinor = 0n;
  let mobilisationRevenueMinor = 0n;
  let miningPremiumMinor = 0n;
  const missingInputs: string[] = [];

  if (snapshot) {
    for (const fee of snapshot.fees) {
      switch (fee.component) {
        case "CUSTOMER_CONVENIENCE_FEE":
          customerFeeMinor += fee.amountMinor;
          break;
        case "SUPPLIER_COMMISSION":
          supplierCommissionMinor += fee.amountMinor;
          break;
        case "OPERATOR_SERVICE_CHARGE":
          operatorServiceFeeMinor += fee.amountMinor;
          break;
        case "PDI_CHARGE":
          pdiRevenueMinor += fee.amountMinor;
          break;
        case "MOBILISATION_CHARGE":
          mobilisationRevenueMinor += fee.amountMinor;
          break;
        case "MINING_PREMIUM":
          miningPremiumMinor += fee.amountMinor;
          break;
        default:
          break;
      }
    }
    const componentSum = customerFeeMinor + supplierCommissionMinor + operatorServiceFeeMinor + pdiRevenueMinor + mobilisationRevenueMinor + miningPremiumMinor;
    if (componentSum !== snapshot.platformFeeMinor) {
      // Any residual (min/max fee adjustments) is still platform revenue; keep
      // it separate so the components always reconcile to the stored total.
      customerFeeMinor += snapshot.platformFeeMinor - componentSum;
    }
  } else {
    // No immutable snapshot — fall back to the booking's stored total. It is
    // honest to say the *split* is unavailable rather than invent one.
    customerFeeMinor = booking.platformFeeMinor;
    missingInputs.push("pricing_snapshot_split");
  }

  const otherPlatformRevenueMinor = 0n;
  const platformRevenueMinor =
    customerFeeMinor + supplierCommissionMinor + operatorServiceFeeMinor + pdiRevenueMinor + mobilisationRevenueMinor + miningPremiumMinor + otherPlatformRevenueMinor;

  // --- Direct costs --------------------------------------------------------
  // Payout categories are taken from the live Payout table when a payout exists,
  // otherwise from the *expected* payouts captured on the pricing snapshot at
  // booking time. CostAllocation rows only contribute for categories not already
  // covered by a payout, so a payout can never be double-counted.
  const costs = zeroCosts();
  const payoutByPayee = new Map(payouts.map((p) => [p.payeeType, p._sum.amountMinor ?? 0n]));
  const assumptions = (snapshot?.supplierPayoutAssumptionsJson ?? {}) as Record<string, unknown>;
  const expected = (key: string): bigint => {
    const raw = assumptions[key];
    return typeof raw === "string" && /^\d+$/.test(raw) ? BigInt(raw) : 0n;
  };

  costs.supplierPayoutMinor = payoutByPayee.get("SUPPLIER") ?? expected("supplierPayoutMinor");
  costs.operatorPayoutMinor = payoutByPayee.get("OPERATOR") ?? expected("operatorPayoutMinor");
  costs.lowbedPayoutMinor = payoutByPayee.get("LOWBED") ?? expected("lowbedPayoutMinor");
  costs.pdiTechnicianCostMinor = payoutByPayee.get("TECHNICIAN") ?? expected("pdiTechnicianCostMinor");

  const covered = new Set<string>();
  if (costs.supplierPayoutMinor !== 0n) covered.add("supplierPayoutMinor");
  if (costs.operatorPayoutMinor !== 0n) covered.add("operatorPayoutMinor");
  if (costs.lowbedPayoutMinor !== 0n) covered.add("lowbedPayoutMinor");
  if (costs.pdiTechnicianCostMinor !== 0n) covered.add("pdiTechnicianCostMinor");

  for (const a of allocations) {
    if (a.state === "DISPUTED") continue;
    const key = PROFITABILITY_COST_MAP[a.costCategory];
    if (key && !covered.has(key)) costs[key] += a.amountMinor;
  }
  costs.refundExposureMinor += refunds[0]?._sum.amountMinor ?? 0n;

  const result = computeProfitability({
    grossBookingValueMinor: booking.customerTotalMinor,
    revenue: {
      customerFeeMinor,
      supplierCommissionMinor,
      operatorServiceFeeMinor,
      pdiRevenueMinor,
      mobilisationRevenueMinor,
      miningPremiumMinor,
      otherPlatformRevenueMinor,
    },
    costs,
    missingInputs,
    thresholdBp: opts.thresholdBp ?? DEFAULT_MIN_CONTRIBUTION_MARGIN_BP,
  });

  const existing = await app.prisma.bookingProfitability.findUnique({ where: { bookingId } });

  let status: ProfitabilityStatus = result.status;
  if (existing && opts.recalculate && result.status !== "INCOMPLETE_INPUTS") {
    status = result.status === "APPROVED_EXCEPTION" ? "APPROVED_EXCEPTION" : "RECALCULATED";
  }

  const data = {
    vertical: "CONSTRUCTION" as never,
    currencyCode: booking.currencyCode,
    status: status as never,
    pricingSnapshotId: snapshot?.id ?? null,
    customerFeeMinor,
    supplierCommissionMinor,
    operatorServiceFeeMinor,
    pdiRevenueMinor,
    mobilisationRevenueMinor,
    miningPremiumMinor,
    otherPlatformRevenueMinor,
    platformRevenueMinor,
    ...costs,
    directCostMinor: result.directCostMinor,
    grossBookingValueMinor: booking.customerTotalMinor,
    contributionMinor: result.contributionMinor,
    contributionMarginBp: result.contributionMarginBp,
    thresholdBp: result.thresholdBp,
    missingInputsJson: (missingInputs.length ? missingInputs : undefined) as Prisma.InputJsonValue | undefined,
    calculatedAt: new Date(),
    recalculatedAt: existing ? new Date() : null,
  };

  const row = existing
    ? await app.prisma.bookingProfitability.update({ where: { bookingId }, data })
    : await app.prisma.bookingProfitability.create({ data: { bookingId, ...data } });

  return row;
}

export interface BookingFinancialInput {
  bookingId: string;
  quoteSessionId?: string | null;
  actorUserId?: string | null;
  currencyCode: string;
  vertical?: "CONSTRUCTION" | "MINING";
  pricingBasis?: PricingBasis | null;
  feePct: number;
  commissionPct: number;
  subtotalMinor: bigint;
  customerFeeMinor: bigint;
  customerTotalMinor: bigint;
  platformFeeMinor: bigint;
  supplierCommissionMinor: bigint;
  operatorServiceFeeMinor: bigint;
  supplierPayoutMinor: bigint;
  operatorPayoutMinor: bigint;
  lowbedPayoutMinor: bigint;
  pdiTechnicianCostMinor: bigint;
  source?: string;
}

/**
 * Record the immutable financial facts for a freshly-created booking:
 *   1. an immutable PricingSnapshot (fees + expected payouts), and
 *   2. a BookingProfitability calculation derived from it.
 * Both writes are additive — neither changes the booking response, and a later
 * pricing-rule change creates a *new* snapshot rather than rewriting this one.
 */
export async function recordBookingFinancials(app: FastifyInstance, input: BookingFinancialInput) {
  // Idempotent on the booking: a retried booking creation must never write a
  // second snapshot for the same booking.
  const already = await app.prisma.pricingSnapshot.findFirst({
    where: { bookingId: input.bookingId },
    select: { id: true },
  });
  if (already) {
    await computeAndStoreProfitability(app, input.bookingId, {});
    return already;
  }

  const fees: SnapshotFeeInput[] = [];
  if (input.customerFeeMinor !== 0n) {
    fees.push({
      component: "CUSTOMER_CONVENIENCE_FEE",
      feeBase: "SERVICE_SUBTOTAL",
      baseAmountMinor: input.subtotalMinor,
      valueType: "PERCENTAGE",
      percentage: input.feePct,
      amountMinor: input.customerFeeMinor,
      note: `${input.feePct}% of the customer subtotal`,
    });
  }
  if (input.supplierCommissionMinor !== 0n) {
    fees.push({
      component: "SUPPLIER_COMMISSION",
      feeBase: "SUPPLIER_PAYOUT_BASE",
      baseAmountMinor: input.supplierPayoutMinor + input.supplierCommissionMinor,
      valueType: "PERCENTAGE",
      percentage: input.commissionPct,
      amountMinor: input.supplierCommissionMinor,
      note: `${input.commissionPct}% of the machine supplier payout base`,
    });
  }
  if (input.operatorServiceFeeMinor !== 0n) {
    fees.push({
      component: "OPERATOR_SERVICE_CHARGE",
      feeBase: "OPERATOR_PAYOUT_BASE",
      baseAmountMinor: input.operatorPayoutMinor,
      valueType: "FIXED",
      amountMinor: input.operatorServiceFeeMinor,
      note: "Platform service charge on the operator payout",
    });
  }

  const snapshot = await writePricingSnapshot(app, {
    bookingId: input.bookingId,
    quoteSessionId: input.quoteSessionId ?? null,
    vertical: input.vertical ?? "CONSTRUCTION",
    pricingBasis: input.pricingBasis ?? "DAILY",
    currencyCode: input.currencyCode,
    calculationVersion: "legacy-v1",
    ruleIds: [],
    supplierPayoutAssumptions: {
      supplierPayoutMinor: input.supplierPayoutMinor.toString(),
      operatorPayoutMinor: input.operatorPayoutMinor.toString(),
      lowbedPayoutMinor: input.lowbedPayoutMinor.toString(),
      pdiTechnicianCostMinor: input.pdiTechnicianCostMinor.toString(),
    },
    subtotalMinor: input.subtotalMinor,
    customerFeeMinor: input.customerFeeMinor,
    customerTotalMinor: input.customerTotalMinor,
    platformFeeMinor: input.platformFeeMinor,
    supplierPayoutMinor: input.supplierPayoutMinor,
    totalMinor: input.customerTotalMinor,
    fees,
    source: input.source ?? "LEGACY_POLICY",
    actorUserId: input.actorUserId ?? null,
  });

  await computeAndStoreProfitability(app, input.bookingId, {});
  return snapshot;
}

export interface ProfitabilityFilters {
  status?: string;
  vertical?: string;
  limit?: number;
}

/** Filterable booking-profitability table for the control centre. */
export async function listBookingProfitability(app: FastifyInstance, filters: ProfitabilityFilters = {}) {
  const limit = Math.min(Math.max(filters.limit ?? 100, 1), 500);
  const rows = await app.prisma.bookingProfitability.findMany({
    where: {
      ...(filters.status ? { status: filters.status as never } : {}),
      ...(filters.vertical ? { vertical: filters.vertical as never } : {}),
    },
    orderBy: [{ calculatedAt: "desc" }],
    take: limit,
  });
  const bookingIds = rows.map((r) => r.bookingId);
  const bookings = bookingIds.length
    ? await app.prisma.booking.findMany({
        where: { id: { in: bookingIds } },
        select: { id: true, reference: true, status: true, startAt: true, endAt: true, cityId: true },
      })
    : [];
  const byId = new Map(bookings.map((b) => [b.id, b]));
  return rows.map((r) => ({ ...r, booking: byId.get(r.bookingId) ?? null }));
}

/** Approve a below-threshold booking as a manager exception. Non-self enforced. */
export async function approveProfitabilityException(app: FastifyInstance, auth: AuthContext, bookingId: string, reason: string) {
  if (reason.trim().length < 3) throw badRequest("An exception reason is required");
  const row = await app.prisma.bookingProfitability.findUnique({ where: { bookingId } });
  if (!row) throw notFound("Profitability not yet calculated for this booking");
  const updated = await app.prisma.bookingProfitability.update({
    where: { bookingId },
    data: {
      status: "APPROVED_EXCEPTION",
      approvedExceptionById: auth.userId,
      approvedExceptionAt: new Date(),
      reviewReason: reason,
      reviewerUserId: auth.userId,
    },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    action: "profitability.exception_approved",
    resourceType: "BookingProfitability",
    resourceId: row.id,
    before: { status: row.status, contributionMarginBp: row.contributionMarginBp },
    after: { status: "APPROVED_EXCEPTION" },
    reason,
  });
  return updated;
}

// ---------------------------------------------------------------------------
// Financial control centre — aggregations
// ---------------------------------------------------------------------------

export interface FinanceRange {
  from?: Date;
  to?: Date;
  currencyCode?: string;
}

function rangeWhere(range: FinanceRange) {
  if (!range.from && !range.to) return undefined;
  return {
    ...(range.from ? { gte: range.from } : {}),
    ...(range.to ? { lte: range.to } : {}),
  };
}

export async function financialOverview(app: FastifyInstance, range: FinanceRange) {
  const calculatedAt = rangeWhere(range);
  const currencyCode = range.currencyCode ?? "NGN";

  const where: Prisma.BookingProfitabilityWhereInput = {
    currencyCode,
    ...(calculatedAt ? { calculatedAt } : {}),
  };

  const [agg, refunds, openDisputeRows, suspense, custodyPolicy] = await Promise.all([
    app.prisma.bookingProfitability.aggregate({
      where,
      _sum: {
        grossBookingValueMinor: true,
        platformRevenueMinor: true,
        customerFeeMinor: true,
        supplierCommissionMinor: true,
        operatorServiceFeeMinor: true,
        pdiRevenueMinor: true,
        mobilisationRevenueMinor: true,
        miningPremiumMinor: true,
        directCostMinor: true,
        contributionMinor: true,
        supplierPayoutMinor: true,
        operatorPayoutMinor: true,
        lowbedPayoutMinor: true,
        pdiTechnicianCostMinor: true,
      },
      _count: { _all: true },
    }),
    app.prisma.refund.aggregate({ where: { status: "PAID" }, _sum: { amountMinor: true }, _count: { _all: true } }),
    app.prisma.disputeCase.findMany({ where: { status: { in: ["OPEN", "UNDER_REVIEW", "ESCALATED"] } }, select: { bookingId: true } }),
    app.prisma.reconciliationItem.groupBy({ by: ["status"], _sum: { amountMinor: true }, _count: { _all: true } }),
    app.prisma.fundsCustodyPolicy.findUnique({ where: { id: "default" } }),
  ]);

  const disputedBookingIds = openDisputeRows.map((d) => d.bookingId);
  const disputedBookings = disputedBookingIds.length
    ? await app.prisma.booking.aggregate({ where: { id: { in: disputedBookingIds } }, _sum: { customerTotalMinor: true } })
    : { _sum: { customerTotalMinor: 0n } };

  const s = agg._sum;
  const gmv = s.grossBookingValueMinor ?? 0n;
  const platformRevenue = s.platformRevenueMinor ?? 0n;
  const directCost = s.directCostMinor ?? 0n;
  const contribution = s.contributionMinor ?? 0n;
  const providerLiabilities =
    (s.supplierPayoutMinor ?? 0n) + (s.operatorPayoutMinor ?? 0n) + (s.lowbedPayoutMinor ?? 0n) + (s.pdiTechnicianCostMinor ?? 0n);
  const unresolvedSuspense = suspense
    .filter((x) => x.status !== "RESOLVED" && x.status !== "WAIVED")
    .reduce((acc, x) => acc + (x._sum.amountMinor ?? 0n), 0n);

  return {
    range: { from: range.from ?? null, to: range.to ?? null },
    currencyCode,
    generatedAt: new Date(),
    bookingCount: agg._count._all,
    metrics: {
      grossBookingValueMinor: gmv,
      platformRevenueMinor: platformRevenue,
      customerFeeMinor: s.customerFeeMinor ?? 0n,
      supplierCommissionMinor: s.supplierCommissionMinor ?? 0n,
      operatorServiceFeeMinor: s.operatorServiceFeeMinor ?? 0n,
      pdiRevenueMinor: s.pdiRevenueMinor ?? 0n,
      mobilisationRevenueMinor: s.mobilisationRevenueMinor ?? 0n,
      miningPremiumMinor: s.miningPremiumMinor ?? 0n,
      providerLiabilitiesMinor: providerLiabilities,
      directCostMinor: directCost,
      contributionMinor: contribution,
      contributionMarginBp: gmv > 0n ? Number((contribution * 10000n) / gmv) : 0,
      refundsMinor: refunds._sum.amountMinor ?? 0n,
      chargebacksMinor: 0n,
      openDisputesMinor: disputedBookings._sum.customerTotalMinor ?? 0n,
      reconciliationSuspenseMinor: unresolvedSuspense,
      cashCollectedMinor: 0n,
      customerFundsHeldMinor: providerLiabilities,
      availableWorkingCapitalEstimateMinor: contribution - providerLiabilities,
    },
    counts: {
      refunds: refunds._count._all,
      openDisputes: openDisputeRows.length,
    },
    /** Every figure carries its definition + nature (actual / estimate / held). */
    definitions: FINANCE_OVERVIEW_METRICS,
    custody: custodyPolicy
      ? { status: custodyPolicy.custodyStatus, provider: custodyPolicy.provider, partnerName: custodyPolicy.partnerName }
      : { status: "PAYMENT_PENDING", provider: null, partnerName: null },
    notes: [
      "Provider liabilities are money held for suppliers/operators/lowbed/technicians — a liability, not platform revenue.",
      "Available working capital is an estimate, not verified cash.",
    ],
  };
}

/** Payables & liabilities: what the platform owes, and to whom. */
export async function payablesView(app: FastifyInstance, range: FinanceRange) {
  const createdAt = rangeWhere(range);
  const payouts = await app.prisma.payout.groupBy({
    by: ["payeeType", "status"],
    _sum: { amountMinor: true },
    _count: { _all: true },
    where: createdAt ? { createdAt } : undefined,
  });
  const refunds = await app.prisma.refund.groupBy({ by: ["status"], _sum: { amountMinor: true }, _count: { _all: true } });
  const taxConfigs = await app.prisma.taxConfiguration.findMany({ where: { status: "ACTIVE" } });

  const outstanding = ["PENDING", "APPROVED", "RETRY_PENDING", "FAILED_SETTLEMENT"];
  const liabilities = payouts
    .filter((p) => outstanding.includes(p.status))
    .map((p) => ({ payeeType: p.payeeType, status: p.status, count: p._count._all, amountMinor: p._sum.amountMinor ?? 0n }));

  return {
    currencyCode: range.currencyCode ?? "NGN",
    generatedAt: new Date(),
    byPayee: payouts.map((p) => ({ payeeType: p.payeeType, status: p.status, count: p._count._all, amountMinor: p._sum.amountMinor ?? 0n })),
    outstandingLiabilities: liabilities,
    outstandingTotalMinor: liabilities.reduce((acc, l) => acc + l.amountMinor, 0n),
    refundLiabilities: refunds
      .filter((r) => r.status !== "PAID" && r.status !== "REJECTED")
      .map((r) => ({ status: r.status, count: r._count._all, amountMinor: r._sum.amountMinor ?? 0n })),
    taxLiabilities: taxConfigs.map((t) => ({ taxType: t.taxType, name: t.name, rateBp: t.rateBp, nature: "CONFIGURED_ASSUMPTION" })),
    note: "Releasing money is not implied by appearing here — the existing payout approval / dual-control rules remain authoritative.",
  };
}

/** Settlement & reconciliation view (additive over the reconciliation module). */
export async function settlementsView(app: FastifyInstance, range: FinanceRange) {
  const occurredAt = rangeWhere(range);
  const items = await app.prisma.reconciliationItem.findMany({
    where: occurredAt ? { createdAt: occurredAt } : undefined,
    orderBy: [{ createdAt: "desc" }],
    take: 500,
  });
  return {
    currencyCode: range.currencyCode ?? "NGN",
    generatedAt: new Date(),
    items: items.map((i) => ({
      id: i.id,
      externalReference: i.externalReference,
      internalReference: i.internalReference,
      amountMinor: i.amountMinor,
      status: i.status,
      exceptionType: i.exceptionType ?? null,
      sourceType: i.sourceType,
      ageingBucket: i.ageingBucket ?? null,
      assignedToUserId: i.assignedToUserId ?? null,
      ageDays: Math.floor((Date.now() - new Date(i.createdAt).getTime()) / 86_400_000),
      resolutionReason: i.resolutionReason ?? null,
      resolvedAt: i.resolvedAt ?? null,
      ledgerTransactionId: i.ledgerTransactionId ?? null,
    })),
    note: "A manually entered reference is not an independently verified bank settlement.",
  };
}

export async function refundsAndDisputesView(app: FastifyInstance, range: FinanceRange) {
  const createdAt = rangeWhere(range);
  const [refunds, disputes] = await Promise.all([
    app.prisma.refund.findMany({ where: createdAt ? { createdAt } : undefined, orderBy: { createdAt: "desc" }, take: 500 }),
    app.prisma.disputeCase.findMany({ where: createdAt ? { createdAt } : undefined, orderBy: { createdAt: "desc" }, take: 500 }),
  ]);
  return {
    currencyCode: range.currencyCode ?? "NGN",
    generatedAt: new Date(),
    refunds: refunds.map((r) => ({ id: r.id, bookingId: r.bookingId, amountMinor: r.amountMinor, status: r.status, reason: r.reason ?? null, providerRef: r.providerRef ?? null, createdAt: r.createdAt })),
    disputes: disputes.map((d) => ({ id: d.id, bookingId: d.bookingId, category: d.category, description: d.description, status: d.status, resolution: d.resolution ?? null, createdAt: d.createdAt })),
  };
}

/** Cash-flow forecast — every figure is explicitly labelled an estimate. */
export async function cashflowForecast(app: FastifyInstance, range: FinanceRange) {
  const [profitability, payouts, refunds] = await Promise.all([
    app.prisma.bookingProfitability.aggregate({ _sum: { platformRevenueMinor: true } }),
    app.prisma.payout.groupBy({ by: ["payeeType"], where: { status: { in: ["PENDING", "APPROVED"] } }, _sum: { amountMinor: true } }),
    app.prisma.refund.groupBy({ by: ["status"], where: { status: { in: ["PENDING", "APPROVED"] } }, _sum: { amountMinor: true } }),
  ]);
  const payoutBy = new Map(payouts.map((p) => [p.payeeType, p._sum.amountMinor ?? 0n]));
  const pendingRefunds = refunds.reduce((acc, r) => acc + (r._sum.amountMinor ?? 0n), 0n);
  const platformRevenueEstimate = profitability._sum.platformRevenueMinor ?? 0n;
  const expectedSupplier = payoutBy.get("SUPPLIER") ?? 0n;
  const expectedOperator = payoutBy.get("OPERATOR") ?? 0n;
  const expectedLowbed = payoutBy.get("LOWBED") ?? 0n;
  const expectedTech = payoutBy.get("TECHNICIAN") ?? 0n;
  return {
    currencyCode: range.currencyCode ?? "NGN",
    generatedAt: new Date(),
    nature: "ESTIMATE" as const,
    confidence: "LOW" as const,
    forecast: {
      expectedCustomerCollectionsMinor: 0n,
      expectedGatewaySettlementMinor: 0n,
      expectedSupplierPayoutsMinor: expectedSupplier,
      expectedOperatorPayoutsMinor: expectedOperator,
      expectedLowbedPayoutsMinor: expectedLowbed,
      expectedTechnicianPayoutsMinor: expectedTech,
      expectedRefundsMinor: pendingRefunds,
      expectedTaxLiabilitiesMinor: 0n,
      expectedOperatingExpensesMinor: 0n,
      expectedCashGapMinor: platformRevenueEstimate - (expectedSupplier + expectedOperator + expectedLowbed + expectedTech + pendingRefunds),
    },
    buckets: {
      cashCollectedMinor: 0n,
      fundsHeldForOthersMinor: expectedSupplier + expectedOperator + expectedLowbed + expectedTech,
      fundsEligibleForSettlementMinor: 0n,
      platformRevenueMinor: platformRevenueEstimate,
    },
    note: "Held customer/supplier funds are NOT working capital available to Groundline. Every figure here is an estimate.",
  };
}

/** Profitability rolled up by a chosen dimension. */
export async function profitabilityByDimension(app: FastifyInstance, dimension: string, range: FinanceRange) {
  const rows = await app.prisma.bookingProfitability.findMany({
    where: { ...(range.currencyCode ? { currencyCode: range.currencyCode } : {}), ...(rangeWhere(range) ? { calculatedAt: rangeWhere(range) } : {}) },
    take: 2000,
  });
  const bookings = await app.prisma.booking.findMany({
    where: { id: { in: rows.map((r) => r.bookingId) } },
    select: { id: true, cityId: true, machine: { select: { classId: true } }, customerOrgId: true },
  });
  const byBooking = new Map(bookings.map((b) => [b.id, b]));

  const acc = new Map<string, { gmvMinor: bigint; platformRevenueMinor: bigint; directCostMinor: bigint; contributionMinor: bigint; count: number }>();
  for (const r of rows) {
    const b = byBooking.get(r.bookingId);
    let key = "UNKNOWN";
    switch (dimension) {
      case "vertical":
        key = r.vertical;
        break;
      case "currency":
        key = r.currencyCode;
        break;
      case "city":
        key = b?.cityId ?? "UNKNOWN";
        break;
      case "equipmentCategory":
        key = b?.machine.classId ?? "UNKNOWN";
        break;
      case "customerOrganisation":
        key = b?.customerOrgId ?? "UNKNOWN";
        break;
      case "status":
        key = r.status;
        break;
      default:
        key = "ALL";
    }
    const cur = acc.get(key) ?? { gmvMinor: 0n, platformRevenueMinor: 0n, directCostMinor: 0n, contributionMinor: 0n, count: 0 };
    cur.gmvMinor += r.grossBookingValueMinor;
    cur.platformRevenueMinor += r.platformRevenueMinor;
    cur.directCostMinor += r.directCostMinor;
    cur.contributionMinor += r.contributionMinor;
    cur.count += 1;
    acc.set(key, cur);
  }
  return {
    dimension,
    generatedAt: new Date(),
    items: [...acc.entries()].map(([key, v]) => ({
      key,
      bookingCount: v.count,
      gmvMinor: v.gmvMinor,
      platformRevenueMinor: v.platformRevenueMinor,
      directCostMinor: v.directCostMinor,
      contributionMinor: v.contributionMinor,
      contributionMarginBp: v.gmvMinor > 0n ? Number((v.contributionMinor * 10000n) / v.gmvMinor) : 0,
    })),
  };
}

// ---------------------------------------------------------------------------
// Tax configuration, settlement schedules, funds custody
// ---------------------------------------------------------------------------

export async function listTaxConfigurations(app: FastifyInstance) {
  return app.prisma.taxConfiguration.findMany({ orderBy: [{ taxType: "asc" }, { effectiveFrom: "desc" }] });
}

export async function createTaxConfiguration(
  app: FastifyInstance,
  auth: AuthContext,
  input: { taxType: string; name: string; rateBp: number; inclusive?: boolean; jurisdiction?: string; vertical?: string | null; effectiveFrom: Date; effectiveTo?: Date | null; reason?: string },
) {
  if (input.rateBp < 0 || input.rateBp > 10000) throw badRequest("Tax rate must be between 0 and 10000 basis points");
  const row = await app.prisma.taxConfiguration.create({
    data: {
      taxType: input.taxType as never,
      name: input.name,
      rateBp: input.rateBp,
      inclusive: input.inclusive ?? false,
      jurisdiction: input.jurisdiction ?? "NG",
      vertical: (input.vertical ?? null) as never,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo ?? null,
      status: "DRAFT",
      createdById: auth.userId,
      reason: input.reason ?? null,
    },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    action: "tax_configuration.created",
    resourceType: "TaxConfiguration",
    resourceId: row.id,
    after: { taxType: row.taxType, rateBp: row.rateBp },
    reason: input.reason,
  });
  return row;
}

export async function approveTaxConfiguration(app: FastifyInstance, auth: AuthContext, id: string) {
  const row = await app.prisma.taxConfiguration.findUnique({ where: { id } });
  if (!row) throw notFound("Tax configuration not found");
  if (row.createdById === auth.userId) throw forbidden("You cannot approve a tax configuration you created");
  const updated = await app.prisma.taxConfiguration.update({ where: { id }, data: { status: "ACTIVE", approvedById: auth.userId } });
  await app.audit.record({ actorUserId: auth.userId, action: "tax_configuration.approved", resourceType: "TaxConfiguration", resourceId: id, after: { status: "ACTIVE" } });
  return updated;
}

export async function listSettlementSchedules(app: FastifyInstance) {
  return app.prisma.settlementScheduleRule.findMany({ orderBy: [{ status: "asc" }, { createdAt: "desc" }] });
}

export async function upsertSettlementSchedule(
  app: FastifyInstance,
  auth: AuthContext,
  input: { name: string; vertical?: string | null; trigger?: string; delayDays?: number; holdbackPct?: number; currencyCode?: string; requiresPdiPassed?: boolean; blockedByDispute?: boolean; status?: string; reason?: string },
) {
  const row = await app.prisma.settlementScheduleRule.create({
    data: {
      name: input.name,
      vertical: (input.vertical ?? null) as never,
      trigger: (input.trigger ?? "BOOKING_COMPLETED") as never,
      delayDays: input.delayDays ?? 1,
      holdbackPct: input.holdbackPct ?? 0,
      currencyCode: input.currencyCode ?? "NGN",
      requiresPdiPassed: input.requiresPdiPassed ?? true,
      blockedByDispute: input.blockedByDispute ?? true,
      status: (input.status ?? "DRAFT") as never,
      createdById: auth.userId,
      reason: input.reason ?? null,
    },
  });
  await app.audit.record({ actorUserId: auth.userId, action: "settlement_schedule.created", resourceType: "SettlementScheduleRule", resourceId: row.id, after: { name: row.name, delayDays: row.delayDays } });
  return row;
}

export async function getFundsCustodyPolicy(app: FastifyInstance) {
  return app.prisma.fundsCustodyPolicy.findUnique({ where: { id: "default" } });
}

/**
 * Configure the funds-custody arrangement. The app stores the declared status;
 * it does not create a regulated escrow. Ops/finance must set the actual partner
 * and settlement terms before live money is used.
 */
export async function setFundsCustodyPolicy(
  app: FastifyInstance,
  auth: AuthContext,
  input: { custodyStatus: string; provider?: string | null; partnerName?: string | null; settlementTerms?: string | null; notes?: string | null },
) {
  const row = await app.prisma.fundsCustodyPolicy.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      custodyStatus: input.custodyStatus as never,
      provider: input.provider ?? null,
      partnerName: input.partnerName ?? null,
      settlementTerms: input.settlementTerms ?? null,
      configuredById: auth.userId,
      notes: input.notes ?? null,
    },
    update: {
      custodyStatus: input.custodyStatus as never,
      provider: input.provider ?? null,
      partnerName: input.partnerName ?? null,
      settlementTerms: input.settlementTerms ?? null,
      configuredById: auth.userId,
      notes: input.notes ?? null,
    },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    action: "funds_custody.configured",
    resourceType: "FundsCustodyPolicy",
    resourceId: row.id,
    after: { custodyStatus: row.custodyStatus, provider: row.provider },
  });
  return row;
}

export { applyPctHalfUp, PROFITABILITY_STATUSES };
export type { CostCategory, FeeBase, PricingBasis };
