/**
 * Payout-release policy (pilot hardening, Part 4 #6).
 *
 * The single, explicit rule for whether a payout may leave escrow:
 *
 *   A payout is releasable only when its booking is dispatch-ready or complete,
 *   its required pre-delivery inspection has passed or been waived, and there is
 *   no open breakdown incident, open dispute or unresolved reconciliation
 *   finding on that booking.
 *
 * Kept pure and data-free so the exact decision — and the stable code returned
 * with every refusal — is unit-testable and reused by both the enforcement path
 * (`releasePayout`) and the finance workstation that displays the same state to
 * the operator before they act. The codes are stable identifiers: never rename
 * one in place, add a new one.
 */

export type PayoutReleaseBlockCode =
  | "PAYOUT_BOOKING_MISSING"
  | "PAYOUT_BOOKING_CLOSED"
  | "PAYOUT_BOOKING_NOT_DISPATCH_READY"
  | "PAYOUT_PDI_PENDING"
  | "PAYOUT_PDI_FAILED"
  | "PAYOUT_INCIDENT_OPEN"
  | "PAYOUT_DISPUTE_OPEN"
  | "PAYOUT_RECONCILIATION_FLAGGED";

export interface PayoutReleaseStateInput {
  bookingReference: string;
  bookingStatus: string;
  pdiRequired: boolean;
  /** Status of the booking's most recent PDI order, or null when none exists. */
  latestPdiStatus: string | null;
  hasOpenIncident: boolean;
  hasOpenDispute: boolean;
  hasReconciliationFinding: boolean;
}

export interface PayoutReleaseState {
  releasable: boolean;
  code: PayoutReleaseBlockCode | null;
  reason: string | null;
}

/**
 * Booking statuses in which a payout may be released: the machine is on its way
 * to, delivered to, or finished with the customer. Anything earlier means the
 * work the payout is paying for has not started.
 */
export const RELEASABLE_BOOKING_STATUSES = [
  "DISPATCH_READY",
  "IN_TRANSIT",
  "DELIVERED",
  "ACTIVE",
  "COMPLETION_PENDING",
  "COMPLETED",
] as const;

const RELEASABLE = new Set<string>(RELEASABLE_BOOKING_STATUSES);
const PDI_SETTLED = new Set(["PASSED", "WAIVED"]);

function block(code: PayoutReleaseBlockCode, reason: string): PayoutReleaseState {
  return { releasable: false, code, reason };
}

export function payoutReleaseState(input: PayoutReleaseStateInput): PayoutReleaseState {
  const ref = input.bookingReference;

  if (input.bookingStatus === "CANCELLED" || input.bookingStatus === "REFUNDED") {
    return block("PAYOUT_BOOKING_CLOSED", `Booking ${ref} is ${input.bookingStatus}; its payouts cannot be released`);
  }
  if (!RELEASABLE.has(input.bookingStatus)) {
    return block(
      "PAYOUT_BOOKING_NOT_DISPATCH_READY",
      `Booking ${ref} is not yet dispatch-ready or complete (${input.bookingStatus})`,
    );
  }

  if (input.pdiRequired) {
    if (input.latestPdiStatus === "FAILED") {
      return block("PAYOUT_PDI_FAILED", `Booking ${ref} failed its pre-delivery inspection`);
    }
    if (!input.latestPdiStatus || !PDI_SETTLED.has(input.latestPdiStatus)) {
      return block("PAYOUT_PDI_PENDING", `Booking ${ref} is awaiting its pre-delivery inspection`);
    }
  }

  if (input.hasOpenIncident) {
    return block("PAYOUT_INCIDENT_OPEN", `Booking ${ref} has an open breakdown incident`);
  }
  if (input.hasOpenDispute) {
    return block("PAYOUT_DISPUTE_OPEN", `Booking ${ref} has an open dispute`);
  }
  if (input.hasReconciliationFinding) {
    return block("PAYOUT_RECONCILIATION_FLAGGED", `Booking ${ref} has unresolved reconciliation findings`);
  }

  return { releasable: true, code: null, reason: null };
}
