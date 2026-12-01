import test from "node:test";
import assert from "node:assert/strict";
import { computeBackoffMs } from "../../src/lib/jobs/backoff.js";

/**
 * Unit coverage for the retry backoff (Workstream B). Deterministic by setting
 * jitter to 0, so the schedule is exactly assertable.
 */

test("backoff grows exponentially from the base delay", () => {
  const opts = { baseMs: 1_000, maxMs: 1_000_000, jitter: 0 };
  assert.equal(computeBackoffMs(1, opts), 1_000);
  assert.equal(computeBackoffMs(2, opts), 2_000);
  assert.equal(computeBackoffMs(3, opts), 4_000);
  assert.equal(computeBackoffMs(4, opts), 8_000);
});

test("backoff never exceeds the ceiling", () => {
  const opts = { baseMs: 1_000, maxMs: 10_000, jitter: 0 };
  assert.equal(computeBackoffMs(10, opts), 10_000);
  assert.equal(computeBackoffMs(50, opts), 10_000);
});

test("backoff treats a zero or negative attempt as the first retry", () => {
  const opts = { baseMs: 1_000, maxMs: 1_000_000, jitter: 0 };
  assert.equal(computeBackoffMs(0, opts), 1_000);
  assert.equal(computeBackoffMs(-3, opts), 1_000);
});

test("jitter keeps the delay within the configured band", () => {
  const opts = { baseMs: 10_000, maxMs: 1_000_000, jitter: 0.2 };
  for (let i = 0; i < 50; i++) {
    const delay = computeBackoffMs(1, opts);
    assert.ok(delay >= 8_000 && delay <= 12_000, `delay ${delay} outside ±20% band`);
  }
});
