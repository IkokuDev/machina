/**
 * Financial control centre — shared, dependency-free definitions and pure
 * calculations used by both the API and its tests.
 *
 * Holds the *policy* for the audit-remediation financial phase:
 *   * the pricing fee-base & fee-component vocabulary,
 *   * the deterministic pricing-rule selection + fee computation,
 *   * the revenue-vs-held-funds split and the booking profitability formula,
 *   * the metric definitions the admin overview must show for every number.
 *
 * Money is integer minor units (kobo) throughout — never floats. Percentages are
 * whole-number percents (4 = 4%) applied half-up on BigInt.
 *
 * Nothing here is a bank, a regulated escrow or a safeguarded client-money
 * account. Amounts the platform merely holds for a supplier are *not* revenue.
 */

// ===========================================================================
// Fee bases
// ===========================================================================

/**
 * The explicit base a fee component is charged on. Recording the base is what
 * prevents accidental double-charging: a reviewer can see exactly what each
 * percentage was applied to.
 */
export const FEE_BASES = [
  /** Machine rental + attachments (the customer-facing hire value). */
  "MACHINE_RENTAL_TOTAL",
  /** Operator fee + fuel (customer-facing fulfilment value). */
  "FULFILMENT_TOTAL",
  /** Everything the customer pays before the convenience fee. */
  "SERVICE_SUBTOTAL",
  /** The machine supplier's payout before platform commission. */
  "SUPPLIER_PAYOUT_BASE",
  /** The operator's payout before the platform service charge. */
  "OPERATOR_PAYOUT_BASE",
  /** The mobilisation (lowbed) charge. */
  "MOBILISATION_TOTAL",
  /** The pre-delivery inspection cost. */
  "PDI_TOTAL",
  /** A mining output/premium base (mining vertical only). */
  "MINING_PREMIUM_BASE",
] as const;
export type FeeBase = (typeof FEE_BASES)[number];

export const FEE_BASE_LABELS: Record<FeeBase, string> = {
  MACHINE_RENTAL_TOTAL: "Machine rental + attachments",
  FULFILMENT_TOTAL: "Operator fee + fuel",
  SERVICE_SUBTOTAL: "Customer subtotal before convenience fee",
  SUPPLIER_PAYOUT_BASE: "Machine supplier payout before commission",
  OPERATOR_PAYOUT_BASE: "Operator payout before service charge",
  MOBILISATION_TOTAL: "Mobilisation / lowbed charge",
  PDI_TOTAL: "Pre-delivery inspection cost",
  MINING_PREMIUM_BASE: "Mining premium base",
};

export const PRICING_FEE_COMPONENTS = [
  "CUSTOMER_CONVENIENCE_FEE",
  "SUPPLIER_COMMISSION",
  "OPERATOR_SERVICE_CHARGE",
  "PDI_CHARGE",
  "MOBILISATION_CHARGE",
  "MINING_PREMIUM",
  "PLATFORM_MIN_FEE",
  "PLATFORM_MAX_FEE",
] as const;
export type PricingFeeComponent = (typeof PRICING_FEE_COMPONENTS)[number];

export const PRICING_FEE_COMPONENT_LABELS: Record<PricingFeeComponent, string> = {
  CUSTOMER_CONVENIENCE_FEE: "Customer convenience fee",
  SUPPLIER_COMMISSION: "Supplier commission",
  OPERATOR_SERVICE_CHARGE: "Operator service charge",
  PDI_CHARGE: "PDI charge",
  MOBILISATION_CHARGE: "Mobilisation charge",
  MINING_PREMIUM: "Mining premium",
  PLATFORM_MIN_FEE: "Minimum platform fee adjustment",
  PLATFORM_MAX_FEE: "Maximum platform fee adjustment",
};

export const PRICING_BASES = [
  "HOURLY",
  "DAILY",
  "PER_SHIFT",
  "WEEKLY",
  "PROJECT",
  "STANDBY",
  "OUTPUT_LINKED",
] as const;
export type PricingBasis = (typeof PRICING_BASES)[number];

export const COST_CATEGORIES = [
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
] as const;
export type CostCategory = (typeof COST_CATEGORIES)[number];

export const COST_RECORD_STATES = [
  "ESTIMATED",
  "APPROVED",
  "INVOICED",
  "PAID",
  "RECONCILED",
  "DISPUTED",
] as const;
export type CostRecordState = (typeof COST_RECORD_STATES)[number];

export const PROFITABILITY_STATUSES = [
  "CALCULATED",
  "INCOMPLETE_INPUTS",
  "BELOW_THRESHOLD",
  "APPROVED_EXCEPTION",
  "RECALCULATED",
] as const;
export type ProfitabilityStatus = (typeof PROFITABILITY_STATUSES)[number];

export const FUNDS_CUSTODY_STATUSES = [
  "PAYMENT_PENDING",
  "GATEWAY_HELD",
  "SAFEGUARDED_BY_PARTNER",
  "ELIGIBLE_FOR_SETTLEMENT",
  "DISPUTE_HOLD",
  "SETTLED",
] as const;
export type FundsCustodyStatus = (typeof FUNDS_CUSTODY_STATUSES)[number];

export const FUNDS_CUSTODY_STATUS_LABELS: Record<FundsCustodyStatus, string> = {
  PAYMENT_PENDING: "Payment pending",
  GATEWAY_HELD: "Held by payment gateway",
  SAFEGUARDED_BY_PARTNER: "Safeguarded by an authorised partner",
  ELIGIBLE_FOR_SETTLEMENT: "Eligible for settlement",
  DISPUTE_HOLD: "Subject to dispute hold",
  SETTLED: "Settled",
};

// ===========================================================================
// Money helpers (integer minor units, half-up)
// ===========================================================================

/** Apply a whole-number percentage to a BigInt amount, rounding half-up. */
export function applyPctHalfUp(base: bigint, pct: number): bigint {
  if (pct === 0) return 0n;
  const sign = base < 0n ? -1n : 1n;
  const magnitude = base < 0n ? -base : base;
  const result = (magnitude * BigInt(pct) + 50n) / 100n;
  return result * sign;
}

/** Format basis points as a human percent string (e.g. 1500 -> "15.00%"). */
export function basisPointsToPctLabel(bp: number): string {
  return `${(bp / 100).toFixed(2)}%`;
}

// ===========================================================================
// Pricing-rule selection (deterministic, most-specific-wins)
// ===========================================================================

export interface PricingRuleSelector {
  vertical: string | null;
  equipmentCategoryId: string | null;
  customerType: string | null;
  supplierType: string | null;
  pricingBasis: string | null;
  currencyCode: string;
  effectiveFrom: Date | string;
  effectiveTo: Date | string | null;
  status: string;
  priority: number;
  id: string;
}

export interface PricingRuleMatchContext {
  vertical: string;
  equipmentCategoryId?: string | null;
  customerType?: string | null;
  supplierType?: string | null;
  pricingBasis?: string | null;
  currencyCode: string;
  at?: Date;
}

function withinWindow(rule: PricingRuleSelector, at: Date): boolean {
  const from = new Date(rule.effectiveFrom).getTime();
  const to = rule.effectiveTo ? new Date(rule.effectiveTo).getTime() : Number.POSITIVE_INFINITY;
  return at.getTime() >= from && at.getTime() <= to;
}

/**
 * Select the most specific ACTIVE rule for a context. Specificity is the count
 * of non-null selectors that matched; ties break on priority (desc) then
 * effectiveFrom (desc) then id (stable). Returns null when nothing matches —
 * the caller then falls back to the legacy policy defaults.
 */
export function selectPricingRule<T extends PricingRuleSelector>(
  rules: T[],
  ctx: PricingRuleMatchContext,
): T | null {
  const at = ctx.at ?? new Date();
  const candidates = rules.filter((rule) => {
    if (rule.status !== "ACTIVE") return false;
    if (rule.currencyCode !== ctx.currencyCode) return false;
    if (!withinWindow(rule, at)) return false;
    if (rule.vertical !== null && rule.vertical !== ctx.vertical) return false;
    if (rule.equipmentCategoryId !== null && rule.equipmentCategoryId !== (ctx.equipmentCategoryId ?? null)) return false;
    if (rule.customerType !== null && rule.customerType !== (ctx.customerType ?? null)) return false;
    if (rule.supplierType !== null && rule.supplierType !== (ctx.supplierType ?? null)) return false;
    if (rule.pricingBasis !== null && rule.pricingBasis !== (ctx.pricingBasis ?? null)) return false;
    return true;
  });
  if (candidates.length === 0) return null;

  const specificity = (rule: T): number =>
    [rule.vertical, rule.equipmentCategoryId, rule.customerType, rule.supplierType, rule.pricingBasis].filter(
      (v) => v !== null,
    ).length;

  return (
    [...candidates].sort((a, b) => {
      const bySpecificity = specificity(b) - specificity(a);
      if (bySpecificity !== 0) return bySpecificity;
      if (b.priority !== a.priority) return b.priority - a.priority;
      const byFrom = new Date(b.effectiveFrom).getTime() - new Date(a.effectiveFrom).getTime();
      if (byFrom !== 0) return byFrom;
      return a.id.localeCompare(b.id);
    })[0] ?? null
  );
}

// ===========================================================================
// Fee-schedule application
// ===========================================================================

export interface FeeScheduleRule {
  id: string;
  currencyCode: string;
  customerConvenienceFeePct: number | null;
  supplierCommissionPct: number | null;
  operatorServiceChargePct: number | null;
  pdiChargeMinor: bigint | null;
  mobilisationChargePct: number | null;
  miningPremiumPct: number | null;
  minPlatformFeeMinor: bigint | null;
  maxPlatformFeeMinor: bigint | null;
}

export interface FeeScheduleInput {
  /** Customer-facing subtotal components. */
  machineRentalTotalMinor: bigint;
  operatorFeeMinor: bigint;
  fuelMinor: bigint;
  mobilisationMinor: bigint;
  pdiTotalMinor: bigint;
  /** Payee-side bases the platform charges its commission on. */
  supplierPayoutBaseMinor: bigint;
  operatorPayoutBaseMinor: bigint;
  /** Whether the mining premium applies (mining vertical + premium base set). */
  miningPremiumBaseMinor?: bigint | null;
}

export interface FeeLeg {
  component: PricingFeeComponent;
  feeBase: FeeBase;
  baseAmountMinor: bigint;
  valueType: "PERCENTAGE" | "FIXED";
  percentage?: number;
  fixedAmountMinor?: bigint;
  amountMinor: bigint;
  currencyCode: string;
  ruleId?: string;
  note?: string;
}

export interface FeeScheduleResult {
  subtotalMinor: bigint;
  customerFeeMinor: bigint;
  customerTotalMinor: bigint;
  platformFeeMinor: bigint;
  supplierPayoutMinor: bigint;
  operatorPayoutMinor: bigint;
  fees: FeeLeg[];
}

/**
 * Compute every fee component independently from a rule, recording each leg's
 * base so nothing can be double-charged. The platform fee is the sum of the
 * platform's revenue components, clamped between the configured min/max.
 */
export function computeFeeSchedule(rule: FeeScheduleRule, input: FeeScheduleInput): FeeScheduleResult {
  const currency = rule.currencyCode;
  const fees: FeeLeg[] = [];

  const subtotal =
    input.machineRentalTotalMinor +
    input.operatorFeeMinor +
    input.fuelMinor +
    input.mobilisationMinor +
    input.pdiTotalMinor;

  const push = (leg: FeeLeg) => {
    if (leg.amountMinor !== 0n) fees.push(leg);
  };

  // 1. Customer convenience fee — charged on the full customer subtotal.
  if (rule.customerConvenienceFeePct) {
    push({
      component: "CUSTOMER_CONVENIENCE_FEE",
      feeBase: "SERVICE_SUBTOTAL",
      baseAmountMinor: subtotal,
      valueType: "PERCENTAGE",
      percentage: rule.customerConvenienceFeePct,
      amountMinor: applyPctHalfUp(subtotal, rule.customerConvenienceFeePct),
      currencyCode: currency,
      ruleId: rule.id,
    });
  }
  const customerFeeMinor = fees
    .filter((f) => f.component === "CUSTOMER_CONVENIENCE_FEE")
    .reduce((sum, f) => sum + f.amountMinor, 0n);

  // 2. Supplier commission — the platform's cut of the machine supplier payout.
  let supplierCommissionMinor = 0n;
  if (rule.supplierCommissionPct) {
    supplierCommissionMinor = applyPctHalfUp(input.supplierPayoutBaseMinor, rule.supplierCommissionPct);
    push({
      component: "SUPPLIER_COMMISSION",
      feeBase: "SUPPLIER_PAYOUT_BASE",
      baseAmountMinor: input.supplierPayoutBaseMinor,
      valueType: "PERCENTAGE",
      percentage: rule.supplierCommissionPct,
      amountMinor: supplierCommissionMinor,
      currencyCode: currency,
      ruleId: rule.id,
    });
  }

  // 3. Operator service charge — the platform's cut of the operator payout.
  let operatorServiceChargeMinor = 0n;
  if (rule.operatorServiceChargePct) {
    operatorServiceChargeMinor = applyPctHalfUp(input.operatorPayoutBaseMinor, rule.operatorServiceChargePct);
    push({
      component: "OPERATOR_SERVICE_CHARGE",
      feeBase: "OPERATOR_PAYOUT_BASE",
      baseAmountMinor: input.operatorPayoutBaseMinor,
      valueType: "PERCENTAGE",
      percentage: rule.operatorServiceChargePct,
      amountMinor: operatorServiceChargeMinor,
      currencyCode: currency,
      ruleId: rule.id,
    });
  }

  // 4. PDI charge — a fixed platform margin on the inspection.
  let pdiCharge = 0n;
  if (rule.pdiChargeMinor) {
    pdiCharge = rule.pdiChargeMinor;
    push({
      component: "PDI_CHARGE",
      feeBase: "PDI_TOTAL",
      baseAmountMinor: input.pdiTotalMinor,
      valueType: "FIXED",
      fixedAmountMinor: rule.pdiChargeMinor,
      amountMinor: rule.pdiChargeMinor,
      currencyCode: currency,
      ruleId: rule.id,
    });
  }

  // 5. Mobilisation charge — the platform's cut of the lowbed charge.
  let mobilisationCharge = 0n;
  if (rule.mobilisationChargePct) {
    mobilisationCharge = applyPctHalfUp(input.mobilisationMinor, rule.mobilisationChargePct);
    push({
      component: "MOBILISATION_CHARGE",
      feeBase: "MOBILISATION_TOTAL",
      baseAmountMinor: input.mobilisationMinor,
      valueType: "PERCENTAGE",
      percentage: rule.mobilisationChargePct,
      amountMinor: mobilisationCharge,
      currencyCode: currency,
      ruleId: rule.id,
    });
  }

  // 6. Mining premium — mining vertical only.
  let miningPremium = 0n;
  if (rule.miningPremiumPct && input.miningPremiumBaseMinor) {
    miningPremium = applyPctHalfUp(input.miningPremiumBaseMinor, rule.miningPremiumPct);
    push({
      component: "MINING_PREMIUM",
      feeBase: "MINING_PREMIUM_BASE",
      baseAmountMinor: input.miningPremiumBaseMinor,
      valueType: "PERCENTAGE",
      percentage: rule.miningPremiumPct,
      amountMinor: miningPremium,
      currencyCode: currency,
      ruleId: rule.id,
    });
  }

  // Platform fee = sum of platform revenue components, then clamp.
  let platformFee = supplierCommissionMinor + operatorServiceChargeMinor + pdiCharge + mobilisationCharge + miningPremium;

  if (rule.minPlatformFeeMinor !== null && platformFee < rule.minPlatformFeeMinor) {
    const adjustment = rule.minPlatformFeeMinor - platformFee;
    fees.push({
      component: "PLATFORM_MIN_FEE",
      feeBase: "SERVICE_SUBTOTAL",
      baseAmountMinor: subtotal,
      valueType: "FIXED",
      fixedAmountMinor: rule.minPlatformFeeMinor,
      amountMinor: adjustment,
      currencyCode: currency,
      ruleId: rule.id,
      note: "Raised to the configured minimum platform fee",
    });
    platformFee = rule.minPlatformFeeMinor;
  } else if (rule.maxPlatformFeeMinor !== null && platformFee > rule.maxPlatformFeeMinor) {
    const adjustment = platformFee - rule.maxPlatformFeeMinor;
    fees.push({
      component: "PLATFORM_MAX_FEE",
      feeBase: "SERVICE_SUBTOTAL",
      baseAmountMinor: subtotal,
      valueType: "FIXED",
      fixedAmountMinor: rule.maxPlatformFeeMinor,
      amountMinor: -adjustment,
      currencyCode: currency,
      ruleId: rule.id,
      note: "Capped at the configured maximum platform fee",
    });
    platformFee = rule.maxPlatformFeeMinor;
  }

  const customerTotalMinor = subtotal + customerFeeMinor;
  const supplierPayoutMinor =
    input.supplierPayoutBaseMinor > supplierCommissionMinor
      ? input.supplierPayoutBaseMinor - supplierCommissionMinor
      : 0n;

  return {
    subtotalMinor: subtotal,
    customerFeeMinor,
    customerTotalMinor,
    platformFeeMinor: platformFee,
    supplierPayoutMinor,
    operatorPayoutMinor: input.operatorPayoutBaseMinor,
    fees,
  };
}

// ===========================================================================
// Pricing-rule validation
// ===========================================================================

export interface PricingRuleValidationInput {
  currencyCode: string;
  effectiveFrom: Date | string;
  effectiveTo: Date | string | null;
  customerConvenienceFeePct?: number | null;
  supplierCommissionPct?: number | null;
  operatorServiceChargePct?: number | null;
  mobilisationChargePct?: number | null;
  miningPremiumPct?: number | null;
  pdiChargeMinor?: bigint | null;
  minPlatformFeeMinor?: bigint | null;
  maxPlatformFeeMinor?: bigint | null;
}

/** Validate a pricing rule. Returns human-readable issues (empty = valid). */
export function validatePricingRule(input: PricingRuleValidationInput): string[] {
  const issues: string[] = [];
  if (!input.currencyCode || !/^[A-Z]{3}$/.test(input.currencyCode)) {
    issues.push("Currency must be a three-letter ISO code");
  }
  const from = new Date(input.effectiveFrom).getTime();
  if (Number.isNaN(from)) issues.push("Effective start date is required");
  if (input.effectiveTo) {
    const to = new Date(input.effectiveTo).getTime();
    if (Number.isNaN(to)) issues.push("Effective end date is invalid");
    else if (!Number.isNaN(from) && to <= from) issues.push("Effective end date must be after the start date");
  }
  for (const [label, pct] of [
    ["Customer convenience fee", input.customerConvenienceFeePct],
    ["Supplier commission", input.supplierCommissionPct],
    ["Operator service charge", input.operatorServiceChargePct],
    ["Mobilisation charge", input.mobilisationChargePct],
    ["Mining premium", input.miningPremiumPct],
  ] as const) {
    if (pct === null || pct === undefined) continue;
    if (!Number.isInteger(pct)) issues.push(`${label} must be a whole percent`);
    else if (pct < 0 || pct > 100) issues.push(`${label} must be between 0 and 100`);
  }
  if (input.pdiChargeMinor !== null && input.pdiChargeMinor !== undefined && input.pdiChargeMinor < 0n) {
    issues.push("PDI charge cannot be negative");
  }
  if (
    input.minPlatformFeeMinor != null &&
    input.maxPlatformFeeMinor != null &&
    input.minPlatformFeeMinor > input.maxPlatformFeeMinor
  ) {
    issues.push("Minimum platform fee cannot exceed the maximum platform fee");
  }
  if (input.minPlatformFeeMinor != null && input.minPlatformFeeMinor < 0n) {
    issues.push("Minimum platform fee cannot be negative");
  }
  if (input.maxPlatformFeeMinor != null && input.maxPlatformFeeMinor < 0n) {
    issues.push("Maximum platform fee cannot be negative");
  }
  return issues;
}

// ===========================================================================
// Profitability
// ===========================================================================

/** Default minimum contribution margin in basis points (15.00%). */
export const DEFAULT_MIN_CONTRIBUTION_MARGIN_BP = 1500;

export const PROFITABILITY_STATUS_LABELS: Record<ProfitabilityStatus, string> = {
  CALCULATED: "Calculated",
  INCOMPLETE_INPUTS: "Incomplete inputs",
  BELOW_THRESHOLD: "Below threshold",
  APPROVED_EXCEPTION: "Approved exception",
  RECALCULATED: "Recalculated",
};

export interface ProfitabilityRevenue {
  customerFeeMinor: bigint;
  supplierCommissionMinor: bigint;
  operatorServiceFeeMinor: bigint;
  pdiRevenueMinor: bigint;
  mobilisationRevenueMinor: bigint;
  miningPremiumMinor: bigint;
  otherPlatformRevenueMinor: bigint;
}

export interface ProfitabilityCosts {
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

export interface ProfitabilityInput {
  grossBookingValueMinor: bigint;
  revenue: ProfitabilityRevenue;
  costs: ProfitabilityCosts;
  /** Names of inputs that could not be determined — forces INCOMPLETE_INPUTS. */
  missingInputs?: string[];
  /** Minimum contribution margin in basis points. */
  thresholdBp?: number;
  /** Set when an authorised manager approved a below-threshold booking. */
  approvedException?: boolean;
}

export interface ProfitabilityResult {
  platformRevenueMinor: bigint;
  directCostMinor: bigint;
  contributionMinor: bigint;
  contributionMarginBp: number;
  grossBookingValueMinor: bigint;
  status: ProfitabilityStatus;
  missingInputs: string[];
  thresholdBp: number;
}

/**
 * Contribution = platform revenue − direct costs.
 *
 * IMPORTANT: `revenue` must contain *platform* revenue only. Machine/operator/
 * lowbed/technician payouts are costs, never revenue — money the platform holds
 * for a supplier is a liability, not income.
 *
 * If any expected input is missing the result is INCOMPLETE_INPUTS and the
 * missing names are returned; an unknown cost is never silently treated as zero.
 */
export function computeProfitability(input: ProfitabilityInput): ProfitabilityResult {
  const revenue = input.revenue;
  const costs = input.costs;
  const missingInputs = [...(input.missingInputs ?? [])];
  const thresholdBp = input.thresholdBp ?? DEFAULT_MIN_CONTRIBUTION_MARGIN_BP;

  const platformRevenueMinor =
    revenue.customerFeeMinor +
    revenue.supplierCommissionMinor +
    revenue.operatorServiceFeeMinor +
    revenue.pdiRevenueMinor +
    revenue.mobilisationRevenueMinor +
    revenue.miningPremiumMinor +
    revenue.otherPlatformRevenueMinor;

  const directCostMinor =
    costs.supplierPayoutMinor +
    costs.operatorPayoutMinor +
    costs.lowbedPayoutMinor +
    costs.pdiTechnicianCostMinor +
    costs.paymentGatewayCostMinor +
    costs.notificationCostMinor +
    costs.insuranceCostMinor +
    costs.breakdownReserveMinor +
    costs.refundExposureMinor +
    costs.otherDirectCostMinor;

  const contributionMinor = platformRevenueMinor - directCostMinor;
  const gross = input.grossBookingValueMinor;
  const contributionMarginBp = gross > 0n ? Number((contributionMinor * 10000n) / gross) : 0;

  let status: ProfitabilityStatus;
  if (missingInputs.length > 0) status = "INCOMPLETE_INPUTS";
  else if (input.approvedException) status = "APPROVED_EXCEPTION";
  else if (contributionMarginBp < thresholdBp) status = "BELOW_THRESHOLD";
  else status = "CALCULATED";

  return {
    platformRevenueMinor,
    directCostMinor,
    contributionMinor,
    contributionMarginBp,
    grossBookingValueMinor: gross,
    status,
    missingInputs,
    thresholdBp,
  };
}

// ===========================================================================
// Metric definitions (every admin overview number carries its definition)
// ===========================================================================

export interface FinanceMetricDefinition {
  key: string;
  label: string;
  definition: string;
  /** actual = derived from settled records; estimated = forecast/derived. */
  nature: "ACTUAL" | "ESTIMATE" | "LIABILITY" | "HELD";
}

export const FINANCE_OVERVIEW_METRICS: FinanceMetricDefinition[] = [
  { key: "grossBookingValueMinor", label: "Gross booking value", definition: "Sum of customer totals on active bookings in range", nature: "ACTUAL" },
  { key: "platformRevenueMinor", label: "Platform revenue", definition: "Sum of platform fees (commission + service fees + PDI + mobilisation + mining premium)", nature: "ACTUAL" },
  { key: "customerFeeMinor", label: "Customer fees", definition: "Convenience fees charged to customers", nature: "ACTUAL" },
  { key: "supplierCommissionMinor", label: "Supplier commissions", definition: "Platform margin on machine supplier payouts", nature: "ACTUAL" },
  { key: "operatorServiceFeeMinor", label: "Operator service fees", definition: "Platform margin on operator payouts", nature: "ACTUAL" },
  { key: "pdiRevenueMinor", label: "PDI revenue", definition: "Platform margin on pre-delivery inspections", nature: "ACTUAL" },
  { key: "mobilisationRevenueMinor", label: "Mobilisation revenue", definition: "Platform margin on mobilisation/lowbed charges", nature: "ACTUAL" },
  { key: "miningPremiumMinor", label: "Mining premium revenue", definition: "Mining-vertical premium revenue", nature: "ACTUAL" },
  { key: "providerLiabilitiesMinor", label: "Supplier & provider liabilities", definition: "Payouts owed to suppliers, operators, lowbed providers and technicians — held, not revenue", nature: "LIABILITY" },
  { key: "directCostMinor", label: "Direct costs", definition: "Allocated direct booking costs (payouts, gateway fees, insurance, reserves, refund exposure)", nature: "ACTUAL" },
  { key: "contributionMinor", label: "Contribution", definition: "Platform revenue − direct costs", nature: "ACTUAL" },
  { key: "refundsMinor", label: "Refunds", definition: "Refunds processed or pending in range", nature: "ACTUAL" },
  { key: "chargebacksMinor", label: "Chargebacks", definition: "Gateway reversals / chargebacks raised", nature: "ACTUAL" },
  { key: "openDisputesMinor", label: "Outstanding disputes", definition: "Value of bookings with an open dispute", nature: "LIABILITY" },
  { key: "reconciliationSuspenseMinor", label: "Reconciliation suspense", definition: "Unmatched value sitting in the reconciliation suspense account", nature: "ACTUAL" },
  { key: "cashCollectedMinor", label: "Cash collected", definition: "Payments confirmed received (gateway/settled)", nature: "ACTUAL" },
  { key: "customerFundsHeldMinor", label: "Customer funds held", definition: "Money received but not yet settled out — held for customers/suppliers, not available working capital", nature: "HELD" },
  { key: "availableWorkingCapitalEstimateMinor", label: "Available working capital (estimate)", definition: "Estimate of platform-owned funds after provider liabilities and refund reserves — an estimate, not verified cash", nature: "ESTIMATE" },
];
