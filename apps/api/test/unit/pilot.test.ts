import test from "node:test";
import assert from "node:assert/strict";
import {
  PILOT_TARGETS,
  TERMINAL_BOOKING_STATUSES,
  defaultPilotConfig,
  evaluateBookingControls,
  evaluateScorecard,
  type PilotConfigView,
} from "../../src/lib/pilot/index.js";

/**
 * Unit coverage for the controlled-pilot rules (Workstream K). The control
 * decision and the scorecard arithmetic are pure functions of their inputs, so
 * they can be asserted without a database — the same property that makes the
 * enforcement auditable on the booking path.
 */

function config(overrides: Partial<PilotConfigView> = {}): PilotConfigView {
  return { ...defaultPilotConfig(), ...overrides };
}

test("default config leaves the pilot controls off", () => {
  const cfg = defaultPilotConfig();
  assert.equal(cfg.concurrentBookingCap, null);
  assert.equal(cfg.requireVerifiedSupplier, true);
  assert.equal(cfg.pdiRequiredAboveMinor, null);
});

test("terminal statuses are the five that free the concurrent-booking cap", () => {
  assert.deepEqual(
    [...TERMINAL_BOOKING_STATUSES].sort(),
    ["CANCELLED", "COMPLETED", "DECLINED", "EXPIRED", "REFUNDED"],
  );
});

test("concurrent cap: blocks at the limit, allows below it, unlimited when null", () => {
  const capped = config({ concurrentBookingCap: 2 });
  const blocked = evaluateBookingControls(capped, { activeBookingCount: 2, supplierStatus: "VERIFIED", bookingTotalMinor: 0n });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.control, "concurrent_cap");

  const below = evaluateBookingControls(capped, { activeBookingCount: 1, supplierStatus: "VERIFIED", bookingTotalMinor: 0n });
  assert.equal(below.allowed, true);

  const unlimited = evaluateBookingControls(config({ concurrentBookingCap: null }), {
    activeBookingCount: 999,
    supplierStatus: "VERIFIED",
    bookingTotalMinor: 0n,
  });
  assert.equal(unlimited.allowed, true);
});

test("supplier verification: an unverified supplier is blocked when required", () => {
  const cfg = config({ requireVerifiedSupplier: true });
  const blocked = evaluateBookingControls(cfg, { activeBookingCount: 0, supplierStatus: "PENDING", bookingTotalMinor: 0n });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.control, "supplier_verification");

  const verified = evaluateBookingControls(cfg, { activeBookingCount: 0, supplierStatus: "VERIFIED", bookingTotalMinor: 0n });
  assert.equal(verified.allowed, true);
});

test("supplier verification can be switched off during the pilot", () => {
  const cfg = config({ requireVerifiedSupplier: false });
  const allowed = evaluateBookingControls(cfg, { activeBookingCount: 0, supplierStatus: "DRAFT", bookingTotalMinor: 0n });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.control, "none");
});

test("PDI is advisory: it never blocks, but flags high-value bookings", () => {
  const cfg = config({ pdiRequiredAboveMinor: 50_000_000n });
  const atThreshold = evaluateBookingControls(cfg, { activeBookingCount: 0, supplierStatus: "VERIFIED", bookingTotalMinor: 50_000_000n });
  assert.equal(atThreshold.allowed, true);
  assert.equal(atThreshold.pdiRequired, true);
  assert.equal(atThreshold.control, "pdi");

  const below = evaluateBookingControls(cfg, { activeBookingCount: 0, supplierStatus: "VERIFIED", bookingTotalMinor: 49_999_999n });
  assert.equal(below.allowed, true);
  assert.equal(below.pdiRequired, false);
  assert.equal(below.control, "none");
});

test("hard blocks take precedence over the advisory PDI flag", () => {
  // Cap exhausted AND a high-value booking: the cap is reported, not the PDI.
  const cfg = config({ concurrentBookingCap: 1, pdiRequiredAboveMinor: 1n });
  const decision = evaluateBookingControls(cfg, { activeBookingCount: 1, supplierStatus: "VERIFIED", bookingTotalMinor: 10n });
  assert.equal(decision.allowed, false);
  assert.equal(decision.control, "concurrent_cap");
  assert.equal(decision.pdiRequired, false);

  // Supplier gate is checked before PDI too.
  const cfg2 = config({ requireVerifiedSupplier: true, pdiRequiredAboveMinor: 1n });
  const decision2 = evaluateBookingControls(cfg2, { activeBookingCount: 0, supplierStatus: "SUSPENDED", bookingTotalMinor: 10n });
  assert.equal(decision2.allowed, false);
  assert.equal(decision2.control, "supplier_verification");
});

test("scorecard: gte targets are met at or above, lte at or below", () => {
  const targets = [
    { key: "machines", label: "Machines", target: 20, unit: "count" as const, comparator: "gte" as const },
    { key: "unapproved", label: "Unapproved releases", target: 0, unit: "count" as const, comparator: "lte" as const },
  ];

  const exact = evaluateScorecard(targets, { machines: 20, unapproved: 0 });
  assert.equal(exact.items[0]?.met, true);
  assert.equal(exact.items[1]?.met, true);
  assert.equal(exact.allMet, true);

  const short = evaluateScorecard(targets, { machines: 19, unapproved: 1 });
  assert.equal(short.items[0]?.met, false);
  assert.equal(short.items[1]?.met, false);
  assert.equal(short.allMet, false);
});

test("scorecard: an unmeasurable (null) actual is never met", () => {
  const targets = [{ key: "x", label: "X", target: 0, unit: "pct" as const, comparator: "gte" as const }];
  const card = evaluateScorecard(targets, { x: null });
  assert.equal(card.items[0]?.actual, null);
  assert.equal(card.items[0]?.met, false);
  assert.equal(card.allMet, false);
});

test("scorecard: every §14 target is measured, and all-met only when every item passes", () => {
  const full = Object.fromEntries(
    PILOT_TARGETS.map((t) => [t.key, t.comparator === "gte" ? t.target : t.target]),
  );
  const card = evaluateScorecard(PILOT_TARGETS, full);
  assert.equal(card.total, PILOT_TARGETS.length);
  assert.equal(card.met, PILOT_TARGETS.length);
  assert.equal(card.allMet, true);
});
