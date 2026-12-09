import { num, type PolicySnapshot } from "../../lib/policy.js";

/**
 * Pure pricing engine. No database access, no I/O — everything it needs is
 * passed in, so a quote is reproducible from its stored inputs + policy version.
 *
 * All money is integer minor units (kobo). Percentages are applied with
 * half-up rounding on BigInt, never floats.
 */

export interface PricingInput {
  policy: PolicySnapshot;
  rentalDays: number;
  dailyRateMinor: bigint;
  machineMinRentalDays: number;
  fuelMode: "DRY" | "WET";
  operatorSource: "PLATFORM" | "OWNER_MANDATED" | "CUSTOMER_PROVIDED";
  /** Operator's own daily rate in kobo; when absent the operator floor applies. */
  operatorDailyRateMinor?: bigint | null;
  includeLowbed: boolean;
  lowbedBaseMinor?: bigint | null;
  lowbedPerTonMinor?: bigint | null;
  /** Per-km mobilisation charge (kobo) from the lowbed rate card (Workstream E). */
  lowbedPerKmMinor?: bigint | null;
  /** Resolved one-way mobilisation distance in km, when known. */
  distanceKm?: number | null;
  machineWeightTons?: number | null;
  includePdi: boolean;
  /** Optional override of estimated daily diesel burn (litres). */
  fuelLitresPerDay?: number | null;
  /** Net attachment surcharge per day (kobo), already summed across attachments. */
  attachmentPerDayMinor?: bigint | null;
}

export interface PricingLine {
  code: string;
  label: string;
  quantity: number;
  unitAmountMinor: bigint;
  amountMinor: bigint;
  meta?: Record<string, unknown>;
}

export interface PricingResult {
  lines: PricingLine[];
  rentalDays: number;
  subtotalMinor: bigint;
  customerFeeMinor: bigint;
  customerTotalMinor: bigint;
  depositMinor: bigint;
  platformFeeMinor: bigint;
  supplierCommissionMinor: bigint;
  operatorServiceFeeMinor: bigint;
  supplierPayoutMinor: bigint;
  operatorPayoutMinor: bigint;
  lowbedPayoutMinor: bigint;
  pdiPayoutMinor: bigint;
  estimatedFuelLitresPerDay: number;
  estimatedFuelCostMinor: bigint;
  meta: Record<string, unknown>;
}

/** Half-up percentage of an integer minor amount, expressed in basis points. */
export function applyPct(amount: bigint, pct: number): bigint {
  if (pct <= 0) return 0n;
  const bp = BigInt(Math.round(pct * 100));
  const denom = 10000n;
  const product = amount * bp;
  const q = product / denom;
  const r = product % denom;
  return r * 2n >= denom ? q + 1n : q;
}

/** Rough diesel burn estimate (litres/day) by machine weight, until telemetry exists. */
function estimateFuelLitresPerDay(weightTons: number | null | undefined, override?: number | null): number {
  if (override && override > 0) return override;
  const tons = weightTons ?? 20;
  if (tons >= 45) return 90;
  if (tons >= 30) return 65;
  if (tons >= 20) return 45;
  if (tons >= 12) return 30;
  return 20;
}

export function computeQuote(input: PricingInput): PricingResult {
  const p = input.policy;
  const days = input.rentalDays;

  const feePct = num(p, "CUSTOMER_CONVENIENCE_FEE_PCT", 4);
  const commissionPct = num(p, "SUPPLIER_COMMISSION_PCT", 7);
  const operatorServiceFeeDaily = BigInt(num(p, "OPERATOR_SERVICE_FEE_DAILY_MINOR", 250000));
  const operatorFloorDaily = BigInt(num(p, "OPERATOR_MIN_FLOOR_DAILY_MINOR", 2000000));
  const fuelMarkupPct = num(p, "WET_LEASE_FUEL_MARKUP_PCT", 10);
  const dieselPriceMinor = BigInt(num(p, "DIESEL_REFERENCE_PRICE_MINOR", 120000));
  const pdiFee = BigInt(num(p, "PDI_FEE_MINOR", 3500000));
  const pdiPayout = BigInt(num(p, "PDI_TECHNICIAN_PAYOUT_MINOR", 2000000));
  const depositPct = num(p, "DEPOSIT_PCT", 30);

  const lines: PricingLine[] = [];

  // --- Machine rental -------------------------------------------------------
  const machineRental = input.dailyRateMinor * BigInt(days);
  lines.push({
    code: "MACHINE_RENTAL",
    label: "Machine rental",
    quantity: days,
    unitAmountMinor: input.dailyRateMinor,
    amountMinor: machineRental,
    meta: { minRentalDays: input.machineMinRentalDays },
  });

  // --- Attachments ----------------------------------------------------------
  let attachmentAmount = 0n;
  if (input.attachmentPerDayMinor && input.attachmentPerDayMinor > 0n) {
    attachmentAmount = input.attachmentPerDayMinor * BigInt(days);
    lines.push({
      code: "ATTACHMENTS",
      label: "Attachment surcharge",
      quantity: days,
      unitAmountMinor: input.attachmentPerDayMinor,
      amountMinor: attachmentAmount,
    });
  }

  // --- Operator -------------------------------------------------------------
  let operatorDailyRate = 0n;
  let operatorServiceFee = 0n;
  let operatorLineAmount = 0n;
  if (input.operatorSource === "PLATFORM" || input.operatorSource === "OWNER_MANDATED") {
    operatorDailyRate = input.operatorDailyRateMinor ?? operatorFloorDaily;
    if (operatorDailyRate < operatorFloorDaily) operatorDailyRate = operatorFloorDaily; // floor safeguard
    const operatorFee = operatorDailyRate * BigInt(days);
    operatorServiceFee = operatorServiceFeeDaily * BigInt(days);
    operatorLineAmount = operatorFee + operatorServiceFee;
    lines.push({
      code: "OPERATOR_FEE",
      label: "Operator fee",
      quantity: days,
      unitAmountMinor: operatorDailyRate,
      amountMinor: operatorFee,
      meta: { source: input.operatorSource },
    });
    lines.push({
      code: "OPERATOR_SERVICE_FEE",
      label: "Operator service fee",
      quantity: days,
      unitAmountMinor: operatorServiceFeeDaily,
      amountMinor: operatorServiceFee,
    });
  }

  // --- Fuel -----------------------------------------------------------------
  const estimatedFuelLitresPerDay = estimateFuelLitresPerDay(input.machineWeightTons, input.fuelLitresPerDay);
  const fuelLitresTotal = estimatedFuelLitresPerDay * days;
  let fuelCharge = 0n;
  if (input.fuelMode === "WET") {
    const rawFuel = dieselPriceMinor * BigInt(fuelLitresTotal);
    fuelCharge = rawFuel + applyPct(rawFuel, fuelMarkupPct);
    lines.push({
      code: "FUEL",
      label: "Fuel (wet lease)",
      quantity: fuelLitresTotal,
      unitAmountMinor: dieselPriceMinor,
      amountMinor: fuelCharge,
      meta: { litresPerDay: estimatedFuelLitresPerDay, markupPct: fuelMarkupPct },
    });
  }
  // For dry lease the fuel cost is informational only (borne directly by the client).
  const estimatedFuelCostMinor = dieselPriceMinor * BigInt(fuelLitresTotal);

  // --- Lowbed mobilisation --------------------------------------------------
  let lowbedAmount = 0n;
  if (input.includeLowbed) {
    const base = input.lowbedBaseMinor ?? 0n;
    const perTon = input.lowbedPerTonMinor ?? 0n;
    const perKm = input.lowbedPerKmMinor ?? 0n;
    const weightTons = input.machineWeightTons ?? 0;
    const distanceKm = input.distanceKm ?? 0;
    const perTonCharge = perTon * BigInt(Math.round(weightTons));
    const perKmCharge = perKm * BigInt(Math.round(distanceKm));
    lowbedAmount = base + perTonCharge + perKmCharge;
    lines.push({
      code: "LOWBED_MOBILISATION",
      label: "Lowbed mobilisation (round trip)",
      quantity: 1,
      unitAmountMinor: lowbedAmount,
      amountMinor: lowbedAmount,
      meta: {
        baseMinor: String(base),
        perTonChargeMinor: String(perTonCharge),
        perKmChargeMinor: String(perKmCharge),
        weightTons,
        distanceKm,
      },
    });
  }

  // --- PDI ------------------------------------------------------------------
  let pdiAmount = 0n;
  if (input.includePdi) {
    pdiAmount = pdiFee;
    lines.push({
      code: "PDI",
      label: "Pre-delivery inspection",
      quantity: 1,
      unitAmountMinor: pdiFee,
      amountMinor: pdiFee,
    });
  }

  // --- Totals ---------------------------------------------------------------
  const subtotalMinor = machineRental + attachmentAmount + operatorLineAmount + fuelCharge + lowbedAmount + pdiAmount;
  const customerFeeMinor = applyPct(subtotalMinor, feePct);
  const customerTotalMinor = subtotalMinor + customerFeeMinor;
  const depositMinor = applyPct(machineRental, depositPct);
  const supplierCommissionMinor = applyPct(machineRental, commissionPct);
  const supplierPayoutMinor = machineRental - supplierCommissionMinor;
  const operatorPayoutMinor = operatorDailyRate * BigInt(days);
  const platformFeeMinor = customerFeeMinor + supplierCommissionMinor + operatorServiceFee;

  lines.push({
    code: "CUSTOMER_CONVENIENCE_FEE",
    label: `Customer convenience fee (${feePct}%)`,
    quantity: 1,
    unitAmountMinor: customerFeeMinor,
    amountMinor: customerFeeMinor,
    meta: { pct: feePct },
  });

  return {
    lines,
    rentalDays: days,
    subtotalMinor,
    customerFeeMinor,
    customerTotalMinor,
    depositMinor,
    platformFeeMinor,
    supplierCommissionMinor,
    operatorServiceFeeMinor: operatorServiceFee,
    supplierPayoutMinor,
    operatorPayoutMinor,
    lowbedPayoutMinor: lowbedAmount,
    pdiPayoutMinor: pdiAmount > 0n ? pdiPayout : 0n,
    estimatedFuelLitresPerDay,
    estimatedFuelCostMinor,
    meta: {
      policySetId: p.policySetId,
      policyVersion: p.version,
      currencyCode: p.currencyCode,
      feePct,
      commissionPct,
    },
  };
}
