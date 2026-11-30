/**
 * Booking and payment state machines.
 *
 * These are the canonical transition tables. Module code must route every
 * status change through `assertTransition` so illegal jumps are impossible and
 * every change can be audited with its previous and next value.
 */

export const BOOKING_STATUSES = [
  "DRAFT",
  "QUOTED",
  "PENDING_CONFIRMATION",
  "AWAITING_PAYMENT",
  "PAID",
  "PDI_PENDING",
  "DISPATCH_READY",
  "IN_TRANSIT",
  "DELIVERED",
  "ACTIVE",
  "COMPLETION_PENDING",
  "COMPLETED",
  // Exception states
  "EXPIRED",
  "DECLINED",
  "CANCELLED",
  "PDI_FAILED",
  "SWAP_REQUIRED",
  "BREAKDOWN",
  "DISPUTED",
  "REFUNDED",
] as const;

export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const BOOKING_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  DRAFT: ["QUOTED", "CANCELLED", "EXPIRED"],
  QUOTED: ["PENDING_CONFIRMATION", "CANCELLED", "EXPIRED"],
  PENDING_CONFIRMATION: ["AWAITING_PAYMENT", "DECLINED", "EXPIRED", "CANCELLED"],
  AWAITING_PAYMENT: ["PAID", "EXPIRED", "CANCELLED"],
  PAID: ["PDI_PENDING", "DISPATCH_READY", "CANCELLED", "REFUNDED"],
  PDI_PENDING: ["DISPATCH_READY", "PDI_FAILED", "CANCELLED", "REFUNDED"],
  PDI_FAILED: ["SWAP_REQUIRED", "CANCELLED", "REFUNDED"],
  SWAP_REQUIRED: ["PENDING_CONFIRMATION", "CANCELLED", "REFUNDED"],
  DISPATCH_READY: ["IN_TRANSIT", "CANCELLED", "REFUNDED"],
  IN_TRANSIT: ["DELIVERED", "BREAKDOWN", "DISPUTED"],
  DELIVERED: ["ACTIVE", "BREAKDOWN", "DISPUTED"],
  ACTIVE: ["COMPLETION_PENDING", "BREAKDOWN", "DISPUTED"],
  BREAKDOWN: ["ACTIVE", "COMPLETION_PENDING", "DISPUTED", "CANCELLED"],
  COMPLETION_PENDING: ["COMPLETED", "DISPUTED"],
  DISPUTED: ["COMPLETED", "REFUNDED", "CANCELLED"],
  COMPLETED: [],
  EXPIRED: [],
  DECLINED: [],
  CANCELLED: [],
  REFUNDED: [],
};

export const PAYMENT_STATUSES = [
  "INITIATED",
  "REQUIRES_ACTION",
  "AUTHORISED",
  "CAPTURED",
  "HELD",
  "PARTIALLY_RELEASED",
  "RELEASED",
  // Exception states
  "FAILED",
  "CANCEL_PENDING",
  "REFUND_PENDING",
  "REFUNDED",
  "RECONCILIATION_REQUIRED",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  INITIATED: ["REQUIRES_ACTION", "AUTHORISED", "FAILED", "CANCEL_PENDING"],
  REQUIRES_ACTION: ["AUTHORISED", "FAILED", "CANCEL_PENDING"],
  AUTHORISED: ["CAPTURED", "FAILED", "CANCEL_PENDING"],
  CAPTURED: ["HELD", "PARTIALLY_RELEASED", "RELEASED", "REFUND_PENDING"],
  HELD: ["PARTIALLY_RELEASED", "RELEASED", "REFUND_PENDING", "RECONCILIATION_REQUIRED"],
  PARTIALLY_RELEASED: ["RELEASED", "REFUND_PENDING", "RECONCILIATION_REQUIRED"],
  RELEASED: ["RECONCILIATION_REQUIRED"],
  FAILED: ["INITIATED", "RECONCILIATION_REQUIRED"],
  CANCEL_PENDING: ["FAILED", "RECONCILIATION_REQUIRED"],
  REFUND_PENDING: ["REFUNDED", "RECONCILIATION_REQUIRED"],
  REFUNDED: [],
  RECONCILIATION_REQUIRED: ["HELD", "PARTIALLY_RELEASED", "RELEASED", "REFUNDED"],
};

export class TransitionError extends Error {
  constructor(from: string, to: string) {
    super(`Illegal transition: ${from} -> ${to}`);
    this.name = "TransitionError";
  }
}

export function canTransition<T extends string>(
  table: Record<T, T[]>,
  from: T,
  to: T,
): boolean {
  return (table[from] ?? []).includes(to);
}

export function assertTransition<T extends string>(
  table: Record<T, T[]>,
  from: T,
  to: T,
): void {
  if (!canTransition(table, from, to)) throw new TransitionError(from, to);
}
