import test from "node:test";
import assert from "node:assert/strict";
import {
  assertTransition,
  canTransition,
  BOOKING_TRANSITIONS,
  PAYMENT_TRANSITIONS,
  TransitionError,
  type BookingStatus,
  type PaymentStatus,
} from "@abuja/shared";

test("legal booking transitions are allowed", () => {
  assert.equal(canTransition(BOOKING_TRANSITIONS, "DRAFT", "QUOTED"), true);
  assert.equal(canTransition(BOOKING_TRANSITIONS, "PAID", "DISPATCH_READY"), true);
  assert.equal(canTransition(BOOKING_TRANSITIONS, "ACTIVE", "COMPLETION_PENDING"), true);
});

test("illegal booking transitions are rejected", () => {
  assert.equal(canTransition(BOOKING_TRANSITIONS, "DRAFT", "PAID"), false);
  assert.equal(canTransition(BOOKING_TRANSITIONS, "COMPLETED", "ACTIVE"), false);
  assert.throws(
    () => assertTransition(BOOKING_TRANSITIONS, "COMPLETED", "ACTIVE" as BookingStatus),
    TransitionError,
  );
});

test("terminal states have no outgoing transitions", () => {
  for (const terminal of ["COMPLETED", "EXPIRED", "DECLINED", "CANCELLED", "REFUNDED"] as BookingStatus[]) {
    assert.deepEqual(BOOKING_TRANSITIONS[terminal], []);
  }
});

test("payment includes a reconciliation escape hatch", () => {
  assert.equal(canTransition(PAYMENT_TRANSITIONS, "CAPTURED", "HELD"), true);
  assert.equal(canTransition(PAYMENT_TRANSITIONS, "HELD", "RECONCILIATION_REQUIRED"), true);
  assert.equal(canTransition(PAYMENT_TRANSITIONS, "REFUNDED", "HELD" as PaymentStatus), false);
});
