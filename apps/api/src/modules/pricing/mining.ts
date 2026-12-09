import { num, type PolicySnapshot } from "../../lib/policy.js";
import {
  basisRequiresProductionUnit,
  type MiningPricingBasis,
  type ProductionUnit,
} from "@abuja/shared";
import { applyPct, type PricingLine, type PricingResult } from "./engine.js";

function divRoundUp(value: bigint, divisor: bigint): bigint {
  if (divisor <= 0n) return 0n;
  return (value + divisor - 1n) / divisor;
}

/**
 * Resolve the equipment rate for a pricing basis from the machine's rate card.
 * Output-linked pricing is the exception: its rate is a negotiated commercial
 * term supplied on the request and validated to be positive. Pure, so it is
 * unit-testable without the application or a database.
 */
export function resolveBaseRateMinor(
  basis: MiningPricingBasis,
  rate: { dailyRateMinor: bigint; weeklyRateMinor?: bigint | null } | null,
  shiftsPerDay: number,
): bigint {
  const daily = rate?.dailyRateMinor ?? 0n;
  switch (basis) {
    case "DAILY":
      return daily;
    case "WEEKLY":
      return rate?.weeklyRateMinor ?? daily * 7n;
    case "HOURLY":
      return divRoundUp(daily, 8n);
    case "PER_SHIFT":
      return divRoundUp(daily, BigInt(Math.max(1, shiftsPerDay)));
    case "PROJECT":
      return daily;
    case "STANDBY":
      return divRoundUp(daily, 24n);
    case "OUTPUT_LINKED":
      return 0n;
  }
}

/**
 * Mining pricing engine (additive to the construction engine).
 *
 * Mining reuses the same money conventions — integer minor units, BigInt,
 * half-up percentages — and the same `PricingResult` shape, so a mining quote
 * flows through the existing quote → hold → booking → payment → payout machinery
 * without special-casing. What differs is the *pricing basis*: a mining booking
 * records an explicit basis (hourly / daily / per-shift / weekly / project /
 * standby / output-linked) rather than being priced per rental day.
 *
 * Nothing here is called by the construction path; `computeQuote` is untouched.
 * The customer convenience fee, deposit and commission percentages are read
 * from the same policy set so platform economics stay consistent.
 *
 * Trust rules encoded here:
 *   - A mobilisation / remote-site charge is NEVER folded into the machine rate;
 *     it is always its own line so the breakdown is visible.
 *   - Output-linked pricing requires an explicit production unit + rate; a
 *     number without a unit is never priced.
 */

export interface MiningPricingInput {
  policy: PolicySnapshot;
  pricingBasis: MiningPricingBasis;
  /**
   * Quantity in the basis's natural unit: hours (HOURLY/STANDBY), days (DAILY),
   * shifts (PER_SHIFT), weeks (WEEKLY), 1 (PROJECT), or output units
   * (OUTPUT_LINKED). Must be > 0 except for PROJECT.
   */
  quantity: number;
  /** Rate per unit of the basis, in minor units. Ignored for OUTPUT_LINKED. */
  baseRateMinor: bigint;
  /** Number of machines on the request (multi-machine requests are supported). */
  machineCount?: number;
  /** Days used to price operator cost (shifts can span >1 per day). */
  operatorDays?: number;
  operatorSource: "PLATFORM" | "OWNER_MANDATED" | "CUSTOMER_PROVIDED" | "NONE";
  operatorDailyRateMinor?: bigint | null;
  includePdi: boolean;
  pdiFeeMinor?: bigint | null;
  /** Lowbed + mobilisation package (origin → site, and demobilisation). */
  mobilisationMinor?: bigint | null;
  /** Remote-site logistics surcharge (travel, accommodation, crew transport). */
  remoteSiteSurchargeMinor?: bigint | null;
  standbyHours?: number | null;
  standbyRateMinorPerHour?: bigint | null;
  overtimeHours?: number | null;
  overtimeRateMinorPerHour?: bigint | null;
  fuelSurchargeMinor?: bigint | null;
  /** Required with OUTPUT_LINKED: the unit production is measured in. */
  productionUnit?: ProductionUnit | null;
  /** Required with OUTPUT_LINKED: price per production unit. */
  outputRateMinorPerUnit?: bigint | null;
}

/** Reasons a mining configuration is not yet priceable. */
export function validateMiningPricingInput(input: MiningPricingInput): string[] {
  const issues: string[] = [];
  if (input.pricingBasis !== "PROJECT" && !(input.quantity > 0)) {
    issues.push("Quantity must be greater than zero for this pricing basis");
  }
  if (basisRequiresProductionUnit(input.pricingBasis)) {
    if (!input.productionUnit) issues.push("Output-linked pricing requires a production unit (e.g. tonnes, m³)");
    if (!input.outputRateMinorPerUnit || input.outputRateMinorPerUnit <= 0n) {
      issues.push("Output-linked pricing requires a positive rate per production unit");
    }
  } else if (input.baseRateMinor <= 0n) {
    issues.push("A positive rate is required for this pricing basis");
  }
  return issues;
}

export function computeMiningQuote(input: MiningPricingInput): PricingResult {
  const p = input.policy;
  const machines = Math.max(1, input.machineCount ?? 1);
  const quantity = input.quantity;

  const feePct = num(p, "CUSTOMER_CONVENIENCE_FEE_PCT", 4);
  const commissionPct = num(p, "SUPPLIER_COMMISSION_PCT", 7);
  const operatorServiceFeeDaily = BigInt(num(p, "OPERATOR_SERVICE_FEE_DAILY_MINOR", 250000));
  const operatorFloorDaily = BigInt(num(p, "OPERATOR_MIN_FLOOR_DAILY_MINOR", 2000000));
  const pdiFee = BigInt(num(p, "PDI_FEE_MINOR", 3500000));
  const pdiPayout = BigInt(num(p, "PDI_TECHNICIAN_PAYOUT_MINOR", 2000000));
  const depositPct = num(p, "DEPOSIT_PCT", 30);

  const lines: PricingLine[] = [];

  // --- Equipment hire / output charge --------------------------------------
  let equipmentHire = 0n;
  if (input.pricingBasis === "OUTPUT_LINKED") {
    const rate = input.outputRateMinorPerUnit ?? 0n;
    equipmentHire = rate * BigInt(Math.round(quantity * machines));
    lines.push({
      code: "MINING_OUTPUT_CHARGE",
      label: `Output-linked charge (per ${input.productionUnit ?? "unit"})`,
      quantity: quantity * machines,
      unitAmountMinor: rate,
      amountMinor: equipmentHire,
      meta: { productionUnit: input.productionUnit ?? null, basis: input.pricingBasis },
    });
  } else {
    equipmentHire = input.baseRateMinor * BigInt(Math.round(quantity)) * BigInt(machines);
    lines.push({
      code: "MINING_EQUIPMENT_HIRE",
      label: "Equipment hire",
      quantity: quantity * machines,
      unitAmountMinor: input.baseRateMinor,
      amountMinor: equipmentHire,
      meta: { basis: input.pricingBasis, machineCount: machines },
    });
  }

  // --- Operator / crew ------------------------------------------------------
  const operatorDays = Math.max(0, input.operatorDays ?? 0);
  let operatorDailyRate = 0n;
  let operatorServiceFee = 0n;
  if (input.operatorSource === "PLATFORM" || input.operatorSource === "OWNER_MANDATED") {
    operatorDailyRate = input.operatorDailyRateMinor ?? operatorFloorDaily;
    if (operatorDailyRate < operatorFloorDaily) operatorDailyRate = operatorFloorDaily;
    const operatorFee = operatorDailyRate * BigInt(operatorDays);
    operatorServiceFee = operatorServiceFeeDaily * BigInt(operatorDays);
    lines.push({
      code: "MINING_OPERATOR",
      label: "Operator / crew",
      quantity: operatorDays,
      unitAmountMinor: operatorDailyRate,
      amountMinor: operatorFee,
      meta: { source: input.operatorSource },
    });
    if (operatorServiceFee > 0n) {
      lines.push({
        code: "MINING_OPERATOR_SERVICE_FEE",
        label: "Operator service fee",
        quantity: operatorDays,
        unitAmountMinor: operatorServiceFeeDaily,
        amountMinor: operatorServiceFee,
      });
    }
  }

  // --- Fuel surcharge (mining only; construction WET lease unchanged) -------
  let fuelSurcharge = 0n;
  if (input.fuelSurchargeMinor && input.fuelSurchargeMinor > 0n) {
    fuelSurcharge = input.fuelSurchargeMinor;
    lines.push({ code: "MINING_FUEL_SURCHARGE", label: "Fuel surcharge", quantity: 1, unitAmountMinor: fuelSurcharge, amountMinor: fuelSurcharge });
  }

  // --- Standby --------------------------------------------------------------
  let standbyAmount = 0n;
  if ((input.standbyHours ?? 0) > 0 && input.standbyRateMinorPerHour) {
    standbyAmount = input.standbyRateMinorPerHour * BigInt(Math.round(input.standbyHours ?? 0));
    lines.push({
      code: "MINING_STANDBY",
      label: "Standby allowance",
      quantity: input.standbyHours ?? 0,
      unitAmountMinor: input.standbyRateMinorPerHour,
      amountMinor: standbyAmount,
    });
  }

  // --- Overtime -------------------------------------------------------------
  let overtimeAmount = 0n;
  if ((input.overtimeHours ?? 0) > 0 && input.overtimeRateMinorPerHour) {
    overtimeAmount = input.overtimeRateMinorPerHour * BigInt(Math.round(input.overtimeHours ?? 0));
    lines.push({
      code: "MINING_OVERTIME",
      label: "Overtime",
      quantity: input.overtimeHours ?? 0,
      unitAmountMinor: input.overtimeRateMinorPerHour,
      amountMinor: overtimeAmount,
    });
  }

  // --- Mobilisation (never hidden inside the equipment rate) ----------------
  let mobilisationAmount = 0n;
  if (input.mobilisationMinor && input.mobilisationMinor > 0n) {
    mobilisationAmount = input.mobilisationMinor;
    lines.push({
      code: "MINING_MOBILISATION",
      label: "Lowbed & mobilisation",
      quantity: 1,
      unitAmountMinor: mobilisationAmount,
      amountMinor: mobilisationAmount,
    });
  }

  // --- Remote-site logistics ------------------------------------------------
  let remoteSiteAmount = 0n;
  if (input.remoteSiteSurchargeMinor && input.remoteSiteSurchargeMinor > 0n) {
    remoteSiteAmount = input.remoteSiteSurchargeMinor;
    lines.push({
      code: "MINING_REMOTE_SITE",
      label: "Remote-site logistics",
      quantity: 1,
      unitAmountMinor: remoteSiteAmount,
      amountMinor: remoteSiteAmount,
    });
  }

  // --- PDI ------------------------------------------------------------------
  let pdiAmount = 0n;
  if (input.includePdi) {
    pdiAmount = input.pdiFeeMinor && input.pdiFeeMinor > 0n ? input.pdiFeeMinor : pdiFee;
    lines.push({ code: "MINING_PDI", label: "Pre-delivery inspection", quantity: 1, unitAmountMinor: pdiAmount, amountMinor: pdiAmount });
  }

  // --- Totals ---------------------------------------------------------------
  const operatorFeeTotal = operatorDailyRate * BigInt(operatorDays);
  const subtotalMinor =
    equipmentHire + operatorFeeTotal + operatorServiceFee + fuelSurcharge + standbyAmount + overtimeAmount + mobilisationAmount + remoteSiteAmount + pdiAmount;
  const customerFeeMinor = applyPct(subtotalMinor, feePct);
  const customerTotalMinor = subtotalMinor + customerFeeMinor;
  const depositMinor = applyPct(equipmentHire, depositPct);
  const supplierCommissionMinor = applyPct(equipmentHire, commissionPct);
  const supplierPayoutMinor = equipmentHire - supplierCommissionMinor;
  const operatorPayoutMinor = operatorFeeTotal + overtimeAmount;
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
    rentalDays: input.pricingBasis === "DAILY" ? Math.round(quantity) : 0,
    subtotalMinor,
    customerFeeMinor,
    customerTotalMinor,
    depositMinor,
    platformFeeMinor,
    supplierCommissionMinor,
    operatorServiceFeeMinor: operatorServiceFee,
    supplierPayoutMinor,
    operatorPayoutMinor,
    lowbedPayoutMinor: mobilisationAmount,
    pdiPayoutMinor: pdiAmount > 0n ? pdiPayout : 0n,
    estimatedFuelLitresPerDay: 0,
    estimatedFuelCostMinor: 0n,
    meta: {
      policySetId: p.policySetId,
      policyVersion: p.version,
      currencyCode: p.currencyCode,
      feePct,
      commissionPct,
      pricingBasis: input.pricingBasis,
      machineCount: machines,
      productionUnit: input.productionUnit ?? null,
    },
  };
}
