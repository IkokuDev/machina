import test from "node:test";
import assert from "node:assert/strict";
import {
  isLateSync,
  normalizeCheckIn,
  planBatch,
  utcDay,
  type NormalizedCheckIn,
} from "../../src/lib/offline/index.js";
import { parseCheckInSms } from "../../src/lib/offline/sms.js";

/**
 * Unit coverage for the offline / low-bandwidth check-in core (Workstream J).
 *
 * Everything in `lib/offline` is pure, so the tricky replay-safety rules
 * (validate → collapse within a batch → decide lateness) are asserted from
 * fixed inputs with no database or network in the way.
 */

function item(over: Partial<NormalizedCheckIn> & { occurredOn: Date }): NormalizedCheckIn {
  return {
    clientGeneratedId: null,
    status: "ACTIVE_WORK",
    hoursWorked: 0,
    hourMeterReading: null,
    standbyReason: null,
    breakdownNote: null,
    notes: null,
    photoAssetId: null,
    clientSubmittedAt: null,
    ...over,
  };
}

/** Narrow a NormalizeResult/SmsParseResult, failing the test on a rejection. */
function unwrap<T extends { ok: true }>(res: T | { ok: false; reason: string }): T {
  if (!res.ok) assert.fail(res.reason);
  return res;
}

// --- normalizeCheckIn -------------------------------------------------------

test("normalizeCheckIn accepts a well-formed ACTIVE_WORK record and truncates the day", () => {
  const res = unwrap(
    normalizeCheckIn({
      clientGeneratedId: "  gen-1  ",
      occurredOn: "2026-11-01T15:30:00Z",
      status: "ACTIVE_WORK",
      hoursWorked: "8",
      hourMeterReading: "1234.5",
      notes: "  all good  ",
      clientSubmittedAt: "2026-11-01T16:00:00Z",
    }),
  );
  assert.equal(res.value.clientGeneratedId, "gen-1");
  assert.equal(res.value.occurredOn.toISOString(), "2026-11-01T00:00:00.000Z");
  assert.equal(res.value.status, "ACTIVE_WORK");
  assert.equal(res.value.hoursWorked, 8);
  assert.equal(res.value.hourMeterReading, 1234.5);
  assert.equal(res.value.notes, "all good");
  assert.equal(res.value.clientSubmittedAt?.toISOString(), "2026-11-01T16:00:00.000Z");
});

test("normalizeCheckIn defaults hours to 0 and keeps an omitted meter null", () => {
  const res = unwrap(normalizeCheckIn({ occurredOn: "2026-11-02", status: "CLIENT_STANDBY" }));
  assert.equal(res.value.hoursWorked, 0);
  assert.equal(res.value.hourMeterReading, null);
  assert.equal(res.value.clientGeneratedId, null);
  assert.equal(res.value.clientSubmittedAt, null);
});

test("normalizeCheckIn rejects a bad date, unknown status, out-of-range hours and a negative meter", () => {
  assert.equal(normalizeCheckIn({ occurredOn: "not-a-date", status: "ACTIVE_WORK" }).ok, false);
  assert.equal(normalizeCheckIn({ occurredOn: "2026-11-01", status: "SLEEPING" }).ok, false);
  assert.equal(normalizeCheckIn({ occurredOn: "2026-11-01", status: "ACTIVE_WORK", hoursWorked: 25 }).ok, false);
  assert.equal(normalizeCheckIn({ occurredOn: "2026-11-01", status: "ACTIVE_WORK", hoursWorked: -1 }).ok, false);
  assert.equal(normalizeCheckIn({ occurredOn: "2026-11-01", status: "ACTIVE_WORK", hourMeterReading: -5 }).ok, false);
  assert.equal(normalizeCheckIn({ occurredOn: "2026-11-01", status: "ACTIVE_WORK", hoursWorked: "abc" }).ok, false);
});

test("normalizeCheckIn requires a note for a breakdown report", () => {
  assert.equal(normalizeCheckIn({ occurredOn: "2026-11-03", status: "MACHINE_BREAKDOWN" }).ok, false);
  const withNote = unwrap(
    normalizeCheckIn({
      occurredOn: "2026-11-03",
      status: "MACHINE_BREAKDOWN",
      breakdownNote: "hydraulic leak on the boom",
    }),
  );
  assert.equal(withNote.value.breakdownNote, "hydraulic leak on the boom");
});

test("utcDay maps any timestamp onto UTC midnight of the same calendar day", () => {
  assert.equal(utcDay("2026-11-01T23:59:59Z").toISOString(), "2026-11-01T00:00:00.000Z");
  assert.equal(utcDay(new Date("2026-11-01T00:00:01Z")).toISOString(), "2026-11-01T00:00:00.000Z");
});

// --- planBatch --------------------------------------------------------------

const D1 = new Date("2026-11-01T00:00:00Z");
const D2 = new Date("2026-11-02T00:00:00Z");

test("planBatch accepts one item per distinct day", () => {
  const plan = planBatch([item({ occurredOn: D1 }), item({ occurredOn: D2 })]);
  assert.equal(plan.accepted.length, 2);
  assert.deepEqual(plan.duplicates, []);
  assert.deepEqual(plan.merged, []);
});

test("planBatch drops a repeated clientGeneratedId inside the batch", () => {
  const plan = planBatch([
    item({ occurredOn: D1, clientGeneratedId: "gen-1" }),
    item({ occurredOn: D2, clientGeneratedId: "gen-1" }),
  ]);
  assert.equal(plan.accepted.length, 1);
  assert.deepEqual(plan.duplicates, [1]);
  assert.equal(plan.accepted[0]!.index, 0);
});

test("planBatch keeps the later device capture when two items share a day", () => {
  const earlier = item({ occurredOn: D1, clientGeneratedId: "a", clientSubmittedAt: new Date("2026-11-01T08:00:00Z") });
  const later = item({ occurredOn: D1, clientGeneratedId: "b", clientSubmittedAt: new Date("2026-11-01T18:00:00Z") });
  const plan = planBatch([earlier, later]);
  assert.equal(plan.accepted.length, 1);
  assert.equal(plan.accepted[0]!.item.clientGeneratedId, "b");
  assert.deepEqual(plan.merged, [0]);
});

test("planBatch breaks a same-day tie by batch order (last one wins)", () => {
  const first = item({ occurredOn: D1, clientGeneratedId: "a" });
  const second = item({ occurredOn: D1, clientGeneratedId: "b" });
  const plan = planBatch([first, second]);
  assert.equal(plan.accepted.length, 1);
  assert.equal(plan.accepted[0]!.item.clientGeneratedId, "b");
  assert.deepEqual(plan.merged, [0]);
});

// --- isLateSync -------------------------------------------------------------

test("isLateSync flags a record captured after the threshold, and never an online one", () => {
  const received = new Date("2026-11-03T12:00:00Z");
  const windowMs = 24 * 3_600_000;
  // Captured 48h before it arrived — beyond the 24h window.
  assert.equal(isLateSync(new Date("2026-11-01T12:00:00Z"), received, windowMs), true);
  // Captured 1h before it arrived — inside the window.
  assert.equal(isLateSync(new Date("2026-11-03T11:00:00Z"), received, windowMs), false);
  // Exactly at the threshold is not late (strictly greater).
  assert.equal(isLateSync(new Date("2026-11-02T12:00:00Z"), received, windowMs), false);
  // Entered online: no capture time, never late.
  assert.equal(isLateSync(null, received, windowMs), false);
});

// --- parseCheckInSms --------------------------------------------------------

test("parseCheckInSms reads an ACTIVE report with hours and a meter", () => {
  const res = unwrap(parseCheckInSms("CI abj-8f3k2q 2026-12-01 ACTIVE 8 1234.5"));
  assert.equal(res.value.bookingReference, "ABJ-8F3K2Q");
  assert.equal(res.value.occurredOn.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(res.value.status, "ACTIVE_WORK");
  assert.equal(res.value.hoursWorked, 8);
  assert.equal(res.value.hourMeterReading, 1234.5);
  assert.equal(res.value.note, null);
});

test("parseCheckInSms accepts the WORK alias and defaults hours to 0", () => {
  const res = unwrap(parseCheckInSms("CI ABJ-8F3K2Q 2026-12-01 WORK"));
  assert.equal(res.value.status, "ACTIVE_WORK");
  assert.equal(res.value.hoursWorked, 0);
});

test("parseCheckInSms maps STANDBY and keeps the free-text note", () => {
  const res = unwrap(parseCheckInSms("CI ABJ-8F3K2Q 2026-12-01 STANDBY 0 waiting on the client"));
  assert.equal(res.value.status, "CLIENT_STANDBY");
  assert.equal(res.value.note, "waiting on the client");
});

test("parseCheckInSms reads a BREAKDOWN note and requires one", () => {
  const ok = unwrap(parseCheckInSms("CI ABJ-8F3K2Q 2026-12-01 BREAKDOWN - hydraulic leak on the boom"));
  assert.equal(ok.value.status, "MACHINE_BREAKDOWN");
  assert.equal(ok.value.note, "- hydraulic leak on the boom");

  assert.equal(parseCheckInSms("CI ABJ-8F3K2Q 2026-12-01 BREAKDOWN").ok, false);
});

test("parseCheckInSms rejects malformed messages", () => {
  assert.equal(parseCheckInSms("").ok, false);
  assert.equal(parseCheckInSms("hello there").ok, false);
  assert.equal(parseCheckInSms("CI 12345 2026-12-01 ACTIVE").ok, false, "bad reference");
  assert.equal(parseCheckInSms("CI ABJ-8F3K2Q not-a-date ACTIVE").ok, false, "bad date");
  assert.equal(parseCheckInSms("CI ABJ-8F3K2Q 2026-12-01 FLOATING").ok, false, "unknown status");
  assert.equal(parseCheckInSms("CI ABJ-8F3K2Q 2026-12-01 ACTIVE 30").ok, false, "hours out of range");
});
