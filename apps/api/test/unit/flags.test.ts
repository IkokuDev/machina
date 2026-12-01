import test from "node:test";
import assert from "node:assert/strict";
import { bucket, defaultFlagValue, evaluateFlag, matchingOverride, type FlagRow } from "../../src/lib/flags/index.js";

/**
 * Unit coverage for feature-flag evaluation (Workstream I). The rules must be
 * pure and deterministic: the same flag row + context always yields the same
 * answer, on every replica.
 */

function flag(overrides: Partial<FlagRow> = {}): FlagRow {
  return {
    key: "test.flag",
    enabled: true,
    killSwitch: false,
    rolloutPct: 100,
    environments: [],
    overrides: [],
    ...overrides,
  };
}

const LOCAL = "local";

test("bucket: deterministic, in range, and subject-dependent", () => {
  assert.equal(bucket("a.flag", "user-1"), bucket("a.flag", "user-1"));
  for (const subject of ["user-1", "user-2", "org-9", "anonymous"]) {
    const b = bucket("a.flag", subject);
    assert.ok(b >= 0 && b < 100, `bucket must be 0-99, got ${b}`);
  }
  // Different keys / subjects should not all collapse to one bucket.
  const spread = new Set(["u1", "u2", "u3", "u4", "u5"].map((s) => bucket("a.flag", s)));
  assert.ok(spread.size > 1, "bucketing must distribute subjects");
});

test("kill switch wins over everything", () => {
  const f = flag({
    enabled: true,
    killSwitch: true,
    overrides: [{ scopeType: "USER", scopeId: "u1", enabled: true }],
  });
  assert.equal(evaluateFlag(f, { userId: "u1" }, LOCAL), false);
});

test("environment scoping: a flag outside its profiles does not apply", () => {
  const f = flag({ enabled: true, environments: ["production"] });
  assert.equal(evaluateFlag(f, {}, "local"), false);
  assert.equal(evaluateFlag(f, {}, "staging"), false);
  assert.equal(evaluateFlag(f, {}, "production"), true);
});

test("empty environments applies everywhere", () => {
  assert.equal(evaluateFlag(flag({ enabled: true }), {}, "local"), true);
  assert.equal(evaluateFlag(flag({ enabled: true }), {}, "production"), true);
});

test("master switch: off unless enabled", () => {
  assert.equal(evaluateFlag(flag({ enabled: false }), {}, LOCAL), false);
  assert.equal(evaluateFlag(flag({ enabled: true }), {}, LOCAL), true);
});

test("override defeats the master switch in both directions", () => {
  const on = flag({ enabled: false, overrides: [{ scopeType: "USER", scopeId: "u1", enabled: true }] });
  assert.equal(evaluateFlag(on, { userId: "u1" }, LOCAL), true);
  assert.equal(evaluateFlag(on, { userId: "u2" }, LOCAL), false);

  const off = flag({ enabled: true, overrides: [{ scopeType: "USER", scopeId: "u1", enabled: false }] });
  assert.equal(evaluateFlag(off, { userId: "u1" }, LOCAL), false);
  assert.equal(evaluateFlag(off, { userId: "u2" }, LOCAL), true);
});

test("override scope precedence: USER > ORGANISATION > CITY > CORRIDOR", () => {
  const f = flag({
    overrides: [
      { scopeType: "CORRIDOR", scopeId: "c1", enabled: true },
      { scopeType: "CITY", scopeId: "city1", enabled: true },
      { scopeType: "ORGANISATION", scopeId: "org1", enabled: false },
      { scopeType: "USER", scopeId: "u1", enabled: true },
    ],
  });
  const ctx = { userId: "u1", organisationIds: ["org1"], cityId: "city1", corridorId: "c1" };
  assert.equal(matchingOverride(f, ctx)?.scopeType, "USER");
  assert.equal(evaluateFlag(f, ctx, LOCAL), true);

  // Drop the user id: the organisation override (disabled) now applies.
  assert.equal(matchingOverride(f, { organisationIds: ["org1"], cityId: "city1", corridorId: "c1" })?.scopeType, "ORGANISATION");
  assert.equal(evaluateFlag(f, { organisationIds: ["org1"], cityId: "city1", corridorId: "c1" }, LOCAL), false);
});

test("organisation override matches when the id is in the caller's memberships", () => {
  const f = flag({ enabled: false, overrides: [{ scopeType: "ORGANISATION", scopeId: "org7", enabled: true }] });
  assert.equal(evaluateFlag(f, { organisationIds: ["org1", "org7"] }, LOCAL), true);
  assert.equal(evaluateFlag(f, { organisationIds: ["org1"] }, LOCAL), false);
});

test("rollout: 0% is always off, 100% is always on", () => {
  assert.equal(evaluateFlag(flag({ enabled: true, rolloutPct: 0 }), { userId: "u1" }, LOCAL), false);
  assert.equal(evaluateFlag(flag({ enabled: true, rolloutPct: 100 }), { userId: "u1" }, LOCAL), true);
});

test("rollout: a partial percentage splits a cohort deterministically", () => {
  const f = flag({ key: "test.rollout", enabled: true, rolloutPct: 50 });
  // The decision matches the pure bucket, and both outcomes occur across many
  // subjects (so the split is real, not a constant).
  const subjects = Array.from({ length: 60 }, (_, i) => `user-${i}`);
  const decisions = subjects.map((s) => evaluateFlag(f, { userId: s }, LOCAL));
  for (const [i, s] of subjects.entries()) {
    assert.equal(decisions[i], bucket("test.rollout", s) < 50, `subject ${s} must match its bucket`);
  }
  assert.ok(decisions.some(Boolean) && decisions.some((d) => !d), "a 50% rollout must split the cohort");
});

test("unknown flags default to off; declared defaults come from the registry", () => {
  assert.equal(defaultFlagValue("geo.live_provider"), false);
  assert.equal(defaultFlagValue("does.not.exist"), false);
});
