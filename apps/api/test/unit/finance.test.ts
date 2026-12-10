import test from "node:test";
import assert from "node:assert/strict";
import {
  applyPctHalfUp,
  computeFeeSchedule,
  computeProfitability,
  selectPricingRule,
  validatePricingRule,
  DEFAULT_MIN_CONTRIBUTION_MARGIN_BP,
  type FeeScheduleRule,
  type PricingRuleSelector,
} from "@abuja/shared";

/**
 * Financial control centre — pure-calculation unit tests (audit-remediation
 * §5–§10, §22). These lock the pricing arithmetic, the most-specific-wins rule
 * selection and the profitability formula before any financial service touches
 * them, so a future rule change can never silently rewrite history.
 */

// ---------------------------------------------------------------------------
// Money helpers
// ---------------------------------------------------------------------------

test("applyPctHalfUp rounds half-up on integer minor units", () => {
  assert.equal(applyPctHalfUp(15n, 30), 5n); // 4.5 -> 5
  assert.equal(applyPctHalfUp(100n, 7), 7n);
  assert.equal(applyPctHalfUp(1_000_000n, 4), 40_000n);
  assert.equal(applyPctHalfUp(0n, 50), 0n);
  assert.equal(applyPctHalfUp(5n, 0), 0n);
});

test("applyPctHalfUp handles negative bases symmetrically", () => {
  assert.equal(applyPctHalfUp(-15n, 30), -5n);
});

// ---------------------------------------------------------------------------
// Pricing-rule selection
// ---------------------------------------------------------------------------

function rule(overrides: Partial<PricingRuleSelector> = {}): PricingRuleSelector {
  return {
    id: "rule-1",
    status: "ACTIVE",
    vertical: null,
    equipmentCategoryId: null,
    customerType: null,
    supplierType: null,
    pricingBasis: null,
    currencyCode: "NGN",
    effectiveFrom: new Date("2026-01-01T00:00:00Z"),
    effectiveTo: null,
    priority: 0,
    ...overrides,
  };
}

const ctx = { vertical: "CONSTRUCTION", currencyCode: "NGN", at: new Date("2026-06-01T00:00:00Z") };

test("selectPricingRule returns null when nothing matches", () => {
  assert.equal(selectPricingRule([], ctx), null);
  assert.equal(selectPricingRule([rule({ status: "DRAFT" })], ctx), null);
  assert.equal(selectPricingRule([rule({ currencyCode: "USD" })], ctx), null);
});

test("selectPricingRule ignores rules outside their effective window", () => {
  const expired = rule({ id: "old", effectiveTo: new Date("2026-02-01T00:00:00Z") });
  const future = rule({ id: "new", effectiveFrom: new Date("2027-01-01T00:00:00Z") });
  assert.equal(selectPricingRule([expired, future], ctx), null);
});

test("selectPricingRule prefers the most specific matching rule", () => {
  const generic = rule({ id: "generic" });
  const vertical = rule({ id: "vertical", vertical: "CONSTRUCTION" });
  const specific = rule({ id: "specific", vertical: "CONSTRUCTION", equipmentCategoryId: "excavator" });
  const chosen = selectPricingRule([generic, vertical, specific], { ...ctx, equipmentCategoryId: "excavator" });
  assert.equal(chosen?.id, "specific");
});

test("selectPricingRule breaks ties on priority then effectiveFrom", () => {
  const low = rule({ id: "low", priority: 1 });
  const high = rule({ id: "high", priority: 5 });
  assert.equal(selectPricingRule([low, high], ctx)?.id, "high");
});

test("selectPricingRule does not match a mining-only rule for construction", () => {
  const mining = rule({ id: "mining", vertical: "MINING" });
  assert.equal(selectPricingRule([mining], ctx), null);
});

// ---------------------------------------------------------------------------
// Fee schedule
// ---------------------------------------------------------------------------

function feeRule(overrides: Partial<FeeScheduleRule> = {}): FeeScheduleRule {
  return {
    id: "fee-rule-1",
    currencyCode: "NGN",
    customerConvenienceFeePct: 4,
    supplierCommissionPct: 7,
    operatorServiceChargePct: null,
    pdiChargeMinor: null,
    mobilisationChargePct: null,
    miningPremiumPct: null,
    minPlatformFeeMinor: null,
    maxPlatformFeeMinor: null,
    ...overrides,
  };
}

const feeInput = {
  machineRentalTotalMinor: 2_000_000n,
  operatorFeeMinor: 0n,
  fuelMinor: 0n,
  mobilisationMinor: 0n,
  pdiTotalMinor: 0n,
  supplierPayoutBaseMinor: 2_000_000n,
  operatorPayoutBaseMinor: 0n,
};

test("computeFeeSchedule records every fee leg with its explicit base (no double charge)", () => {
  const r = computeFeeSchedule(feeRule(), feeInput);
  const convenience = r.fees.find((f) => f.component === "CUSTOMER_CONVENIENCE_FEE");
  const commission = r.fees.find((f) => f.component === "SUPPLIER_COMMISSION");

  assert.equal(convenience?.feeBase, "SERVICE_SUBTOTAL");
  assert.equal(convenience?.baseAmountMinor, 2_000_000n);
  assert.equal(convenience?.amountMinor, 80_000n); // 4% of 2,000,000
  assert.equal(commission?.feeBase, "SUPPLIER_PAYOUT_BASE");
  assert.equal(commission?.amountMinor, 140_000n); // 7% of 2,000,000

  // Every leg carries a distinct base so a reviewer can see what was charged.
  const bases = new Set(r.fees.map((f) => f.feeBase));
  assert.equal(bases.size, r.fees.length);
});

test("computeFeeSchedule clamps the platform fee to the configured minimum", () => {
  const r = computeFeeSchedule(feeRule({ minPlatformFeeMinor: 500_000n }), feeInput);
  assert.equal(r.platformFeeMinor, 500_000n);
  assert.ok(r.fees.some((f) => f.component === "PLATFORM_MIN_FEE"));
});

test("computeFeeSchedule clamps the platform fee to the configured maximum", () => {
  const r = computeFeeSchedule(feeRule({ maxPlatformFeeMinor: 100_000n }), feeInput);
  assert.equal(r.platformFeeMinor, 100_000n);
  const cap = r.fees.find((f) => f.component === "PLATFORM_MAX_FEE");
  assert.equal(cap?.amountMinor, -40_000n); // 140,000 -> 100,000, a negative adjustment
});

test("computeFeeSchedule keeps supplier payout net of platform commission", () => {
  const r = computeFeeSchedule(feeRule(), feeInput);
  assert.equal(r.customerTotalMinor, r.subtotalMinor + r.customerFeeMinor);
  assert.equal(r.supplierPayoutMinor, 2_000_000n - 140_000n);
});

test("computeFeeSchedule charges a mining premium only when a mining base is supplied", () => {
  const noPremium = computeFeeSchedule(feeRule({ miningPremiumPct: 10 }), feeInput);
  assert.equal(noPremium.fees.find((f) => f.component === "MINING_PREMIUM"), undefined);

  const miningRule = feeRule({ miningPremiumPct: 10, customerConvenienceFeePct: null, supplierCommissionPct: null });
  const withPremium = computeFeeSchedule(miningRule, { ...feeInput, miningPremiumBaseMinor: 1_000_000n });
  assert.equal(withPremium.platformFeeMinor, 100_000n); // 10% of 1,000,000
});

// ---------------------------------------------------------------------------
// Rule validation
// ---------------------------------------------------------------------------

test("validatePricingRule accepts a well-formed rule", () => {
  const issues = validatePricingRule({
    currencyCode: "NGN",
    effectiveFrom: new Date("2026-01-01"),
    effectiveTo: null,
    customerConvenienceFeePct: 4,
    supplierCommissionPct: 7,
  });
  assert.deepEqual(issues, []);
});

test("validatePricingRule rejects a bad currency and an inverted date window", () => {
  const issues = validatePricingRule({
    currencyCode: "ngn",
    effectiveFrom: new Date("2026-06-01"),
    effectiveTo: new Date("2026-01-01"),
  });
  assert.ok(issues.some((i) => i.includes("Currency")));
  assert.ok(issues.some((i) => i.includes("after the start date")));
});

test("validatePricingRule rejects out-of-range percentages and inverted fee limits", () => {
  const issues = validatePricingRule({
    currencyCode: "NGN",
    effectiveFrom: new Date("2026-01-01"),
    effectiveTo: null,
    customerConvenienceFeePct: 150,
    minPlatformFeeMinor: 900_000n,
    maxPlatformFeeMinor: 100_000n,
  });
  assert.ok(issues.some((i) => i.includes("between 0 and 100")));
  assert.ok(issues.some((i) => i.includes("cannot exceed the maximum")));
});

// ---------------------------------------------------------------------------
// Profitability
// ---------------------------------------------------------------------------

const zeroCosts = {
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

const zeroRevenue = {
  customerFeeMinor: 0n,
  supplierCommissionMinor: 0n,
  operatorServiceFeeMinor: 0n,
  pdiRevenueMinor: 0n,
  mobilisationRevenueMinor: 0n,
  miningPremiumMinor: 0n,
  otherPlatformRevenueMinor: 0n,
};

test("computeProfitability sums platform revenue and direct costs into contribution", () => {
  const r = computeProfitability({
    grossBookingValueMinor: 2_080_000n,
    revenue: { ...zeroRevenue, customerFeeMinor: 80_000n, supplierCommissionMinor: 140_000n },
    costs: { ...zeroCosts, paymentGatewayCostMinor: 20_000n },
    thresholdBp: 500,
  });
  assert.equal(r.platformRevenueMinor, 220_000n);
  assert.equal(r.directCostMinor, 20_000n);
  assert.equal(r.contributionMinor, 200_000n);
  assert.equal(r.status, "CALCULATED");
});

test("computeProfitability never treats supplier payouts as platform revenue", () => {
  const r = computeProfitability({
    grossBookingValueMinor: 2_080_000n,
    revenue: { ...zeroRevenue, customerFeeMinor: 80_000n },
    costs: { ...zeroCosts, supplierPayoutMinor: 1_860_000n },
  });
  // The payout is a *cost*, so contribution is negative — it is never revenue.
  assert.equal(r.platformRevenueMinor, 80_000n);
  assert.equal(r.contributionMinor, 80_000n - 1_860_000n);
});

test("computeProfitability flags missing inputs as INCOMPLETE_INPUTS (never silent zero)", () => {
  const r = computeProfitability({
    grossBookingValueMinor: 2_080_000n,
    revenue: { ...zeroRevenue, customerFeeMinor: 80_000n },
    costs: zeroCosts,
    missingInputs: ["payment_gateway_cost"],
  });
  assert.equal(r.status, "INCOMPLETE_INPUTS");
  assert.deepEqual(r.missingInputs, ["payment_gateway_cost"]);
});

test("computeProfitability marks a below-threshold booking and honours an approved exception", () => {
  const below = computeProfitability({
    grossBookingValueMinor: 1_000_000n,
    revenue: { ...zeroRevenue, customerFeeMinor: 10_000n },
    costs: zeroCosts,
    thresholdBp: DEFAULT_MIN_CONTRIBUTION_MARGIN_BP,
  });
  assert.equal(below.status, "BELOW_THRESHOLD");

  const approved = computeProfitability({
    grossBookingValueMinor: 1_000_000n,
    revenue: { ...zeroRevenue, customerFeeMinor: 10_000n },
    costs: zeroCosts,
    thresholdBp: DEFAULT_MIN_CONTRIBUTION_MARGIN_BP,
    approvedException: true,
  });
  assert.equal(approved.status, "APPROVED_EXCEPTION");
});
