import test from "node:test";
import assert from "node:assert/strict";
import {
  APPROVAL_ACTIONS,
  APPROVAL_RISKS,
  APPROVAL_TRANSITIONS,
  AGEING_BUCKETS,
  DEFAULT_ALERT_THRESHOLDS,
  DEFAULT_LEDGER_ACCOUNTS,
  LEDGER_ACCOUNT_CATEGORIES,
  LEDGER_TRANSACTION_TYPES,
  PERMISSIONS,
  POSTING_RULES,
  ageingBucket,
  ageingDays,
  approvalActionSpec,
  approvalAgeMinutes,
  bucketForDate,
  evaluateAlerts,
  isApprovalActionType,
  isBalanced,
  isExpired,
  isHighValueReconciliation,
  isOutsideApprovedWindow,
  isSelfApproval,
  isTerminalApproval,
  maskAddress,
  maskBankAccount,
  maskEmail,
  maskIdNumber,
  maskPhone,
  maskPii,
  maskRecord,
  matchReconciliationItem,
  payableAccountForPayee,
  signedBalanceMinor,
  type AlertEventInput,
  type ReconRecord,
} from "@abuja/shared";

/**
 * Pure-policy unit tests for the admin-controls hardening phase (§11 "Unit
 * tests"). These exercise the shared primitives directly — masking, the
 * maker-checker state machine, ledger invariants, reconciliation matching and
 * the deterministic alert rules — with no database or HTTP involved.
 */

// ---------------------------------------------------------------------------
// PII masking policy
// ---------------------------------------------------------------------------

test("phone masking keeps the country code and the last four digits", () => {
  assert.equal(maskPhone("+2348012345678"), "+234••••••5678");
  const masked = maskPhone("+2348012345678")!;
  assert.ok(masked.includes("5678"));
  assert.ok(!masked.includes("8012"), "middle digits must not survive masking");
});

test("phone masking handles a national-format number and a too-short value", () => {
  assert.equal(maskPhone("08012345678"), "•••••••5678");
  assert.equal(maskPhone("123"), "••••");
  assert.equal(maskPhone(null), null);
  assert.equal(maskPhone(""), "");
});

test("email masking keeps the first character and the full domain", () => {
  assert.equal(maskEmail("ada.okafor@example.com"), "a•••••••••@example.com");
  assert.equal(maskEmail("not-an-email"), "••••••••••••");
  assert.equal(maskEmail(null), null);
});

test("id-number masking keeps only the trailing characters", () => {
  assert.equal(maskIdNumber("A01234567"), "•••••4567");
  // A value no longer than the visible tail is still masked by a single bullet.
  assert.equal(maskIdNumber("1234"), "•1234");
  assert.equal(maskIdNumber(null), null);
});

test("bank-account masking strips separators and keeps the last digits", () => {
  assert.equal(maskBankAccount("0123456789"), "••••••6789");
  assert.equal(maskBankAccount("123-456-789"), "•••••6789");
  assert.equal(maskBankAccount(null), null);
});

test("address masking keeps the locality only", () => {
  assert.equal(maskAddress("12 Marina Street, Lagos Island, Lagos"), "••••••, Lagos");
  assert.equal(maskAddress("Lagos"), "•••••");
});

test("maskPii dispatches by field type and maskRecord masks only the mapped fields", () => {
  assert.equal(maskPii("phone", "+2348012345678"), "+234••••••5678");
  const masked = maskRecord(
    { name: "Ada", phone: "+2348012345678", attempts: 3 },
    { phone: "phone" },
  );
  assert.equal(masked.name, "Ada");
  assert.equal(masked.attempts, 3);
  assert.equal(masked.phone, "+234••••••5678");
});

// ---------------------------------------------------------------------------
// Maker-checker approval state machine
// ---------------------------------------------------------------------------

test("only PENDING approvals may transition; decided states are terminal", () => {
  assert.deepEqual(APPROVAL_TRANSITIONS.PENDING, ["APPROVED", "REJECTED", "CANCELLED", "EXPIRED"]);
  for (const terminal of ["APPROVED", "REJECTED", "CANCELLED", "EXPIRED"] as const) {
    assert.deepEqual(APPROVAL_TRANSITIONS[terminal], []);
  }
  assert.equal(isTerminalApproval("PENDING"), false);
  assert.equal(isTerminalApproval("APPROVED"), true);
  assert.equal(isTerminalApproval("REJECTED"), true);
});

test("a user may never decide their own request (self-approval separation)", () => {
  assert.equal(isSelfApproval("user-1", "user-1"), true);
  assert.equal(isSelfApproval("user-1", "user-2"), false);
  assert.equal(isSelfApproval(null, "user-1"), false);
  assert.equal(isSelfApproval(undefined, "user-1"), false);
});

test("expiry and age are computed deterministically", () => {
  const now = new Date("2026-12-08T12:00:00.000Z");
  assert.equal(isExpired(new Date("2026-12-08T11:59:59.000Z"), now), true);
  assert.equal(isExpired(new Date("2026-12-08T12:00:01.000Z"), now), false);
  assert.equal(isExpired(null, now), false);
  assert.equal(approvalAgeMinutes(new Date("2026-12-08T10:30:00.000Z"), now), 90);
});

test("every maker-checker action maps to a known, distinct-purpose permission", () => {
  const known = new Set<string>(PERMISSIONS);
  for (const [type, spec] of Object.entries(APPROVAL_ACTIONS)) {
    assert.ok(isApprovalActionType(type), `${type} must be a registered action`);
    assert.ok(known.has(spec.initiate), `${type} initiate permission ${spec.initiate} must exist`);
    assert.ok(known.has(spec.approve), `${type} approve permission ${spec.approve} must exist`);
    assert.ok((APPROVAL_RISKS as readonly string[]).includes(spec.risk), `${type} risk must be classified`);
    assert.ok(spec.resourceType.length > 0, `${type} must declare a resource type`);
    assert.equal(approvalActionSpec(type)?.resourceType, spec.resourceType);
  }
  assert.equal(isApprovalActionType("not.an.action"), false);
  assert.equal(approvalActionSpec("not.an.action"), null);
});

// ---------------------------------------------------------------------------
// Internal ledger invariants
// ---------------------------------------------------------------------------

test("a balanced transaction requires at least one non-zero debit and credit that agree", () => {
  assert.equal(isBalanced([{ direction: "DEBIT", amountMinor: 100n }, { direction: "CREDIT", amountMinor: 100n }]), true);
  assert.equal(isBalanced([{ direction: "DEBIT", amountMinor: 100n }]), false, "one-sided posting is invalid");
  assert.equal(isBalanced([{ direction: "DEBIT", amountMinor: 100n }, { direction: "CREDIT", amountMinor: 50n }]), false);
  assert.equal(isBalanced([{ direction: "DEBIT", amountMinor: 100n }, { direction: "DEBIT", amountMinor: 100n }]), false, "no credit side");
  assert.equal(isBalanced([{ direction: "DEBIT", amountMinor: 0n }, { direction: "CREDIT", amountMinor: 0n }]), false, "zero amounts are invalid");
});

test("signed balance treats debits as positive", () => {
  assert.equal(signedBalanceMinor([{ direction: "DEBIT", amountMinor: 100n }, { direction: "CREDIT", amountMinor: 40n }]), 60n);
});

test("payee types map to their payable account codes", () => {
  assert.equal(payableAccountForPayee("SUPPLIER"), "2000");
  assert.equal(payableAccountForPayee("OPERATOR"), "2010");
  assert.equal(payableAccountForPayee("LOWBED"), "2020");
  assert.equal(payableAccountForPayee("TECHNICIAN"), "2030");
  assert.equal(payableAccountForPayee("UNKNOWN"), "2000");
});

test("the chart of accounts covers every required category with unique codes", () => {
  const codes = DEFAULT_LEDGER_ACCOUNTS.map((a) => a.code);
  assert.equal(new Set(codes).size, codes.length, "account codes must be unique");
  const covered = new Set(DEFAULT_LEDGER_ACCOUNTS.map((a) => a.category));
  for (const category of LEDGER_ACCOUNT_CATEGORIES) {
    assert.ok(covered.has(category), `category ${category} must have a seeded account`);
  }
});

test("every documented posting rule is a balanced double-entry template", () => {
  for (const type of LEDGER_TRANSACTION_TYPES) {
    const rule = POSTING_RULES[type];
    assert.ok(rule, `${type} must have a posting rule`);
    const legs = rule.legs.map((l) => ({ direction: l.direction, amountMinor: 1_000n }));
    assert.ok(isBalanced(legs), `${type} posting rule must balance`);
  }
});

// ---------------------------------------------------------------------------
// Reconciliation matching + ageing
// ---------------------------------------------------------------------------

const RECORDS: ReconRecord[] = [
  { id: "ledger:1", kind: "INTERNAL_LEDGER", externalReference: "EXT-1", internalReference: "INT-1", bookingId: "bk-1", amountMinor: 100_000n, currency: "NGN", transactionDate: "2026-12-01T00:00:00.000Z" },
  { id: "payment:2", kind: "PAYMENT_PROVIDER", externalReference: "EXT-2", internalReference: "INT-2", bookingId: "bk-2", amountMinor: 200_000n, currency: "NGN", transactionDate: "2026-12-02T00:00:00.000Z" },
];

test("matching prefers an exact external reference, then internal, then booking+amount", () => {
  const byExternal = matchReconciliationItem({ externalReference: "EXT-1" }, RECORDS);
  assert.equal(byExternal.status, "MATCHED");
  assert.equal(byExternal.rule, "external_reference");
  assert.equal(byExternal.matchedRecordId, "ledger:1");

  const byInternal = matchReconciliationItem({ internalReference: "INT-2" }, RECORDS);
  assert.equal(byInternal.status, "MATCHED");
  assert.equal(byInternal.rule, "internal_reference");
  assert.equal(byInternal.matchedRecordId, "payment:2");

  const byBooking = matchReconciliationItem({ bookingId: "bk-2", amountMinor: 200_000n, currency: "NGN" }, RECORDS);
  assert.equal(byBooking.status, "MATCHED");
  assert.equal(byBooking.rule, "booking_amount_currency");
  assert.equal(byBooking.matchedRecordId, "payment:2");
});

test("the highest-priority rule wins when several could apply", () => {
  // The candidate could match record 2 by internal reference, but the external
  // reference matches record 1 — external reference is checked first.
  const result = matchReconciliationItem({ externalReference: "EXT-1", internalReference: "INT-2" }, RECORDS);
  assert.equal(result.rule, "external_reference");
  assert.equal(result.matchedRecordId, "ledger:1");
});

test("an ambiguous reference escalates to exception review rather than guessing", () => {
  const dupes: ReconRecord[] = [
    { id: "a", externalReference: "SAME" },
    { id: "b", externalReference: "SAME" },
  ];
  const result = matchReconciliationItem({ externalReference: "SAME" }, dupes);
  assert.equal(result.status, "EXCEPTION");
  assert.equal(result.matchedRecordId, null);
  assert.match(result.explanation, /manual review/i);
});

test("amount+date proximity is offered only as a review suggestion, never an automatic match", () => {
  const result = matchReconciliationItem(
    { amountMinor: 100_000n, currency: "NGN", transactionDate: "2026-12-01T00:00:00.000Z" },
    RECORDS,
  );
  assert.equal(result.status, "UNMATCHED");
  assert.equal(result.matchedRecordId, null);
  assert.equal(result.suggestion?.recordId, "ledger:1");
  assert.equal(result.suggestion?.rule, "amount_date_window");
});

test("an item with no plausible counterpart stays unmatched with no suggestion", () => {
  const result = matchReconciliationItem({ amountMinor: 999n, currency: "NGN" }, RECORDS);
  assert.equal(result.status, "UNMATCHED");
  assert.equal(result.suggestion, null);
});

test("ageing buckets map day counts to the documented bands", () => {
  assert.equal(ageingBucket(0), "CURRENT");
  assert.equal(ageingBucket(1), "D1_3");
  assert.equal(ageingBucket(3), "D1_3");
  assert.equal(ageingBucket(4), "D4_7");
  assert.equal(ageingBucket(7), "D4_7");
  assert.equal(ageingBucket(8), "D8_30");
  assert.equal(ageingBucket(30), "D8_30");
  assert.equal(ageingBucket(31), "D31_90");
  assert.equal(ageingBucket(90), "D31_90");
  assert.equal(ageingBucket(91), "D90_PLUS");
  assert.equal(new Set(AGEING_BUCKETS).size, AGEING_BUCKETS.length);
});

test("bucketForDate derives the bucket from the transaction date", () => {
  const now = new Date("2026-12-08T00:00:00.000Z");
  assert.equal(ageingDays("2026-11-28T00:00:00.000Z", now), 10);
  assert.equal(bucketForDate("2026-11-28T00:00:00.000Z", now), "D8_30");
  assert.equal(ageingDays(null, now), 0);
  assert.equal(bucketForDate(null, now), "CURRENT");
});

// ---------------------------------------------------------------------------
// Suspicious-action rules
// ---------------------------------------------------------------------------

function event(partial: Partial<AlertEventInput> & Pick<AlertEventInput, "action">): AlertEventInput {
  return {
    id: Math.random().toString(36).slice(2),
    actorUserId: "user-1",
    outcome: "SUCCESS",
    occurredAt: new Date(),
    ...partial,
  };
}

test("repeated denials by one actor cross the threshold", () => {
  const events: AlertEventInput[] = [];
  for (let i = 0; i < DEFAULT_ALERT_THRESHOLDS.deniedCount; i += 1) {
    events.push(event({ action: "approval.decision_denied", outcome: "DENIED" }));
  }
  const findings = evaluateAlerts(events);
  assert.ok(findings.some((f) => f.rule === "repeated_denials" && f.actorUserId === "user-1"));
});

test("rapid money-movement attempts are flagged as critical", () => {
  const events: AlertEventInput[] = [];
  for (let i = 0; i < DEFAULT_ALERT_THRESHOLDS.moneyAttemptCount; i += 1) {
    events.push(event({ action: "payout.released" }));
  }
  const finding = evaluateAlerts(events).find((f) => f.rule === "rapid_money_attempts");
  assert.ok(finding, "money attempts above the threshold must be flagged");
  assert.equal(finding?.severity, "critical");
});

test("PII reveal/download volume above the threshold is flagged", () => {
  const events: AlertEventInput[] = [];
  for (let i = 0; i < DEFAULT_ALERT_THRESHOLDS.piiAccessCount; i += 1) {
    events.push(event({ action: i % 2 === 0 ? "pii.revealed" : "pii.downloaded" }));
  }
  assert.ok(evaluateAlerts(events).some((f) => f.rule === "pii_access_threshold"));
});

test("a self-approval attempt is critical on first occurrence", () => {
  const findings = evaluateAlerts([event({ action: "approval.self_approval_blocked", outcome: "DENIED" })]);
  const finding = findings.find((f) => f.rule === "self_approval_attempt");
  assert.ok(finding);
  assert.equal(finding?.severity, "critical");
});

test("repeated provider failures are flagged only when the resource is provider-shaped", () => {
  const events: AlertEventInput[] = [];
  for (let i = 0; i < DEFAULT_ALERT_THRESHOLDS.providerFailureCount; i += 1) {
    events.push(event({ action: "payment.webhook_failed", outcome: "FAILURE", resourceType: "PaymentProvider" }));
  }
  assert.ok(evaluateAlerts(events).some((f) => f.rule === "repeated_provider_failures"));

  const unrelated = events.map((e) => ({ ...e, resourceType: "Booking" }));
  assert.ok(!evaluateAlerts(unrelated).some((f) => f.rule === "repeated_provider_failures"));
});

test("events outside the window are ignored", () => {
  const now = new Date("2026-12-08T12:00:00.000Z");
  const stale: AlertEventInput[] = [];
  for (let i = 0; i < 10; i += 1) {
    stale.push(event({ action: "payout.released", occurredAt: new Date("2026-12-08T08:00:00.000Z") }));
  }
  assert.equal(evaluateAlerts(stale, {}, now).length, 0);
});

test("high-value reconciliation and out-of-window configuration rules", () => {
  const threshold = 20_000_000n;
  assert.equal(isHighValueReconciliation(threshold, threshold), true);
  assert.equal(isHighValueReconciliation(threshold - 1n, threshold), false);
  assert.equal(isHighValueReconciliation(null, threshold), false);

  const window = { startMinute: 8 * 60, endMinute: 18 * 60 };
  assert.equal(isOutsideApprovedWindow(new Date("2026-12-08T12:00:00.000Z"), window), false);
  assert.equal(isOutsideApprovedWindow(new Date("2026-12-08T03:00:00.000Z"), window), true);
});
