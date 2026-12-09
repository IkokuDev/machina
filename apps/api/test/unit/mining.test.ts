import test from "node:test";
import assert from "node:assert/strict";
import {
  OPERATING_VERTICALS,
  MINING_PRICING_BASES,
  basisRequiresProductionUnit,
  scheduledShiftHours,
  parseClockMinutes,
  evaluateOperatorEligibility,
  evaluateComplianceGate,
  validateProductionQuantity,
  downtimeMinutes,
  computeUtilisation,
  isMaterialChange,
} from "@abuja/shared";
import {
  computeMiningQuote,
  resolveBaseRateMinor,
  validateMiningPricingInput,
  type MiningPricingInput,
} from "../../src/modules/pricing/mining.js";
import type { PolicySnapshot } from "../../src/lib/policy.js";

/**
 * Mining operating vertical — pure business rules (brief §4, §5, §9, §10, §12).
 *
 * These tests exercise the rules that can be decided without a database, so a
 * regression is caught at the unit layer rather than only end to end. The
 * construction engine is untouched; `mining.ts` is additive.
 */

const policy = (overrides: Record<string, unknown> = {}): PolicySnapshot => ({
  policySetId: "test-pol",
  version: "test@1",
  currencyCode: "NGN",
  values: {
    CUSTOMER_CONVENIENCE_FEE_PCT: 4,
    SUPPLIER_COMMISSION_PCT: 7,
    OPERATOR_SERVICE_FEE_DAILY_MINOR: 250000,
    OPERATOR_MIN_FLOOR_DAILY_MINOR: 2000000,
    PDI_FEE_MINOR: 3500000,
    PDI_TECHNICIAN_PAYOUT_MINOR: 2000000,
    DEPOSIT_PCT: 30,
    ...overrides,
  },
});

const baseInput = (overrides: Partial<MiningPricingInput> = {}): MiningPricingInput => ({
  policy: policy(),
  pricingBasis: "DAILY",
  quantity: 1,
  baseRateMinor: 1_000_000n,
  operatorSource: "CUSTOMER_PROVIDED",
  includePdi: false,
  ...overrides,
});

// --- Vertical & pricing basis vocabulary ------------------------------------

test("mining is an explicit vertical alongside construction", () => {
  assert.deepEqual([...OPERATING_VERTICALS], ["CONSTRUCTION", "MINING"]);
  assert.ok(MINING_PRICING_BASES.includes("PER_SHIFT"));
  assert.ok(MINING_PRICING_BASES.includes("OUTPUT_LINKED"));
  assert.ok(MINING_PRICING_BASES.includes("STANDBY"));
  // Output-linked is opt-in, never forced.
  assert.equal(basisRequiresProductionUnit("OUTPUT_LINKED"), true);
  assert.equal(basisRequiresProductionUnit("PER_SHIFT"), false);
});

// --- Shift arithmetic -------------------------------------------------------

test("scheduled shift hours handle day, overnight and break deductions", () => {
  assert.equal(scheduledShiftHours("06:00", "18:00", 60), 11);
  // Overnight: 18:00 → 06:00 = 12h, minus a 45-minute break.
  assert.equal(scheduledShiftHours("18:00", "06:00", 45), 11.25);
  // A break longer than the window never yields a negative shift.
  assert.equal(scheduledShiftHours("06:00", "07:00", 600), 0);
});

test("parseClockMinutes rejects malformed clock times", () => {
  assert.equal(parseClockMinutes("06:30"), 390);
  assert.throws(() => parseClockMinutes("25:00"));
  assert.throws(() => parseClockMinutes("6pm"));
});

// --- Operator eligibility ---------------------------------------------------

test("operator eligibility passes when class, experience, remote and induction all hold", () => {
  const r = evaluateOperatorEligibility({
    requiredMachineClassIds: ["cls-adt"],
    operatorMachineClassIds: ["cls-adt", "cls-exc"],
    requiredExperienceYears: 5,
    operatorExperienceYears: 9,
    operatorMiningExperienceYears: 7,
    requiresRemoteSite: true,
    operatorRemoteSiteAvailable: true,
    inductionRequired: true,
    inductionVerified: true,
  });
  assert.equal(r.eligible, true);
  assert.deepEqual(r.blockers, []);
  assert.ok(r.highlights.some((h) => h.includes("9 years")));
  assert.ok(r.highlights.some((h) => h.includes("induction verified")));
});

test("operator eligibility blocks missing class, thin experience and no induction", () => {
  const r = evaluateOperatorEligibility({
    requiredMachineClassIds: ["cls-adt"],
    operatorMachineClassIds: ["cls-exc"],
    requiredExperienceYears: 5,
    operatorExperienceYears: 3,
    inductionRequired: true,
    inductionVerified: false,
  });
  assert.equal(r.eligible, false);
  assert.ok(r.blockers.some((b) => b.startsWith("Not qualified")));
  assert.ok(r.blockers.some((b) => b.includes("years experience")));
  assert.ok(r.blockers.some((b) => b.includes("induction")));
});

test("operator eligibility blocks remote-site when unavailable", () => {
  const r = evaluateOperatorEligibility({
    requiredMachineClassIds: [],
    operatorMachineClassIds: [],
    requiresRemoteSite: true,
    operatorRemoteSiteAvailable: false,
  });
  assert.equal(r.eligible, false);
  assert.ok(r.blockers.some((b) => b.includes("remote-site")));
});

// --- Compliance gate --------------------------------------------------------

test("compliance gate passes only when every mandatory item is verified and unexpired", () => {
  const future = new Date(Date.now() + 86_400_000);
  const cleared = evaluateComplianceGate([
    { type: "PPE", title: "PPE", mandatory: true, status: "VERIFIED" },
    { type: "INSURANCE", title: "Insurance", mandatory: true, status: "VERIFIED", expiresAt: future },
    { type: "EQUIPMENT_PERMIT", title: "Optional permit", mandatory: false, status: "PENDING" },
  ]);
  assert.equal(cleared.cleared, true);
  assert.deepEqual(cleared.blockers, []);
});

test("compliance gate blocks pending, rejected and expired mandatory items", () => {
  const past = new Date(Date.now() - 86_400_000);
  const gate = evaluateComplianceGate([
    { type: "INDUCTION", title: "Induction", mandatory: true, status: "PENDING" },
    { type: "SAFETY_CERTIFICATE", title: "Safety cert", mandatory: true, status: "REJECTED" },
    { type: "MEDICAL_FITNESS", title: "Medical", mandatory: true, status: "EXPIRED", expiresAt: past },
  ]);
  assert.equal(gate.cleared, false);
  assert.equal(gate.blockers.length, 3);
});

// --- Production, downtime, utilisation --------------------------------------

test("a production record requires a positive quantity and an explicit unit", () => {
  assert.equal(validateProductionQuantity({ quantity: 100, unit: "TONNES" }).ok, true);
  assert.equal(validateProductionQuantity({ quantity: 100, unit: "BAGS" }).ok, false);
  assert.equal(validateProductionQuantity({ quantity: 100 }).ok, false);
  assert.equal(validateProductionQuantity({ quantity: 0, unit: "LOADS" }).ok, false);
  assert.equal(validateProductionQuantity({ quantity: -5, unit: "LOADS" }).ok, false);
});

test("downtime minutes and utilisation are computed without dividing by zero", () => {
  const start = new Date("2026-01-01T00:00:00Z");
  const end = new Date("2026-01-01T02:30:00Z");
  assert.equal(downtimeMinutes(start, end), 150);
  assert.equal(downtimeMinutes(start, null), 0);
  assert.equal(computeUtilisation(10, 20), 50);
  assert.equal(computeUtilisation(10, 0), 0);
  assert.equal(computeUtilisation(30, 20), 100); // clamped
});

// --- Change orders ----------------------------------------------------------

test("only material changes require a change order", () => {
  assert.equal(isMaterialChange(["endAt"]), true);
  assert.equal(isMaterialChange(["pricingBasis", "quantity"]), true);
  assert.equal(isMaterialChange(["notes"]), false);
  assert.equal(isMaterialChange([]), false);
});

// --- Base rate resolution per pricing basis ---------------------------------

test("base rate is derived from the machine rate card for each basis", () => {
  const rate = { dailyRateMinor: 52_000_000n, weeklyRateMinor: 320_000_000n };
  assert.equal(resolveBaseRateMinor("DAILY", rate, 1), 52_000_000n);
  assert.equal(resolveBaseRateMinor("WEEKLY", rate, 1), 320_000_000n);
  assert.equal(resolveBaseRateMinor("WEEKLY", { dailyRateMinor: 52_000_000n }, 1), 52_000_000n * 7n);
  assert.equal(resolveBaseRateMinor("HOURLY", rate, 1), 6_500_000n);
  assert.equal(resolveBaseRateMinor("PER_SHIFT", rate, 2), 26_000_000n);
  assert.equal(resolveBaseRateMinor("PROJECT", rate, 1), 52_000_000n);
  // Ceil of 52,000,000 / 24.
  assert.equal(resolveBaseRateMinor("STANDBY", rate, 1), 2_166_667n);
  // Output-linked ignores the rate card (rate is a negotiated term).
  assert.equal(resolveBaseRateMinor("OUTPUT_LINKED", rate, 1), 0n);
});

// --- Pricing validation -----------------------------------------------------

test("mining pricing validation requires a positive rate for non-project bases", () => {
  assert.deepEqual(validateMiningPricingInput(baseInput({ baseRateMinor: 0n })), [
    "A positive rate is required for this pricing basis",
  ]);
  // A project package ignores the quantity check but still needs a package rate.
  assert.deepEqual(
    validateMiningPricingInput(baseInput({ pricingBasis: "PROJECT", quantity: 0, baseRateMinor: 1_000_000n })),
    [],
  );
  // Quantity must be positive except for a fixed project package.
  assert.ok(validateMiningPricingInput(baseInput({ quantity: 0 }))[0]?.includes("Quantity"));
});

test("output-linked pricing requires an explicit unit and a positive per-unit rate", () => {
  const issues = validateMiningPricingInput(
    baseInput({ pricingBasis: "OUTPUT_LINKED", baseRateMinor: 0n }),
  );
  assert.equal(issues.length, 2);
  assert.ok(issues.some((i) => i.includes("production unit")));
  assert.ok(issues.some((i) => i.includes("rate per production unit")));
});

// --- Quote computation ------------------------------------------------------

test("hourly quote prices equipment, convenience fee and deposit", () => {
  const r = computeMiningQuote(
    baseInput({ pricingBasis: "HOURLY", quantity: 10, baseRateMinor: 1_000_000n }),
  );
  assert.equal(r.subtotalMinor, 10_000_000n);
  assert.equal(r.customerFeeMinor, 400_000n); // 4%
  assert.equal(r.customerTotalMinor, 10_400_000n);
  assert.equal(r.depositMinor, 3_000_000n); // 30% of equipment hire
  assert.equal(r.supplierPayoutMinor, 9_300_000n); // 7% commission
  assert.equal(r.meta.pricingBasis, "HOURLY");
});

test("per-shift quote floors operator pay and adds the operator service fee", () => {
  const r = computeMiningQuote(
    baseInput({
      pricingBasis: "PER_SHIFT",
      quantity: 3,
      baseRateMinor: 26_000_000n,
      operatorSource: "PLATFORM",
      operatorDays: 3,
      operatorDailyRateMinor: 4_200_000n,
    }),
  );
  assert.equal(r.subtotalMinor, 78_000_000n + 12_600_000n + 750_000n);
  assert.equal(r.operatorPayoutMinor, 12_600_000n);
  assert.equal(r.operatorServiceFeeMinor, 750_000n);
  assert.ok(r.lines.some((l) => l.code === "MINING_OPERATOR"));
});

test("multi-machine requests multiply the equipment line", () => {
  const r = computeMiningQuote(baseInput({ quantity: 1, baseRateMinor: 1_000_000n, machineCount: 2 }));
  assert.equal(r.meta.machineCount, 2);
  assert.equal(r.subtotalMinor, 2_000_000n);
});

test("mobilisation and remote-site charges are always their own visible lines", () => {
  const r = computeMiningQuote(
    baseInput({ mobilisationMinor: 60_000_000n, remoteSiteSurchargeMinor: 8_000_000n }),
  );
  const mob = r.lines.find((l) => l.code === "MINING_MOBILISATION");
  const remote = r.lines.find((l) => l.code === "MINING_REMOTE_SITE");
  assert.equal(mob?.amountMinor, 60_000_000n);
  assert.equal(remote?.amountMinor, 8_000_000n);
  assert.equal(r.lowbedPayoutMinor, 60_000_000n);
  // Neither is folded into the equipment hire line.
  assert.equal(r.subtotalMinor, 1_000_000n + 60_000_000n + 8_000_000n);
});

test("standby and overtime are priced as distinct lines", () => {
  const r = computeMiningQuote(
    baseInput({
      operatorSource: "PLATFORM",
      operatorDays: 1,
      operatorDailyRateMinor: 4_200_000n,
      standbyHours: 5,
      standbyRateMinorPerHour: 1_800_000n,
      overtimeHours: 2,
      overtimeRateMinorPerHour: 4_000_000n,
    }),
  );
  assert.equal(r.lines.find((l) => l.code === "MINING_STANDBY")?.amountMinor, 9_000_000n);
  assert.equal(r.lines.find((l) => l.code === "MINING_OVERTIME")?.amountMinor, 8_000_000n);
  // Overtime passes through to the operator; standby does not.
  assert.equal(r.operatorPayoutMinor, 4_200_000n + 8_000_000n);
});

test("output-linked quote uses the explicit unit and per-unit rate", () => {
  const r = computeMiningQuote(
    baseInput({
      pricingBasis: "OUTPUT_LINKED",
      quantity: 1000,
      baseRateMinor: 0n,
      productionUnit: "TONNES",
      outputRateMinorPerUnit: 500n,
    }),
  );
  assert.equal(r.lines.find((l) => l.code === "MINING_OUTPUT_CHARGE")?.amountMinor, 500_000n);
  assert.equal(r.meta.productionUnit, "TONNES");
});

test("PDI adds an inspection line and its technician payout", () => {
  const r = computeMiningQuote(baseInput({ includePdi: true }));
  assert.equal(r.lines.find((l) => l.code === "MINING_PDI")?.amountMinor, 3_500_000n);
  assert.equal(r.pdiPayoutMinor, 2_000_000n);
});
