import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyExpiry,
  compareExpiring,
  DEFAULT_EXPIRY_WINDOWS,
  type ExpiringDocument,
} from "../../src/lib/expiry.js";

/**
 * Document-expiry classification (pilot hardening, Part 5 #7/#8). The warning
 * window a document falls into decides which operational alert fires and when
 * it re-fires, so the boundaries are pinned here.
 */

const DAY_MS = 86_400_000;
const NOW = new Date("2026-12-03T00:00:00.000Z");
const at = (days: number) => new Date(NOW.getTime() + days * DAY_MS);

test("a document that already expired is classified EXPIRED", () => {
  assert.equal(classifyExpiry(at(-30), NOW), "EXPIRED");
  assert.equal(classifyExpiry(at(-0.5), NOW), "EXPIRED");
});

test("a document expiring exactly now is already expired", () => {
  assert.equal(classifyExpiry(new Date(NOW.getTime()), NOW), "EXPIRED");
});

test("the 7-day window is inclusive of its boundary", () => {
  assert.equal(classifyExpiry(at(1), NOW), "D7");
  assert.equal(classifyExpiry(at(7), NOW), "D7");
  assert.equal(classifyExpiry(new Date(at(7).getTime() + 60_000), NOW), "D14");
});

test("the 14-day window is inclusive of its boundary", () => {
  assert.equal(classifyExpiry(at(8), NOW), "D14");
  assert.equal(classifyExpiry(at(14), NOW), "D14");
  assert.equal(classifyExpiry(new Date(at(14).getTime() + 60_000), NOW), "D30");
});

test("the 30-day window is inclusive and beyond it is unclassified", () => {
  assert.equal(classifyExpiry(at(15), NOW), "D30");
  assert.equal(classifyExpiry(at(30), NOW), "D30");
  assert.equal(classifyExpiry(new Date(at(30).getTime() + 60_000), NOW), null);
  assert.equal(classifyExpiry(at(365), NOW), null);
});

test("custom, configured windows are honoured", () => {
  const windows = { d30: 60, d14: 20, d7: 3 };
  assert.equal(classifyExpiry(at(2), NOW, windows), "D7");
  assert.equal(classifyExpiry(at(10), NOW, windows), "D14");
  assert.equal(classifyExpiry(at(45), NOW, windows), "D30");
  assert.equal(classifyExpiry(at(90), NOW, windows), null);
});

test("the defaults are the named 30 / 14 / 7 day windows", () => {
  assert.deepEqual(DEFAULT_EXPIRY_WINDOWS, { d30: 30, d14: 14, d7: 7 });
});

test("expiring documents sort by window severity, then by soonest expiry", () => {
  const doc = (entityId: string, window: ExpiringDocument["window"], expiresAt: Date): ExpiringDocument => ({
    entityType: "ComplianceDocument",
    entityId,
    docCode: "INSURANCE",
    ownerName: "Acme",
    expiresAt,
    window,
  });
  const sorted = [
    doc("d30-older", "D30", at(29)),
    doc("expired", "EXPIRED", at(-1)),
    doc("d7", "D7", at(5)),
    doc("d30-newer", "D30", at(20)),
    doc("d14", "D14", at(12)),
  ].sort(compareExpiring);

  assert.deepEqual(
    sorted.map((d) => d.entityId),
    ["expired", "d7", "d14", "d30-newer", "d30-older"],
  );
});
