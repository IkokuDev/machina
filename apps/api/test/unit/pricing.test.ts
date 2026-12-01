import test from "node:test";
import assert from "node:assert/strict";
import { computeQuote } from "../../src/modules/pricing/engine.js";
import type { PolicySnapshot } from "../../src/lib/policy.js";

const policy = (overrides: Record<string, unknown> = {}): PolicySnapshot => ({
  policySetId: "test-pol",
  version: "test@1",
  currencyCode: "NGN",
  values: {
    CUSTOMER_CONVENIENCE_FEE_PCT: 4,
    SUPPLIER_COMMISSION_PCT: 7,
    OPERATOR_SERVICE_FEE_DAILY_MINOR: 250000,
    OPERATOR_MIN_FLOOR_DAILY_MINOR: 2000000,
    WET_LEASE_FUEL_MARKUP_PCT: 10,
    DIESEL_REFERENCE_PRICE_MINOR: 120000,
    PDI_FEE_MINOR: 3500000,
    PDI_TECHNICIAN_PAYOUT_MINOR: 2000000,
    DEPOSIT_PCT: 30,
    ...overrides,
  },
});

test("machine-only dry rental prices rental, convenience fee and deposit", () => {
  const r = computeQuote({
    policy: policy(),
    rentalDays: 2,
    dailyRateMinor: 1_000_000n,
    machineMinRentalDays: 1,
    fuelMode: "DRY",
    operatorSource: "CUSTOMER_PROVIDED",
    includeLowbed: false,
    includePdi: false,
  });

  assert.equal(r.subtotalMinor, 2_000_000n);
  assert.equal(r.customerFeeMinor, 80_000n); // 4%
  assert.equal(r.customerTotalMinor, 2_080_000n);
  assert.equal(r.depositMinor, 600_000n); // 30% of machine rental
  assert.equal(r.supplierCommissionMinor, 140_000n); // 7%
  assert.equal(r.supplierPayoutMinor, 1_860_000n);
  assert.equal(r.operatorPayoutMinor, 0n);
});

test("operator is floored to the policy minimum", () => {
  const r = computeQuote({
    policy: policy(),
    rentalDays: 1,
    dailyRateMinor: 1_000_000n,
    machineMinRentalDays: 1,
    fuelMode: "DRY",
    operatorSource: "PLATFORM",
    operatorDailyRateMinor: 500_000n, // below the 2,000,000 floor
    includeLowbed: false,
    includePdi: false,
  });

  const operatorLine = r.lines.find((l) => l.code === "OPERATOR_FEE");
  assert.equal(operatorLine?.unitAmountMinor, 2_000_000n);
  assert.equal(r.operatorPayoutMinor, 2_000_000n);
  assert.equal(r.operatorServiceFeeMinor, 250_000n);
  assert.equal(r.subtotalMinor, 1_000_000n + 2_000_000n + 250_000n);
});

test("lowbed mobilisation adds base + per-tonne and PDI is priced", () => {
  const r = computeQuote({
    policy: policy(),
    rentalDays: 1,
    dailyRateMinor: 1_000_000n,
    machineMinRentalDays: 1,
    fuelMode: "DRY",
    operatorSource: "CUSTOMER_PROVIDED",
    includeLowbed: true,
    lowbedBaseMinor: 5_000_000n,
    lowbedPerTonMinor: 50_000n,
    machineWeightTons: 40,
    includePdi: true,
  });

  const lowbedLine = r.lines.find((l) => l.code === "LOWBED_MOBILISATION");
  assert.equal(lowbedLine?.amountMinor, 5_000_000n + 50_000n * 40n); // 7,000,000
  assert.equal(r.lowbedPayoutMinor, 7_000_000n);
  assert.equal(r.pdiPayoutMinor, 2_000_000n);
});

test("wet lease adds fuel + markup for the estimated burn", () => {
  const r = computeQuote({
    policy: policy(),
    rentalDays: 1,
    dailyRateMinor: 1_000_000n,
    machineMinRentalDays: 1,
    fuelMode: "WET",
    operatorSource: "CUSTOMER_PROVIDED",
    includeLowbed: false,
    includePdi: false,
    machineWeightTons: 20,
  });

  // 20t => 45 L/day; 120,000 kobo/L * 45 = 5,400,000 raw; +10% markup = 5,940,000.
  const fuelLine = r.lines.find((l) => l.code === "FUEL");
  assert.equal(r.estimatedFuelLitresPerDay, 45);
  assert.equal(fuelLine?.amountMinor, 5_940_000n);
});

test("percentage rounding is half-up on integer minor units", () => {
  const r = computeQuote({
    policy: policy(),
    rentalDays: 3,
    dailyRateMinor: 5n, // machine rental = 15 kobo
    machineMinRentalDays: 1,
    fuelMode: "DRY",
    operatorSource: "CUSTOMER_PROVIDED",
    includeLowbed: false,
    includePdi: false,
  });
  // 30% of 15 = 4.5 => rounds up to 5.
  assert.equal(r.depositMinor, 5n);
});
