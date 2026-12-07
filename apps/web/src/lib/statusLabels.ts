/**
 * Presentation-only status label/tone helper.
 *
 * This layer maps raw enum values from the API to readable human labels and a
 * semantic tone (success / warning / danger / info / neutral). It does NOT
 * change the raw enum values or the booking state machine — it is purely
 * presentational, per §8 of the Stitch integration specification.
 */

export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral";

export interface StatusLabel {
  label: string;
  tone: StatusTone;
}

// --- Booking status --------------------------------------------------------

const BOOKING_LABELS: Record<string, StatusLabel> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  QUOTED: { label: "Quoted", tone: "info" },
  PENDING_CONFIRMATION: { label: "Pending confirmation", tone: "warning" },
  AWAITING_PAYMENT: { label: "Awaiting payment", tone: "warning" },
  PAID: { label: "Paid", tone: "success" },
  PDI_PENDING: { label: "Inspection pending", tone: "warning" },
  DISPATCH_READY: { label: "Dispatch ready", tone: "info" },
  IN_TRANSIT: { label: "In transit", tone: "info" },
  DELIVERED: { label: "Delivered", tone: "success" },
  ACTIVE: { label: "Active", tone: "success" },
  COMPLETION_PENDING: { label: "Completion pending", tone: "warning" },
  COMPLETED: { label: "Completed", tone: "success" },
  EXPIRED: { label: "Expired", tone: "neutral" },
  DECLINED: { label: "Declined", tone: "danger" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
  PDI_FAILED: { label: "Inspection failed", tone: "danger" },
  SWAP_REQUIRED: { label: "Swap required", tone: "warning" },
  BREAKDOWN: { label: "Breakdown", tone: "danger" },
  DISPUTED: { label: "Disputed", tone: "danger" },
  REFUNDED: { label: "Refunded", tone: "neutral" },
};

// --- Quote status ----------------------------------------------------------

const QUOTE_LABELS: Record<string, StatusLabel> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  QUOTED: { label: "Quoted", tone: "info" },
  HOLD_CREATED: { label: "On hold", tone: "warning" },
  CONVERTED: { label: "Converted to booking", tone: "success" },
  EXPIRED: { label: "Expired", tone: "neutral" },
  ABANDONED: { label: "Abandoned", tone: "neutral" },
};

// --- Payment status --------------------------------------------------------

const PAYMENT_LABELS: Record<string, StatusLabel> = {
  INITIATED: { label: "Initiated", tone: "info" },
  REQUIRES_ACTION: { label: "Action required", tone: "warning" },
  AUTHORISED: { label: "Authorised", tone: "info" },
  CAPTURED: { label: "Captured", tone: "success" },
  HELD: { label: "Held in escrow", tone: "warning" },
  PARTIALLY_RELEASED: { label: "Partially released", tone: "info" },
  RELEASED: { label: "Released", tone: "success" },
  FAILED: { label: "Failed", tone: "danger" },
  CANCEL_PENDING: { label: "Cancellation pending", tone: "warning" },
  REFUND_PENDING: { label: "Refund pending", tone: "warning" },
  REFUNDED: { label: "Refunded", tone: "neutral" },
  RECONCILIATION_REQUIRED: { label: "Reconciliation required", tone: "danger" },
};

// --- Verification / document / listing status -----------------------------

const VERIFICATION_LABELS: Record<string, StatusLabel> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  PENDING_VERIFICATION: { label: "Pending verification", tone: "warning" },
  VERIFIED: { label: "Verified", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
  SUSPENDED: { label: "Suspended", tone: "danger" },
};

const DOCUMENT_LABELS: Record<string, StatusLabel> = {
  PENDING: { label: "Pending review", tone: "warning" },
  APPROVED: { label: "Approved", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
  EXPIRED: { label: "Expired", tone: "neutral" },
};

const MACHINE_LABELS: Record<string, StatusLabel> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  PENDING_VERIFICATION: { label: "Pending verification", tone: "warning" },
  PUBLISHED: { label: "Published", tone: "success" },
  SUSPENDED: { label: "Suspended", tone: "danger" },
  RETIRED: { label: "Retired", tone: "neutral" },
};

// --- PDI status ------------------------------------------------------------

const PDI_LABELS: Record<string, StatusLabel> = {
  NOT_REQUIRED: { label: "Not required", tone: "neutral" },
  SCHEDULED: { label: "Scheduled", tone: "warning" },
  IN_PROGRESS: { label: "In progress", tone: "info" },
  PASSED: { label: "Passed", tone: "success" },
  FAILED: { label: "Failed", tone: "danger" },
  WAIVED: { label: "Waived", tone: "neutral" },
};

// --- Participant status ----------------------------------------------------

const PARTICIPANT_LABELS: Record<string, StatusLabel> = {
  PENDING: { label: "Pending", tone: "neutral" },
  NOTIFIED: { label: "Notified", tone: "info" },
  CONFIRMED: { label: "Confirmed", tone: "success" },
  DECLINED: { label: "Declined", tone: "danger" },
  TIMEOUT: { label: "Timed out", tone: "warning" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

// --- Milestone status ------------------------------------------------------

const MILESTONE_LABELS: Record<string, StatusLabel> = {
  PENDING: { label: "Pending", tone: "neutral" },
  IN_PROGRESS: { label: "In progress", tone: "info" },
  COMPLETED: { label: "Completed", tone: "success" },
  SKIPPED: { label: "Skipped", tone: "neutral" },
  FAILED: { label: "Failed", tone: "danger" },
};

// --- Payout status ---------------------------------------------------------

const PAYOUT_LABELS: Record<string, StatusLabel> = {
  PENDING: { label: "Pending", tone: "warning" },
  APPROVED: { label: "Approved", tone: "info" },
  PAID: { label: "Paid", tone: "success" },
  FAILED: { label: "Failed", tone: "danger" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

// --- Operator availability -------------------------------------------------

const AVAILABILITY_LABELS: Record<string, StatusLabel> = {
  AVAILABLE: { label: "Available", tone: "success" },
  BUSY: { label: "Busy", tone: "warning" },
  UNAVAILABLE: { label: "Unavailable", tone: "danger" },
};

// --- Check-in status -------------------------------------------------------

const CHECKIN_LABELS: Record<string, StatusLabel> = {
  ACTIVE_WORK: { label: "Active work", tone: "success" },
  CLIENT_STANDBY: { label: "Client standby", tone: "warning" },
  MACHINE_BREAKDOWN: { label: "Machine breakdown", tone: "danger" },
};

// --- Dispatch milestone labels --------------------------------------------

const DISPATCH_MILESTONE_LABELS: Record<string, string> = {
  BOOKING_CONFIRMED: "Booking confirmed",
  PDI_SCHEDULED: "PDI scheduled",
  PDI_PASSED: "PDI passed",
  YARD_RELEASE: "Yard release",
  LOWBED_ASSIGNED: "Lowbed assigned",
  LOADING_STARTED: "Loading started",
  MACHINE_DEPARTED: "Machine departed",
  MACHINE_ARRIVED: "Machine arrived",
  MACHINE_UNLOADED: "Machine unloaded",
  OPERATOR_ARRIVED: "Operator arrived",
  HANDOVER_ACCEPTED: "Handover accepted",
  RENTAL_ACTIVE: "Rental active",
};

// --- Participant type labels ----------------------------------------------

const PARTICIPANT_TYPE_LABELS: Record<string, string> = {
  SUPPLIER: "Supplier",
  OPERATOR: "Operator",
  LOWBED: "Lowbed provider",
  TECHNICIAN: "Technician",
};

// --- Payout payee type labels ---------------------------------------------

const PAYEE_TYPE_LABELS: Record<string, string> = {
  SUPPLIER: "Supplier",
  OPERATOR: "Operator",
  LOWBED: "Lowbed provider",
  TECHNICIAN: "Technician",
  PLATFORM: "Platform",
};

// --- Generic fallback ------------------------------------------------------

const FALLBACK: StatusLabel = { label: "", tone: "neutral" };

/** Look up a label + tone for a raw status value within a known category. */
function lookup(
  raw: string,
  table: Record<string, StatusLabel>,
): StatusLabel {
  return table[raw] ?? { label: raw.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()), tone: "neutral" };
}

export const statusLabel = {
  booking: (raw: string) => lookup(raw, BOOKING_LABELS),
  quote: (raw: string) => lookup(raw, QUOTE_LABELS),
  payment: (raw: string) => lookup(raw, PAYMENT_LABELS),
  verification: (raw: string) => lookup(raw, VERIFICATION_LABELS),
  document: (raw: string) => lookup(raw, DOCUMENT_LABELS),
  machine: (raw: string) => lookup(raw, MACHINE_LABELS),
  pdi: (raw: string) => lookup(raw, PDI_LABELS),
  participant: (raw: string) => lookup(raw, PARTICIPANT_LABELS),
  milestone: (raw: string) => lookup(raw, MILESTONE_LABELS),
  payout: (raw: string) => lookup(raw, PAYOUT_LABELS),
  availability: (raw: string) => lookup(raw, AVAILABILITY_LABELS),
  checkin: (raw: string) => lookup(raw, CHECKIN_LABELS),
  /** Generic status — tries booking table first, then falls back to title-case. */
  generic: (raw: string) => lookup(raw, { ...BOOKING_LABELS, ...VERIFICATION_LABELS, ...PAYOUT_LABELS }),
};

export const dispatchMilestoneLabel = (raw: string): string =>
  DISPATCH_MILESTONE_LABELS[raw] ?? raw.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

export const participantTypeLabel = (raw: string): string =>
  PARTICIPANT_TYPE_LABELS[raw] ?? raw;

export const payeeTypeLabel = (raw: string): string =>
  PAYEE_TYPE_LABELS[raw] ?? raw;
