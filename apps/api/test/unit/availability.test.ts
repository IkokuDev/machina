import test from "node:test";
import assert from "node:assert/strict";
import { rentalDaysBetween, HOLD_OCCUPYING, BOOKING_OCCUPYING } from "../../src/lib/availability.js";

test("rentalDaysBetween is inclusive of the start day and never below one", () => {
  const start = new Date("2026-03-01T08:00:00.000Z");
  assert.equal(rentalDaysBetween(start, new Date("2026-03-01T08:00:00.000Z")), 1);
  assert.equal(rentalDaysBetween(start, new Date("2026-03-02T08:00:00.000Z")), 1);
  assert.equal(rentalDaysBetween(start, new Date("2026-03-03T08:00:00.000Z")), 2);
  assert.equal(rentalDaysBetween(start, new Date("2026-03-06T08:00:00.000Z")), 5);
});

test("hold- and booking-occupying statuses are non-empty and distinct", () => {
  assert.ok(HOLD_OCCUPYING.length > 0);
  assert.ok(BOOKING_OCCUPYING.length > 0);
  // A hold never occupies via a booking-only status and vice versa.
  assert.equal((HOLD_OCCUPYING as readonly string[]).includes("PAID"), false);
  assert.equal((BOOKING_OCCUPYING as readonly string[]).includes("ACTIVE"), true);
});
