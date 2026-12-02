import test from "node:test";
import assert from "node:assert/strict";
import { payoutReleaseState, RELEASABLE_BOOKING_STATUSES } from "../../src/lib/payout-policy.js";

/**
 * Payout-release policy (pilot hardening, Part 4 #6). These tests pin the exact
 * rule: a payout leaves escrow only from a dispatch-ready-or-later booking with
 * a settled PDI and no open incident, dispute or reconciliation finding.
 */

const base = {
  bookingReference: "BK-1",
  bookingStatus: "COMPLETED",
  pdiRequired: true,
  latestPdiStatus: "PASSED",
  hasOpenIncident: false,
  hasOpenDispute: false,
  hasReconciliationFinding: false,
};

test("a clean, completed booking with a passed PDI is releasable", () => {
  const state = payoutReleaseState(base);
  assert.equal(state.releasable, true);
  assert.equal(state.code, null);
  assert.equal(state.reason, null);
});

test("a waived inspection is settled", () => {
  assert.equal(payoutReleaseState({ ...base, latestPdiStatus: "WAIVED" }).releasable, true);
});

test("a cancelled or refunded booking is never releasable", () => {
  for (const bookingStatus of ["CANCELLED", "REFUNDED"]) {
    const state = payoutReleaseState({ ...base, bookingStatus });
    assert.equal(state.releasable, false);
    assert.equal(state.code, "PAYOUT_BOOKING_CLOSED");
  }
});

test("a booking earlier than dispatch-ready is refused", () => {
  for (const bookingStatus of ["PAID", "PDI_PENDING", "PENDING_CONFIRMATION", "PDI_FAILED", "SWAP_REQUIRED"]) {
    const state = payoutReleaseState({ ...base, bookingStatus });
    assert.equal(state.releasable, false, `${bookingStatus} must be refused`);
    assert.equal(state.code, "PAYOUT_BOOKING_NOT_DISPATCH_READY");
  }
});

test("every releasable booking status is accepted", () => {
  for (const bookingStatus of RELEASABLE_BOOKING_STATUSES) {
    assert.equal(payoutReleaseState({ ...base, bookingStatus }).releasable, true, `${bookingStatus} must be releasable`);
  }
});

test("a pending or failed required PDI blocks release", () => {
  assert.equal(payoutReleaseState({ ...base, latestPdiStatus: null }).code, "PAYOUT_PDI_PENDING");
  assert.equal(payoutReleaseState({ ...base, latestPdiStatus: "SCHEDULED" }).code, "PAYOUT_PDI_PENDING");
  assert.equal(payoutReleaseState({ ...base, latestPdiStatus: "IN_PROGRESS" }).code, "PAYOUT_PDI_PENDING");
  assert.equal(payoutReleaseState({ ...base, latestPdiStatus: "FAILED" }).code, "PAYOUT_PDI_FAILED");
});

test("a booking that does not require a PDI ignores the PDI state", () => {
  assert.equal(payoutReleaseState({ ...base, pdiRequired: false, latestPdiStatus: null }).releasable, true);
});

test("an open incident blocks release", () => {
  assert.equal(payoutReleaseState({ ...base, hasOpenIncident: true }).code, "PAYOUT_INCIDENT_OPEN");
});

test("an open dispute blocks release", () => {
  assert.equal(payoutReleaseState({ ...base, hasOpenDispute: true }).code, "PAYOUT_DISPUTE_OPEN");
});

test("unresolved reconciliation findings block release", () => {
  assert.equal(payoutReleaseState({ ...base, hasReconciliationFinding: true }).code, "PAYOUT_RECONCILIATION_FLAGGED");
});

test("every refusal carries a reason that names the booking", () => {
  const state = payoutReleaseState({ ...base, hasOpenDispute: true });
  assert.ok(state.reason && state.reason.includes("BK-1"), "reason must name the booking for the operator");
});
