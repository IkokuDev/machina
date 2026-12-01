/**
 * Controlled-pilot tooling — pure core (Workstream K, brief Phase 8).
 *
 * Everything here is side-effect free so the pilot rules and the scorecard
 * arithmetic can be unit-tested without a database. The service layer reads the
 * rows and calls into these functions; the control decision is a pure function
 * of the (config, live counts) pair, which keeps the enforcement auditable.
 */

/** Bookings in these statuses are "done" and do not count against the cap. */
export const TERMINAL_BOOKING_STATUSES = [
  "COMPLETED",
  "CANCELLED",
  "DECLINED",
  "EXPIRED",
  "REFUNDED",
] as const;

export type TerminalBookingStatus = (typeof TERMINAL_BOOKING_STATUSES)[number];

/** The pilot config as the control logic sees it (a missing row degrades to this). */
export interface PilotConfigView {
  /** Maximum non-terminal bookings allowed at once; null = unlimited. */
  concurrentBookingCap: number | null;
  /** Every booking's supplier must be VERIFIED before a booking is made. */
  requireVerifiedSupplier: boolean;
  /** Bookings at or above this total (minor units) have PDI forced; null = never. */
  pdiRequiredAboveMinor: bigint | null;
}

/** The value the controls use when no `pilot_config` row exists. */
export function defaultPilotConfig(): PilotConfigView {
  return { concurrentBookingCap: null, requireVerifiedSupplier: true, pdiRequiredAboveMinor: null };
}

export interface BookingControlInput {
  /** Non-terminal bookings currently on the platform. */
  activeBookingCount: number;
  /** The machine owner's verification status (e.g. "VERIFIED"). */
  supplierStatus: string;
  /** The booking's customer total, in minor units. */
  bookingTotalMinor: bigint;
}

export interface BookingControlDecision {
  allowed: boolean;
  /** Present when `allowed` is false — a human-readable reason. */
  reason?: string;
  /** The control that produced the decision (for audit / intervention logging). */
  control: "concurrent_cap" | "supplier_verification" | "pdi" | "none";
  /** True when the booking's value forces a pre-delivery inspection. */
  pdiRequired: boolean;
}

/**
 * Evaluate the arm-time controls for a booking about to be created. Pure: the
 * caller supplies the live counts. Order matters — the hard blocks (cap,
 * unverified supplier) are reported before the advisory PDI flag.
 */
export function evaluateBookingControls(config: PilotConfigView, input: BookingControlInput): BookingControlDecision {
  if (config.concurrentBookingCap !== null && input.activeBookingCount >= config.concurrentBookingCap) {
    return {
      allowed: false,
      reason: `The pilot is capped at ${config.concurrentBookingCap} concurrent bookings; ${input.activeBookingCount} are already live.`,
      control: "concurrent_cap",
      pdiRequired: false,
    };
  }

  if (config.requireVerifiedSupplier && input.supplierStatus !== "VERIFIED") {
    return {
      allowed: false,
      reason: `The pilot requires every supplier to be manually verified; this machine's supplier is ${input.supplierStatus}.`,
      control: "supplier_verification",
      pdiRequired: false,
    };
  }

  const pdiRequired =
    config.pdiRequiredAboveMinor !== null && input.bookingTotalMinor >= config.pdiRequiredAboveMinor;

  return { allowed: true, control: pdiRequired ? "pdi" : "none", pdiRequired };
}

// --- Scorecard ------------------------------------------------------------

export interface PilotTarget {
  key: string;
  label: string;
  target: number;
  unit: "count" | "pct";
  comparator: "gte" | "lte";
}

/** The MVP acceptance targets the exit gate is measured against (brief §14). */
export const PILOT_TARGETS: PilotTarget[] = [
  { key: "verified_machines", label: "Verified machines", target: 20, unit: "count", comparator: "gte" },
  { key: "verified_operators", label: "Verified operators", target: 10, unit: "count", comparator: "gte" },
  { key: "verified_lowbed_providers", label: "Lowbed providers", target: 5, unit: "count", comparator: "gte" },
  { key: "verified_pdi_technicians", label: "PDI technicians", target: 3, unit: "count", comparator: "gte" },
  { key: "completed_bookings", label: "Completed pilot bookings", target: 10, unit: "count", comparator: "gte" },
  { key: "response_within_15min_pct", label: "Requests answered < 15 min", target: 90, unit: "pct", comparator: "gte" },
  { key: "dispatch_on_time_pct", label: "Dispatches meeting mobilisation window", target: 80, unit: "pct", comparator: "gte" },
  { key: "auditable_bookings_pct", label: "Bookings with auditable invoice + history + payout", target: 100, unit: "pct", comparator: "gte" },
  { key: "unapproved_releases", label: "Funds released without milestone / approval", target: 0, unit: "count", comparator: "lte" },
];

export interface ScorecardItem extends PilotTarget {
  /** The measured value; null when the target is not yet measurable. */
  actual: number | null;
  met: boolean;
}

export interface Scorecard {
  items: ScorecardItem[];
  met: number;
  total: number;
  /** True only when every measurable target is met. */
  allMet: boolean;
  generatedAt: Date;
}

function meets(target: PilotTarget, actual: number): boolean {
  return target.comparator === "gte" ? actual >= target.target : actual <= target.target;
}

/** Compare measured actuals against the §14 targets. Pure. */
export function evaluateScorecard(
  targets: PilotTarget[],
  actuals: Record<string, number | null>,
  generatedAt: Date = new Date(),
): Scorecard {
  const items: ScorecardItem[] = targets.map((target) => {
    const actual = actuals[target.key] ?? null;
    return { ...target, actual, met: actual !== null && meets(target, actual) };
  });
  const met = items.filter((i) => i.met).length;
  return { items, met, total: items.length, allMet: met === items.length, generatedAt };
}
