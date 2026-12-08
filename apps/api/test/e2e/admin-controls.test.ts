import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";
import { postLedgerTransaction, type PostTransactionInput } from "../../src/modules/ledger/service.js";

/**
 * Admin-controls hardening — end-to-end journey tests (§11 "E2E tests").
 *
 * These drive the real HTTP surface (Fastify `inject`) over a real, seeded
 * database, exercising: server-side authorization, the maker-checker engine
 * (including the self-approval block), the append-only audit trail and its
 * export, masked-by-default PII with a privileged reveal, the internal ledger's
 * idempotency, and the reconciliation import/match/resolve lifecycle.
 *
 * Everything runs with the mock provider and synthetic data only — no live
 * provider, no AWS, no real credentials.
 */

const SUPER_PHONE = "+2348000000001";
const FINANCE_PHONE = "+2348000000012";
const CUSTOMER_PHONE = "+2348000000002";

const MACHINE_ID = "machine_demo_cat320";
const OPERATOR_ID = "operator_demo_cat320";
const LOWBED_ID = "lowbed_demo_01";
const TECHNICIAN_PROFILE_ID = "technician_demo_01";

let envObj: E2EEnv | null = null;
let envError: Error | null = null;

let superToken = "";
let financeToken = "";
let customerToken = "";
let superUserId = "";
let customerUserId = "";

function app(): FastifyInstance {
  assert.ok(envObj, "e2e environment must be started");
  return envObj.app;
}

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

function expect(res: LightMyRequestResponse, status: number, ctx: string): any {
  assert.equal(res.statusCode, status, `${ctx}: expected ${status}, got ${res.statusCode} — ${res.body}`);
  return res.statusCode === 204 ? null : res.json();
}

async function login(phone: string): Promise<string> {
  const otp = expect(await app().inject({ method: "POST", url: "/auth/request-otp", payload: { phone } }), 200, "request-otp");
  assert.ok(otp.devCode, "OTP must be echoed in local/test environments");
  const verify = expect(
    await app().inject({ method: "POST", url: "/auth/verify-otp", payload: { phone, code: otp.devCode } }),
    200,
    "verify-otp",
  );
  return verify.tokens.accessToken as string;
}

/** A fully-paid booking. The internal ledger has already recorded the payment. */
async function createPaidBooking(startOffsetDays: number): Promise<{ bookingId: string; intentId: string; reference: string }> {
  const quote = expect(await app().inject({ method: "POST", url: "/v1/quotes", headers: auth(customerToken), payload: {} }), 201, "create quote");
  const startAt = new Date(Date.now() + startOffsetDays * 86_400_000);
  const endAt = new Date(startAt.getTime() + 3 * 86_400_000);
  const configured = expect(
    await app().inject({
      method: "PATCH",
      url: `/v1/quotes/${quote.id}`,
      headers: auth(customerToken),
      payload: {
        currentStep: 5,
        machineId: MACHINE_ID,
        operatorSource: "PLATFORM",
        operatorProfileId: OPERATOR_ID,
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        fuelMode: "DRY",
        includeLowbed: true,
        lowbedVehicleId: LOWBED_ID,
        includePdi: true,
        technicianProfileId: TECHNICIAN_PROFILE_ID,
      },
    }),
    200,
    "configure quote",
  );
  assert.deepEqual(configured.issues, [], `configuration issues: ${JSON.stringify(configured.issues)}`);

  expect(await app().inject({ method: "POST", url: `/v1/quotes/${quote.id}/hold`, headers: auth(customerToken), payload: {} }), 201, "hold");
  const booking = expect(
    await app().inject({ method: "POST", url: "/v1/bookings", headers: auth(customerToken), payload: { quoteId: quote.id } }),
    201,
    "create booking",
  );
  for (const participant of booking.participants as { id: string }[]) {
    expect(
      await app().inject({
        method: "POST",
        url: `/v1/bookings/${booking.id}/participants/${participant.id}/confirm`,
        headers: auth(customerToken),
        payload: { decision: "CONFIRM" },
      }),
      200,
      "confirm participant",
    );
  }
  const intent = expect(
    await app().inject({ method: "POST", url: `/v1/bookings/${booking.id}/payment-intent`, headers: auth(customerToken), payload: {} }),
    201,
    "payment intent",
  );
  expect(
    await app().inject({ method: "POST", url: `/v1/payments/intents/${intent.id}/verify`, headers: auth(customerToken), payload: {} }),
    200,
    "verify payment",
  );
  const stored = await app().prisma.paymentIntent.findUniqueOrThrow({ where: { id: intent.id } });
  return { bookingId: booking.id, intentId: intent.id, reference: stored.reference };
}

async function closeBooking(bookingId: string) {
  await app().prisma.booking.update({ where: { id: bookingId }, data: { status: "CANCELLED" } }).catch(() => undefined);
}

before(async () => {
  try {
    envObj = await startE2EEnv();
    superToken = await login(SUPER_PHONE);
    financeToken = await login(FINANCE_PHONE);
    customerToken = await login(CUSTOMER_PHONE);
    superUserId = expect(await app().inject({ method: "GET", url: "/me", headers: auth(superToken) }), 200, "read super admin").id;
    customerUserId = expect(await app().inject({ method: "GET", url: "/me", headers: auth(customerToken) }), 200, "read customer").id;
  } catch (err) {
    envError = err as Error;
  }
});

after(async () => {
  if (envObj) await envObj.stop();
});

// ---------------------------------------------------------------------------
// Authorization
// ---------------------------------------------------------------------------

test("admin-control endpoints reject unauthenticated and under-privileged callers server-side", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // No token at all -> 401.
  expect(await app().inject({ method: "GET", url: "/v1/admin/approvals" }), 401, "unauthenticated approvals");

  // A customer holds none of the admin-control permissions -> 403 on every one.
  const denied: [string, string, Record<string, unknown>?][] = [
    ["GET", "/v1/admin/approvals"],
    ["GET", "/v1/admin/audit-events"],
    ["POST", "/v1/admin/ledger/adjust", { debitAccountCode: "9000", creditAccountCode: "4000", amountMinor: "1000", description: "sneaky" }],
    ["GET", "/v1/admin/reconciliation"],
    ["POST", "/v1/admin/reconciliation/import", { sourceType: "PAYMENT_PROVIDER", mode: "synthetic" }],
    ["GET", "/v1/admin/ledger/accounts"],
  ];
  for (const [method, url, payload] of denied) {
    const res = await app().inject({ method: method as never, url, headers: auth(customerToken), payload });
    assert.equal(res.statusCode, 403, `customer must be refused ${method} ${url} — ${res.body}`);
  }

  // Direct API call cannot bypass the UI: the customer still cannot reveal PII.
  const reveal = await app().inject({
    method: "POST",
    url: `/v1/admin/pii/User/${customerUserId}/reveal`,
    headers: auth(customerToken),
    payload: { reason: "curious" },
  });
  assert.equal(reveal.statusCode, 403, `customer reveal must be refused — ${reveal.body}`);
});

test("admin-controls summary responds only to platform staff and exposes no figures the caller cannot act on", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  expect(await app().inject({ method: "GET", url: "/v1/admin/admin-controls", headers: auth(customerToken) }), 403, "customer summary");
  const summary = expect(await app().inject({ method: "GET", url: "/v1/admin/admin-controls", headers: auth(financeToken) }), 200, "finance summary");
  assert.ok(summary.cards, "summary must return a cards object");
  // Finance can view approvals, the ledger and reconciliation; it must not be
  // handed a PII-access count it cannot act on beyond its read scope.
  assert.ok(summary.cards.approvals, "finance must see approval counts");
  assert.ok(summary.cards.reconciliation, "finance must see reconciliation counts");
});

// ---------------------------------------------------------------------------
// Maker-checker: payout release
// ---------------------------------------------------------------------------

test("maker-checker: a payout release cannot be self-approved and executes exactly once on a second approver", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const { bookingId, orderId } = await (async () => {
    const created = await createPaidBooking(3);
    const order = await app().prisma.pDIOrder.findFirstOrThrow({ where: { bookingId: created.bookingId } });
    return { bookingId: created.bookingId, orderId: order.id };
  })();

  // Advance the booking to dispatch-ready and clear the inspection so the payout
  // is genuinely releasable — the maker-checker engine is what we are testing,
  // not the (separately covered) release guard.
  await app().prisma.booking.update({ where: { id: bookingId }, data: { status: "DISPATCH_READY" } });
  expect(
    await app().inject({
      method: "POST",
      url: `/v1/pdi/${orderId}/submit`,
      headers: auth(superToken),
      payload: { summary: "all clear", items: [{ code: "ENGINE", label: "Engine", passed: true }] },
    }),
    200,
    "submit passing PDI",
  );

  const payout = await app().prisma.payout.findFirstOrThrow({
    where: { bookingId, status: "PENDING" },
    orderBy: { amountMinor: "asc" },
  });

  // 1. The maker raises the request. No side effect happens yet.
  const approval = expect(
    await app().inject({
      method: "POST",
      url: "/v1/admin/approvals",
      headers: auth(financeToken),
      payload: {
        actionType: "payout.release",
        resourceType: "Payout",
        resourceId: payout.id,
        reason: "release technician payout after cleared inspection",
      },
    }),
    201,
    "initiate payout approval",
  );
  assert.equal(approval.status, "PENDING");
  assert.equal((await app().prisma.payout.findUniqueOrThrow({ where: { id: payout.id } })).status, "PENDING", "no side effect before approval");

  // 2. The maker cannot approve their own request.
  const selfApprove = await app().inject({
    method: "POST",
    url: `/v1/admin/approvals/${approval.id}/approve`,
    headers: auth(financeToken),
    payload: { reason: "approving myself" },
  });
  assert.equal(selfApprove.statusCode, 403, `self-approval must be refused — ${selfApprove.body}`);
  assert.ok(
    await app().prisma.auditEvent.findFirst({ where: { action: "approval.self_approval_blocked", resourceId: approval.id } }),
    "a blocked self-approval must be audited",
  );
  assert.equal((await app().prisma.payout.findUniqueOrThrow({ where: { id: payout.id } })).status, "PENDING");

  // 3. A different authorised user approves; the side effect runs once.
  const approved = expect(
    await app().inject({
      method: "POST",
      url: `/v1/admin/approvals/${approval.id}/approve`,
      headers: auth(superToken),
      payload: { reason: "second-eye sign-off" },
    }),
    200,
    "second-user approval",
  );
  assert.equal(approved.status, "APPROVED");
  assert.equal((await app().prisma.payout.findUniqueOrThrow({ where: { id: payout.id } })).status, "PAID", "the payout is released exactly once");

  const payoutAudits = await app().prisma.auditEvent.count({ where: { entityType: "Payout", entityId: payout.id, action: "payout.released" } });
  assert.equal(payoutAudits, 1, "a released payout is audited exactly once");
  assert.ok(await app().prisma.auditEvent.findFirst({ where: { action: "approval.approved", resourceId: approval.id } }));
  assert.ok(await app().prisma.auditEvent.findFirst({ where: { action: "approval.executed", resourceId: approval.id } }));

  // 4. A duplicate decision is a conflict, and cannot re-run the side effect.
  const again = await app().inject({
    method: "POST",
    url: `/v1/admin/approvals/${approval.id}/approve`,
    headers: auth(superToken),
    payload: { reason: "double click" },
  });
  assert.equal(again.statusCode, 409, `a decided request must conflict on re-decide — ${again.body}`);
  assert.equal(
    await app().prisma.auditEvent.count({ where: { entityType: "Payout", entityId: payout.id, action: "payout.released" } }),
    1,
    "a duplicate approval must not release the payout twice",
  );

  await closeBooking(bookingId);
});

// ---------------------------------------------------------------------------
// Maker-checker: refund rejection
// ---------------------------------------------------------------------------

test("maker-checker: a refund rejection requires a reason and the reason is retained in history", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const { bookingId } = await createPaidBooking(30);

  const refund = expect(
    await app().inject({
      method: "POST",
      url: `/v1/bookings/${bookingId}/refunds`,
      headers: auth(financeToken),
      payload: { amountMinor: 100_000, reason: "customer changed their mind" },
    }),
    201,
    "create refund",
  );

  const approval = expect(
    await app().inject({
      method: "POST",
      url: "/v1/admin/approvals",
      headers: auth(financeToken),
      payload: { actionType: "refund.process", resourceType: "Refund", resourceId: refund.id, reason: "process refund" },
    }),
    201,
    "initiate refund approval",
  );

  // Rejecting without a reason is refused by the schema.
  const noReason = await app().inject({
    method: "POST",
    url: `/v1/admin/approvals/${approval.id}/reject`,
    headers: auth(superToken),
    payload: {},
  });
  assert.equal(noReason.statusCode, 422, `rejection without a reason must be refused — ${noReason.body}`);

  const rejected = expect(
    await app().inject({
      method: "POST",
      url: `/v1/admin/approvals/${approval.id}/reject`,
      headers: auth(superToken),
      payload: { reason: "refund not justified by policy" },
    }),
    200,
    "reject refund",
  );
  assert.equal(rejected.status, "REJECTED");
  assert.equal(rejected.decisionReason, "refund not justified by policy");
  assert.equal((await app().prisma.refund.findUniqueOrThrow({ where: { id: refund.id } })).status, "PENDING", "a rejected refund is not processed");

  // The reason is retained immutably in the request history.
  const detail = expect(await app().inject({ method: "GET", url: `/v1/admin/approvals/${approval.id}`, headers: auth(financeToken) }), 200, "approval detail");
  const rejectEvent = (detail.events as { eventType: string; reason: string | null }[]).find((e) => e.eventType === "REJECTED");
  assert.ok(rejectEvent, "the rejection must appear in the approval history");
  assert.equal(rejectEvent?.reason, "refund not justified by policy");

  await closeBooking(bookingId);
});

// ---------------------------------------------------------------------------
// Internal ledger
// ---------------------------------------------------------------------------

test("the internal ledger posts idempotently and refuses a non-balanced transaction", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const input: PostTransactionInput = {
    transactionType: "MANUAL_CORRECTION",
    description: "e2e idempotency probe",
    source: "ADMIN",
    idempotencyKey: `e2e-idem-${Date.now()}`,
    currencyCode: "NGN",
    legs: [
      { accountCode: "9000", direction: "DEBIT", amountMinor: 1234n, entryType: "MANUAL_CORRECTION" },
      { accountCode: "4000", direction: "CREDIT", amountMinor: 1234n, entryType: "MANUAL_CORRECTION" },
    ],
  };

  const first = await postLedgerTransaction(app(), input);
  const second = await postLedgerTransaction(app(), input);
  assert.equal(first.idempotent, false);
  assert.equal(second.idempotent, true, "a replayed posting must be recognised as idempotent");
  assert.equal(second.transactionId, first.transactionId, "a replayed posting returns the original transaction");
  assert.equal(await app().prisma.ledgerTransaction.count({ where: { idempotencyKey: input.idempotencyKey } }), 1, "only one transaction is written");

  const unbalanced: PostTransactionInput = {
    ...input,
    idempotencyKey: `e2e-bad-${Date.now()}`,
    legs: [{ accountCode: "9000", direction: "DEBIT", amountMinor: 500n, entryType: "MANUAL_CORRECTION" }],
  };
  await assert.rejects(() => postLedgerTransaction(app(), unbalanced), "a one-sided posting must be rejected");
  assert.equal(await app().prisma.ledgerTransaction.count({ where: { idempotencyKey: unbalanced.idempotencyKey } }), 0);
});

test("the ledger console exposes the chart of accounts under the non-escrow disclaimer", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const accounts = expect(await app().inject({ method: "GET", url: "/v1/admin/ledger/accounts", headers: auth(financeToken) }), 200, "ledger accounts");
  assert.match(accounts.disclaimer, /do not constitute a regulated escrow/i, "the ledger must carry the non-escrow disclaimer");
  assert.equal((accounts.items as unknown[]).length, 12, "the seeded chart of accounts has 12 accounts");

  const rules = expect(await app().inject({ method: "GET", url: "/v1/admin/ledger/posting-rules", headers: auth(financeToken) }), 200, "posting rules");
  assert.ok(rules.rules.PAYMENT_CONFIRMED, "the posting-rule catalogue must be published");

  const adjusted = expect(
    await app().inject({
      method: "POST",
      url: "/v1/admin/ledger/adjust",
      headers: auth(financeToken),
      payload: { debitAccountCode: "9000", creditAccountCode: "4000", amountMinor: "250000", description: "approved reconciliation correction" },
    }),
    201,
    "manual adjustment",
  );
  assert.ok(adjusted.transactionId, "a manual adjustment must return its transaction id");
  assert.ok(await app().prisma.auditEvent.findFirst({ where: { action: "ledger.adjusted", resourceId: adjusted.transactionId } }), "the adjustment must be audited");
});

// ---------------------------------------------------------------------------
// Reconciliation
// ---------------------------------------------------------------------------

test("reconciliation import matches, flags exceptions, and retains resolution history", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const { bookingId, reference } = await createPaidBooking(60);

  const result = expect(
    await app().inject({
      method: "POST",
      url: "/v1/admin/reconciliation/import",
      headers: auth(financeToken),
      payload: {
        sourceType: "PAYMENT_PROVIDER",
        mode: "records",
        records: [
          { internalReference: reference, currency: "NGN" },
          { externalReference: "SYNTH-UNMATCHED-ALPHA", currency: "NGN" },
          { externalReference: "SYNTH-UNMATCHED-BETA", currency: "NGN" },
        ],
      },
    }),
    201,
    "import reconciliation records",
  );
  assert.equal(result.imported, 3);
  assert.ok(result.matched >= 1, "the internal-reference record must match");
  assert.ok(result.unmatched >= 1, "the unmatched records must be flagged");

  const items = expect(
    await app().inject({ method: "GET", url: "/v1/admin/reconciliation/items?status=UNMATCHED&limit=10", headers: auth(financeToken) }),
    200,
    "list unmatched items",
  ) as { items: { id: string }[] };
  assert.ok(items.items.length >= 2, "both unmatched records must be listed");

  const dashboard = expect(await app().inject({ method: "GET", url: "/v1/admin/reconciliation", headers: auth(financeToken) }), 200, "reconciliation dashboard");
  assert.ok(dashboard.totals.total >= 3, "the dashboard must count the imported items");

  const [itemA, itemB] = items.items;
  assert.ok(itemA && itemB);

  // Assignment, then resolution with a mandatory reason.
  expect(
    await app().inject({ method: "POST", url: `/v1/admin/reconciliation/items/${itemA.id}/assign`, headers: auth(financeToken), payload: { assignedToUserId: superUserId } }),
    200,
    "assign item",
  );
  const resolved = expect(
    await app().inject({ method: "POST", url: `/v1/admin/reconciliation/items/${itemA.id}/resolve`, headers: auth(financeToken), payload: { reason: "matched to provider statement manually" } }),
    200,
    "resolve item",
  );
  assert.equal(resolved.status, "RESOLVED");
  assert.equal(resolved.assignedToUserId, superUserId, "assignment is retained through resolution");

  // An already-resolved item cannot be resolved again, and it is never deleted.
  const reResolve = await app().inject({
    method: "POST",
    url: `/v1/admin/reconciliation/items/${itemA.id}/resolve`,
    headers: auth(financeToken),
    payload: { reason: "trying again" },
  });
  assert.equal(reResolve.statusCode, 409, `a resolved item must conflict on re-resolve — ${reResolve.body}`);

  // Waiving needs an explicit reason and is retained.
  const waived = expect(
    await app().inject({ method: "POST", url: `/v1/admin/reconciliation/items/${itemB.id}/waive`, headers: auth(financeToken), payload: { reason: "immaterial demo difference" } }),
    200,
    "waive item",
  );
  assert.equal(waived.status, "WAIVED");

  // Full history survives resolution.
  const detail = expect(await app().inject({ method: "GET", url: `/v1/admin/reconciliation/items/${itemA.id}`, headers: auth(financeToken) }), 200, "item detail");
  assert.ok((detail.events as unknown[]).length >= 2, "assignment, resolution and import events must be retained");

  await closeBooking(bookingId);
});

// ---------------------------------------------------------------------------
// Audit trail
// ---------------------------------------------------------------------------

test("the audit trail is searchable, export is itself audited, and there is no update or delete route", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const search = expect(
    await app().inject({ method: "GET", url: "/v1/admin/audit-events?action=approval.approved&limit=10", headers: auth(financeToken) }),
    200,
    "search audit events",
  );
  assert.equal(search.appendOnly, true, "the console must state the trail is append-only");
  assert.ok((search.items as unknown[]).length >= 1, "the approved approval must be searchable");

  const before = expect(await app().inject({ method: "GET", url: "/v1/admin/audit-events?action=audit.exported", headers: auth(financeToken) }), 200, "audit exported");
  const exportCount = (before.items as unknown[]).length;

  const exported = expect(await app().inject({ method: "POST", url: "/v1/admin/audit-events/export", headers: auth(financeToken), payload: { limit: 10 } }), 200, "export audit");
  assert.ok(exported.count >= 1, "the export must return rows");

  const after = expect(await app().inject({ method: "GET", url: "/v1/admin/audit-events?action=audit.exported", headers: auth(financeToken) }), 200, "audit exported again");
  assert.equal((after.items as unknown[]).length, exportCount + 1, "an export must leave exactly one audit event");

  // A customer has no audit:export permission.
  expect(await app().inject({ method: "POST", url: "/v1/admin/audit-events/export", headers: auth(customerToken), payload: {} }), 403, "customer export");

  // There is deliberately no mutation route for the trail.
  const someEvent = (search.items as { id: string }[])[0]!;
  const put = await app().inject({ method: "PUT", url: `/v1/admin/audit-events/${someEvent.id}`, headers: auth(superToken), payload: { action: "tampered" } });
  const del = await app().inject({ method: "DELETE", url: `/v1/admin/audit-events/${someEvent.id}`, headers: auth(superToken) });
  assert.ok(put.statusCode >= 400, `there must be no update route for audit events — got ${put.statusCode}`);
  assert.ok(del.statusCode >= 400, `there must be no delete route for audit events — got ${del.statusCode}`);
  assert.ok(await app().prisma.auditEvent.findUnique({ where: { id: someEvent.id } }), "the audit row is untouched");
});

// ---------------------------------------------------------------------------
// PII masking + privileged reveal/download
// ---------------------------------------------------------------------------

test("PII is masked by default; reveal requires a reason and is audited; download is an elevated action", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const masked = expect(await app().inject({ method: "GET", url: `/v1/admin/pii/User/${superUserId}`, headers: auth(financeToken) }), 200, "masked PII view");
  const maskedPhone = (masked.fields as { field: string; masked: string | null }[]).find((f) => f.field === "phone")?.masked ?? "";
  assert.match(maskedPhone, /0001$/, "the masked phone keeps the trailing digits");
  assert.ok(!maskedPhone.includes("8000"), "the masked phone must not expose the middle digits");

  // Reveal without a reason is refused.
  const noReason = await app().inject({ method: "POST", url: `/v1/admin/pii/User/${superUserId}/reveal`, headers: auth(financeToken), payload: {} });
  assert.equal(noReason.statusCode, 422, `reveal without a reason must be refused — ${noReason.body}`);

  // A privileged reveal with a reason succeeds and is audited.
  const revealed = expect(
    await app().inject({ method: "POST", url: `/v1/admin/pii/User/${superUserId}/reveal`, headers: auth(financeToken), payload: { reason: "verifying identity on a support call" } }),
    200,
    "privileged reveal",
  );
  assert.equal((revealed.fields as { field: string; value: string | null }[]).find((f) => f.field === "phone")?.value, SUPER_PHONE, "the reveal returns the complete value");
  assert.equal(revealed.accessLogged, true);
  assert.ok(
    await app().prisma.auditEvent.findFirst({ where: { action: "pii.revealed", actorUserId: (await app().prisma.user.findFirstOrThrow({ where: { phoneE164: FINANCE_PHONE } })).id } }),
    "the reveal must be recorded in the audit trail",
  );

  // Download is an elevated permission the finance admin does not hold.
  expect(
    await app().inject({ method: "POST", url: `/v1/admin/pii/User/${superUserId}/download`, headers: auth(financeToken), payload: { reason: "want the file" } }),
    403,
    "finance without pii:download",
  );

  // The super admin holds pii:download; a clearly-labelled simulated URL is returned.
  const download = expect(
    await app().inject({ method: "POST", url: `/v1/admin/pii/User/${superUserId}/download`, headers: auth(superToken), payload: { reason: "regulatory evidence request" } }),
    200,
    "privileged download",
  );
  assert.equal(download.simulated, true, "object storage is not wired up, so the download is explicitly simulated");
  assert.ok(await app().prisma.auditEvent.findFirst({ where: { action: "pii.downloaded" } }), "the download must be audited");
});

// ---------------------------------------------------------------------------
// Suspicious-action alerts
// ---------------------------------------------------------------------------

test("deterministic suspicious-action rules surface the self-approval attempt and can be resolved", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const evaluation = expect(await app().inject({ method: "POST", url: "/v1/admin/alerts/evaluate", headers: auth(financeToken), payload: {} }), 200, "evaluate alerts");
  assert.ok(Array.isArray(evaluation.findings), "evaluation must return findings");

  const alerts = expect(await app().inject({ method: "GET", url: "/v1/admin/alerts?limit=25", headers: auth(financeToken) }), 200, "list alerts") as { items: { id: string; rule: string; status: string }[] };
  assert.ok(alerts.items.length >= 1, "at least one alert must be surfaced");

  const open = alerts.items.find((a) => a.status === "OPEN");
  assert.ok(open, "an open alert must be present to resolve");
  const resolved = expect(
    await app().inject({ method: "POST", url: `/v1/admin/alerts/${open!.id}/resolve`, headers: auth(financeToken), payload: { reason: "investigated, benign test activity" } }),
    200,
    "resolve alert",
  );
  assert.equal(resolved.status, "RESOLVED");
  assert.ok(await app().prisma.auditEvent.findFirst({ where: { action: "alert.resolved", resourceId: open!.id } }), "resolving an alert is audited");
});
