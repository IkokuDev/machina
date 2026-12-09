/**
 * Mining operating vertical — shared contracts and pure business rules.
 *
 * Mining is an *expandable operating vertical* on the same Groundline platform,
 * not a separate application. This module holds the vertical's vocabulary
 * (constants, labels, unit types) and the rules that can be evaluated without
 * touching the database, so both the API service layer and the web order
 * builder agree on exactly the same definitions.
 *
 * Nothing here is construction-specific and nothing here changes construction
 * behaviour: construction simply defaults to the `CONSTRUCTION` vertical and is
 * unaffected by these helpers.
 *
 * Money is never handled here — only units, hours, eligibility and gates. All
 * monetary arithmetic lives in the pricing engine (integer minor units).
 */

// ---------------------------------------------------------------------------
// Operating vertical
// ---------------------------------------------------------------------------

export const OPERATING_VERTICALS = ["CONSTRUCTION", "MINING"] as const;
export type OperatingVertical = (typeof OPERATING_VERTICALS)[number];

export const OPERATING_VERTICAL_LABELS: Record<OperatingVertical, string> = {
  CONSTRUCTION: "Construction & heavy-machinery mobilisation",
  MINING: "Mining equipment mobilisation & project operations",
};

// ---------------------------------------------------------------------------
// Pricing basis
// ---------------------------------------------------------------------------

/**
 * Every mining booking records an explicit pricing basis. The basis is never
 * inferred from free text — output-linked pricing must be chosen deliberately
 * and never forced into a construction flow.
 */
export const MINING_PRICING_BASES = [
  "HOURLY",
  "DAILY",
  "PER_SHIFT",
  "WEEKLY",
  "PROJECT",
  "STANDBY",
  "OUTPUT_LINKED",
] as const;
export type MiningPricingBasis = (typeof MINING_PRICING_BASES)[number];

export const MINING_PRICING_BASIS_LABELS: Record<MiningPricingBasis, string> = {
  HOURLY: "Hourly",
  DAILY: "Daily",
  PER_SHIFT: "Per shift",
  WEEKLY: "Weekly",
  PROJECT: "Project / fixed mobilisation package",
  STANDBY: "Standby",
  OUTPUT_LINKED: "Output-linked (per production unit)",
};

/** Whether a basis requires a production unit + output rate to be quotable. */
export function basisRequiresProductionUnit(basis: MiningPricingBasis): boolean {
  return basis === "OUTPUT_LINKED";
}

/** The natural quantity unit a basis is priced in, for labels and validation. */
export const MINING_PRICING_BASIS_UNIT: Record<MiningPricingBasis, string> = {
  HOURLY: "hour",
  DAILY: "day",
  PER_SHIFT: "shift",
  WEEKLY: "week",
  PROJECT: "package",
  STANDBY: "hour",
  OUTPUT_LINKED: "unit",
};

// ---------------------------------------------------------------------------
// Production units & requirement taxonomy
// ---------------------------------------------------------------------------

export const PRODUCTION_UNITS = [
  "TONNES",
  "CUBIC_METRES",
  "METRES_DRILLED",
  "LOADS",
  "CYCLES",
] as const;
export type ProductionUnit = (typeof PRODUCTION_UNITS)[number];

export const PRODUCTION_UNIT_LABELS: Record<ProductionUnit, string> = {
  TONNES: "tonnes",
  CUBIC_METRES: "m³",
  METRES_DRILLED: "metres drilled",
  LOADS: "loads",
  CYCLES: "cycles",
};

export const MINING_REQUIREMENT_TYPES = [
  "INDUCTION",
  "SAFETY_CERTIFICATE",
  "MEDICAL_FITNESS",
  "EQUIPMENT_PERMIT",
  "OPERATOR_EXPERIENCE",
  "PPE",
  "INSURANCE",
  "DOCUMENTATION",
] as const;
export type MiningRequirementType = (typeof MINING_REQUIREMENT_TYPES)[number];

export const MINING_REQUIREMENT_STATUSES = ["PENDING", "VERIFIED", "REJECTED", "EXPIRED"] as const;
export type MiningRequirementStatus = (typeof MINING_REQUIREMENT_STATUSES)[number];

export const MINING_PROJECT_STATUSES = ["PLANNED", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"] as const;
export type MiningProjectStatus = (typeof MINING_PROJECT_STATUSES)[number];

export const MINE_SITE_OWNERSHIPS = ["CUSTOMER_OWNED", "SUPPLIER_OWNED", "THIRD_PARTY"] as const;
export type MineSiteOwnership = (typeof MINE_SITE_OWNERSHIPS)[number];

export const DOWNTIME_TYPES = ["PLANNED", "UNPLANNED"] as const;
export type DowntimeType = (typeof DOWNTIME_TYPES)[number];

export const DOWNTIME_STATUSES = ["REPORTED", "ACKNOWLEDGED", "IN_PROGRESS", "RESOLVED", "DISPUTED"] as const;
export type DowntimeStatus = (typeof DOWNTIME_STATUSES)[number];

export const MINING_CHANGE_ORDER_STATUSES = [
  "DRAFT",
  "AWAITING_CUSTOMER",
  "AWAITING_OPERATIONS",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
] as const;
export type MiningChangeOrderStatus = (typeof MINING_CHANGE_ORDER_STATUSES)[number];

/**
 * Platform-recorded operational events for a mining booking. Phone and WhatsApp
 * may still be used in the field, but every meaningful outcome is recorded back
 * here so Groundline stays the source of truth.
 */
export const MINING_EVENT_TYPES = [
  "DISPATCH_CONFIRMED",
  "ARRIVED_MOBILISATION_ORIGIN",
  "ARRIVED_MINE_SITE",
  "SITE_INDUCTION_COMPLETED",
  "MACHINE_ACCEPTED_ON_SITE",
  "SHIFT_START",
  "SHIFT_END",
  "CHECK_IN_FAILED",
  "BREAKDOWN_REPORTED",
  "BREAKDOWN_ACKNOWLEDGED",
  "RECOVERY_DISPATCHED",
  "REPLACEMENT_REQUESTED",
  "WORK_RESUMED",
  "EXTENSION_REQUESTED",
  "DEMOBILISATION_STARTED",
  "DEMOBILISATION_COMPLETED",
  "BOOKING_COMPLETED",
] as const;
export type MiningEventType = (typeof MINING_EVENT_TYPES)[number];

export const MINING_EVENT_LABELS: Record<MiningEventType, string> = {
  DISPATCH_CONFIRMED: "Dispatch confirmed",
  ARRIVED_MOBILISATION_ORIGIN: "Arrived at mobilisation origin",
  ARRIVED_MINE_SITE: "Arrived at mine site",
  SITE_INDUCTION_COMPLETED: "Site induction completed",
  MACHINE_ACCEPTED_ON_SITE: "Machine accepted on site",
  SHIFT_START: "Shift start",
  SHIFT_END: "Shift end",
  CHECK_IN_FAILED: "Check-in failed",
  BREAKDOWN_REPORTED: "Breakdown reported",
  BREAKDOWN_ACKNOWLEDGED: "Breakdown acknowledged",
  RECOVERY_DISPATCHED: "Recovery / technician dispatched",
  REPLACEMENT_REQUESTED: "Replacement equipment requested",
  WORK_RESUMED: "Work resumed",
  EXTENSION_REQUESTED: "Extension requested",
  DEMOBILISATION_STARTED: "Demobilisation started",
  DEMOBILISATION_COMPLETED: "Demobilisation completed",
  BOOKING_COMPLETED: "Booking completed",
};

// ---------------------------------------------------------------------------
// Mining equipment categories & capability keys
// ---------------------------------------------------------------------------

/**
 * Mining-relevant equipment categories. These map onto the existing catalogue's
 * `MachineCategory` codes where a code already exists (EXCAVATOR, BULLDOZER,
 * WHEEL_LOADER, MOTOR_GRADER, ROLLER, DUMP_TRUCK) and add mining-only categories
 * (crushers, screens, drill rigs, bowsers, generators, service trucks). A
 * machine's *vertical eligibility* — not its category — decides whether it is
 * offered for mining, so construction listings are untouched.
 */
export const MINING_EQUIPMENT_CATEGORIES = [
  "EXCAVATOR",
  "BULLDOZER",
  "WHEEL_LOADER",
  "MOTOR_GRADER",
  "ARTICULATED_DUMP_TRUCK",
  "RIGID_DUMP_TRUCK",
  "DUMP_TRUCK",
  "CRUSHER",
  "SCREEN",
  "DRILL_RIG",
  "WATER_BOWSER",
  "GENERATOR",
  "ROLLER",
  "SERVICE_TRUCK",
  "SUPPORT_EQUIPMENT",
] as const;
export type MiningEquipmentCategory = (typeof MINING_EQUIPMENT_CATEGORIES)[number];

/**
 * Structured capability keys used to match a machine to a mining requirement.
 * Values are stored as numbers with an explicit unit — never an ambiguous
 * "capacity" without a unit.
 */
export const MINING_CAPABILITY_KEYS = [
  "RATED_OPERATING_WEIGHT",
  "ENGINE_POWER",
  "BUCKET_TYPE",
  "BUCKET_CAPACITY",
  "PAYLOAD_CAPACITY",
  "DUMP_HEIGHT",
  "REACH_DEPTH",
  "GROUND_CLEARANCE",
  "DRILL_DIAMETER",
  "DRILL_DEPTH",
  "CRUSHER_THROUGHPUT",
  "GENERATOR_OUTPUT",
  "TERRAIN_CAPABILITY",
  "WET_DRY_SUITABILITY",
] as const;
export type MiningCapabilityKey = (typeof MINING_CAPABILITY_KEYS)[number];

/** Canonical unit for each capability key, so a value is never unitless. */
export const MINING_CAPABILITY_UNIT: Record<MiningCapabilityKey, string> = {
  RATED_OPERATING_WEIGHT: "t",
  ENGINE_POWER: "kW",
  BUCKET_TYPE: "type",
  BUCKET_CAPACITY: "m³",
  PAYLOAD_CAPACITY: "t",
  DUMP_HEIGHT: "mm",
  REACH_DEPTH: "mm",
  GROUND_CLEARANCE: "mm",
  DRILL_DIAMETER: "mm",
  DRILL_DEPTH: "m",
  CRUSHER_THROUGHPUT: "t/h",
  GENERATOR_OUTPUT: "kVA",
  TERRAIN_CAPABILITY: "class",
  WET_DRY_SUITABILITY: "class",
};

// ---------------------------------------------------------------------------
// Shift arithmetic (pure)
// ---------------------------------------------------------------------------

/** Parse a "HH:MM" clock into minutes-since-midnight. Throws on invalid input. */
export function parseClockMinutes(hhmm: string): number {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) throw new Error(`Invalid shift clock time: ${hhmm}`);
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Scheduled hours for a shift window. Handles overnight shifts (an end time
 * earlier than the start time rolls past midnight) and subtracts the break.
 * Never returns a negative value.
 */
export function scheduledShiftHours(startTime: string, endTime: string, breakMinutes: number): number {
  const start = parseClockMinutes(startTime);
  let end = parseClockMinutes(endTime);
  if (end <= start) end += 24 * 60; // overnight shift
  const minutes = end - start - Math.max(0, breakMinutes);
  return Math.max(0, minutes) / 60;
}

// ---------------------------------------------------------------------------
// Operator eligibility (pure)
// ---------------------------------------------------------------------------

export interface OperatorEligibilityInput {
  /** Machine classes the request requires (by class id). */
  requiredMachineClassIds: string[];
  /** Machine classes the operator is qualified on. */
  operatorMachineClassIds: string[];
  /** Minimum years of experience the request demands. */
  requiredExperienceYears?: number | null;
  operatorExperienceYears?: number | null;
  /** Experience specifically on mine sites. */
  operatorMiningExperienceYears?: number | null;
  /** Site types the request requires (e.g. OPEN_PIT, QUARRY, UNDERGROUND). */
  requiredSiteTypes?: string[];
  operatorSiteTypes?: string[];
  /** Whether the site requires an operator willing to work remotely. */
  requiresRemoteSite?: boolean;
  operatorRemoteSiteAvailable?: boolean;
  /** Whether the site's induction has already been verified for this operator. */
  inductionVerified?: boolean;
  /** Whether an induction is required by the site at all. */
  inductionRequired?: boolean;
}

export interface EligibilityResult {
  eligible: boolean;
  /** Human-readable reasons the operator cannot be selected. */
  blockers: string[];
  /** Human-readable strengths, safe to show the customer (no private data). */
  highlights: string[];
}

/**
 * Evaluate whether an operator may be offered for a mining request. Pure: the
 * caller supplies the already-fetched operator facts, so this can be unit
 * tested and reused by the directory filter. Only approved, non-sensitive facts
 * are surfaced in `highlights`.
 */
export function evaluateOperatorEligibility(input: OperatorEligibilityInput): EligibilityResult {
  const blockers: string[] = [];
  const highlights: string[] = [];

  const requiredClasses = input.requiredMachineClassIds ?? [];
  const heldClasses = new Set(input.operatorMachineClassIds ?? []);
  const missingClasses = requiredClasses.filter((c) => !heldClasses.has(c));
  if (missingClasses.length > 0) {
    blockers.push(`Not qualified on ${missingClasses.length} required machine class(es)`);
  } else if (requiredClasses.length > 0) {
    highlights.push(`Qualified on all ${requiredClasses.length} required machine class(es)`);
  }

  const requiredYears = input.requiredExperienceYears ?? 0;
  const years = input.operatorExperienceYears ?? 0;
  if (requiredYears > 0 && years < requiredYears) {
    blockers.push(`Requires ${requiredYears}+ years experience (has ${years})`);
  } else if (requiredYears > 0) {
    highlights.push(`${years} years of operating experience`);
  }

  const requiredSiteTypes = input.requiredSiteTypes ?? [];
  if (requiredSiteTypes.length > 0) {
    const held = new Set(input.operatorSiteTypes ?? []);
    const missing = requiredSiteTypes.filter((s) => !held.has(s));
    if (missing.length > 0) {
      blockers.push(`No recorded experience on: ${missing.join(", ").toLowerCase()}`);
    } else {
      highlights.push(`Mine-site experience: ${requiredSiteTypes.join(", ").toLowerCase()}`);
    }
  }

  if (input.requiresRemoteSite && !input.operatorRemoteSiteAvailable) {
    blockers.push("Not available for remote-site deployment");
  } else if (input.requiresRemoteSite && input.operatorRemoteSiteAvailable) {
    highlights.push("Available for remote-site deployment");
  }

  if (input.inductionRequired && !input.inductionVerified) {
    blockers.push("Site induction not yet verified");
  } else if (input.inductionRequired && input.inductionVerified) {
    highlights.push("Site induction verified");
  }

  if ((input.operatorMiningExperienceYears ?? 0) > 0) {
    highlights.push(`${input.operatorMiningExperienceYears} years mining-site experience`);
  }

  return { eligible: blockers.length === 0, blockers, highlights };
}

// ---------------------------------------------------------------------------
// Compliance gate (pure)
// ---------------------------------------------------------------------------

export interface ComplianceItem {
  type: MiningRequirementType | string;
  title: string;
  mandatory: boolean;
  status: MiningRequirementStatus;
  expiresAt?: Date | null;
}

export interface ComplianceGateResult {
  cleared: boolean;
  blockers: string[];
}

/**
 * A provider or machine may not appear eligible for a site when a mandatory
 * requirement is missing, pending, rejected or expired. Expiry is evaluated
 * against `now` so a stale certificate is never treated as valid.
 */
export function evaluateComplianceGate(items: ComplianceItem[], now: Date = new Date()): ComplianceGateResult {
  const blockers: string[] = [];
  for (const item of items) {
    if (!item.mandatory) continue;
    if (item.status === "REJECTED") {
      blockers.push(`${item.title} was rejected`);
      continue;
    }
    if (item.status === "PENDING") {
      blockers.push(`${item.title} is awaiting verification`);
      continue;
    }
    if (item.expiresAt && item.expiresAt.getTime() <= now.getTime()) {
      blockers.push(`${item.title} has expired`);
      continue;
    }
    if (item.status === "EXPIRED") {
      blockers.push(`${item.title} has expired`);
    }
  }
  return { cleared: blockers.length === 0, blockers };
}

// ---------------------------------------------------------------------------
// Production & downtime metrics (pure)
// ---------------------------------------------------------------------------

/**
 * A production record must carry a positive quantity *and* an explicit unit.
 * Output-linked pricing and production reporting both depend on this, so a
 * bare number is never accepted.
 */
export function validateProductionQuantity(input: { quantity: unknown; unit?: unknown }): { ok: boolean; error?: string } {
  const qty = Number(input.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, error: "Production quantity must be a positive number" };
  }
  if (typeof input.unit !== "string" || !(PRODUCTION_UNITS as readonly string[]).includes(input.unit)) {
    return { ok: false, error: `A production unit is required (one of: ${PRODUCTION_UNITS.join(", ")})` };
  }
  return { ok: true };
}

/** Downtime duration in whole minutes between two instants; 0 if not ended. */
export function downtimeMinutes(startedAt: Date, endedAt?: Date | null): number {
  if (!endedAt) return 0;
  return Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 60_000));
}

/**
 * Utilisation as a percentage of a machine's available hours. Returns 0 when
 * there are no available hours, rather than dividing by zero.
 */
export function computeUtilisation(operatingHours: number, availableHours: number): number {
  if (availableHours <= 0) return 0;
  return Math.max(0, Math.min(100, (operatingHours / availableHours) * 100));
}

// ---------------------------------------------------------------------------
// Change-order helpers
// ---------------------------------------------------------------------------

/**
 * A change to an approved booking is material when it alters dates, shifts,
 * machines or rates — those must be routed through a change order rather than
 * silently applied. Cosmetic/notes-only edits are not material.
 */
export const MATERIAL_CHANGE_FIELDS = [
  "startAt",
  "endAt",
  "shiftsPerDay",
  "shiftTemplateId",
  "pricingBasis",
  "quantity",
  "baseRateMinor",
  "machineCount",
  "machineIds",
  "standbyHours",
] as const;

export function isMaterialChange(changedFields: readonly string[]): boolean {
  return changedFields.some((f) => (MATERIAL_CHANGE_FIELDS as readonly string[]).includes(f));
}
