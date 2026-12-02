import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * End-to-end regression harness (brief §2.2). Locks the happy path the platform
 * has today — supplier onboarding through settlement — so later milestones
 * cannot silently break it.
 *
 * Deterministic IDs come from the seed: `machine_demo_cat320` is owner-mandated
 * (min 3 rental days) with operator/lowbed/technician attached.
 */

const CUSTOMER_PHONE = "+2348000000002";
const ADMIN_PHONE = "+2348000000001";
// A second platform finance user, distinct from the admin, so a payout release
// above the approval threshold can be signed off by a different user (Workstream F).
const FINANCE_PHONE = "+2348000000012";

const MACHINE_ID = "machine_demo_cat320";
const OPERATOR_ID = "operator_demo_cat320";
const LOWBED_ID = "lowbed_demo_01";
const TECHNICIAN_ID = "technician_demo_01";

let envObj: E2EEnv | null = null;
let envError: Error | null = null;

// Shared state across the sequential tests.
let customerToken = "";
let adminToken = "";
let financeToken = "";
let quoteId = "";
let bookingId = "";
let bookingReference = "";
let paymentIntentId = "";
let paymentReference = "";
let pdiOrderId = "";

function app(): FastifyInstance {
  assert.ok(envObj, "e2e environment must be started");
  return envObj.app;
}

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

function expect(res: LightMyRequestResponse, status: number, ctx: string): any {
  assert.equal(
    res.statusCode,
    status,
    `${ctx}: expected ${status}, got ${res.statusCode} — ${res.body}`,
  );
  return res.statusCode === 204 ? null : res.json();
}

async function login(phone: string): Promise<string> {
  const otpReq = await app().inject({
    method: "POST",
    url: "/auth/request-otp",
    payload: { phone },
  });
  const otp = expect(otpReq, 200, "request-otp");
  assert.ok(otp.devCode, "OTP must be echoed in local/test environments");

  const verify = await app().inject({
    method: "POST",
    url: "/auth/verify-otp",
    payload: { phone, code: otp.devCode },
  });
  const body = expect(verify, 200, "verify-otp");
  assert.ok(body.tokens?.accessToken, "login must return an access token");
  return body.tokens.accessToken as string;
}

before(async () => {
  try {
    envObj = await startE2EEnv();
  } catch (err) {
    envError = err as Error;
  }
});

after(async () => {
  if (envObj) await envObj.stop();
});

test("supplier onboarding → configuration → hold → booking → confirm → pay → PDI → dispatch → check-in → settlement", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // --- Authentication (real OTP flow over the seeded users) -----------------
  customerToken = await login(CUSTOMER_PHONE);
  adminToken = await login(ADMIN_PHONE);
  financeToken = await login(FINANCE_PHONE);

  // --- Customer configurator (Phase 4) -------------------------------------
  const quote = expect(
    await app().inject({ method: "POST", url: "/v1/quotes", headers: auth(customerToken), payload: {} }),
    201,
    "create quote",
  );
  quoteId = quote.id;
  assert.ok(quoteId);

  const startAt = new Date(Date.now() + 3 * 86_400_000);
  const endAt = new Date(startAt.getTime() + 3 * 86_400_000);

  const configured = expect(
    await app().inject({
      method: "PATCH",
      url: `/v1/quotes/${quoteId}`,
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
        technicianProfileId: TECHNICIAN_ID,
      },
    }),
    200,
    "configure quote",
  );
  assert.deepEqual(configured.issues, [], `configuration issues: ${JSON.stringify(configured.issues)}`);
  assert.ok(configured.pricing, "a bookable quote must produce a price");
  assert.ok(Number(configured.pricing.customerTotalMinor) > 0, "customer total must be positive");

  const availability = expect(
    await app().inject({ method: "GET", url: `/v1/quotes/${quoteId}/availability`, headers: auth(customerToken) }),
    200,
    "availability",
  );
  assert.equal(availability.available, true);

  // --- Temporary hold (Phase 5) --------------------------------------------
  const hold = expect(
    await app().inject({ method: "POST", url: `/v1/quotes/${quoteId}/hold`, headers: auth(customerToken), payload: {} }),
    201,
    "create hold",
  );
  assert.equal(hold.status, "ACTIVE");
  assert.ok(new Date(hold.expiresAt).getTime() > Date.now(), "hold must expire in the future");

  // --- Booking creation + ping-to-confirm ----------------------------------
  const booking = expect(
    await app().inject({
      method: "POST",
      url: "/v1/bookings",
      headers: auth(customerToken),
      payload: { quoteId },
    }),
    201,
    "create booking",
  );
  bookingId = booking.id;
  bookingReference = booking.reference;
  assert.equal(booking.status, "PENDING_CONFIRMATION");
  assert.ok(booking.participants.length >= 2, "mandatory parties must be pinged");
  assert.equal(booking.milestones.length, 12, "the 12-step dispatch chain must be seeded");

  for (const participant of booking.participants as { id: string; partyType: string }[]) {
    expect(
      await app().inject({
        method: "POST",
        url: `/v1/bookings/${bookingId}/participants/${participant.id}/confirm`,
        headers: auth(customerToken),
        payload: { decision: "CONFIRM" },
      }),
      200,
      `confirm ${participant.partyType}`,
    );
  }

  const afterConfirm = expect(
    await app().inject({ method: "GET", url: `/v1/bookings/${bookingId}`, headers: auth(customerToken) }),
    200,
    "read booking after confirm",
  );
  assert.equal(afterConfirm.status, "AWAITING_PAYMENT", "all parties confirmed ⇒ awaiting payment");

  // --- Payment (Phase 5b) — payment held pending fulfilment -----------------
  const intent = expect(
    await app().inject({
      method: "POST",
      url: `/v1/bookings/${bookingId}/payment-intent`,
      headers: auth(customerToken),
      payload: {},
    }),
    201,
    "create payment intent",
  );
  paymentIntentId = intent.id;
  paymentReference = intent.reference;
  assert.ok(intent.authorizationUrl, "intent must carry a checkout URL");

  const verified = expect(
    await app().inject({
      method: "POST",
      url: `/v1/payments/intents/${paymentIntentId}/verify`,
      headers: auth(customerToken),
      payload: {},
    }),
    200,
    "verify payment",
  );
  assert.equal(verified.status, "SUCCESS");

  let paid = expect(
    await app().inject({ method: "GET", url: `/v1/bookings/${bookingId}`, headers: auth(customerToken) }),
    200,
    "read booking after payment",
  );
  // The quote included PDI, so payment automatically raises the inspection and
  // moves the booking into PDI_PENDING (brief §4) rather than leaving it PAID.
  assert.equal(paid.status, "PDI_PENDING");
  assert.ok(paid.invoices.length >= 1, "an invoice must be issued on payment");

  // The forced PDI order must exist without anyone scheduling it by hand.
  const autoPdi = await app().prisma.pDIOrder.findFirst({ where: { bookingId } });
  assert.ok(autoPdi, "a PDI-required booking must have its inspection auto-created on payment");
  assert.equal(autoPdi.status, "SCHEDULED");

  const ledgerAfterPay = expect(
    await app().inject({ method: "GET", url: `/v1/bookings/${bookingId}/ledger`, headers: auth(adminToken) }),
    200,
    "ledger after payment",
  );
  const entryTypes = (ledgerAfterPay.items as { entryType: string }[]).map((e) => e.entryType);
  assert.ok(entryTypes.includes("CUSTOMER_CHARGE"), "customer charge must be posted to the ledger");

  // --- PDI (Phase 6) --------------------------------------------------------
  const pdi = expect(
    await app().inject({
      method: "POST",
      url: `/v1/bookings/${bookingId}/pdi`,
      headers: auth(adminToken),
      payload: { technicianProfileId: TECHNICIAN_ID },
    }),
    201,
    "schedule PDI",
  );
  pdiOrderId = pdi.id;

  let afterPdiScheduled = expect(
    await app().inject({ method: "GET", url: `/v1/bookings/${bookingId}`, headers: auth(adminToken) }),
    200,
    "read booking after PDI scheduled",
  );
  assert.equal(afterPdiScheduled.status, "PDI_PENDING");

  const pdiResult = expect(
    await app().inject({
      method: "POST",
      url: `/v1/pdi/${pdiOrderId}/submit`,
      headers: auth(adminToken),
      payload: {
        summary: "All checks passed",
        items: [
          { code: "ENGINE", label: "Engine & hydraulics", passed: true },
          { code: "UNDERCARRIAGE", label: "Undercarriage", passed: true },
        ],
      },
    }),
    200,
    "submit PDI",
  );
  assert.equal(pdiResult.status, "PASSED");

  let afterPdi = expect(
    await app().inject({ method: "GET", url: `/v1/bookings/${bookingId}`, headers: auth(adminToken) }),
    200,
    "read booking after PDI passed",
  );
  assert.equal(afterPdi.status, "DISPATCH_READY");

  // --- Dispatch milestones (Phase 6) ---------------------------------------
  const chain: [string, string][] = [
    ["MACHINE_DEPARTED", "IN_TRANSIT"],
    ["MACHINE_ARRIVED", "DELIVERED"],
    ["RENTAL_ACTIVE", "ACTIVE"],
  ];
  for (const [step, expectedStatus] of chain) {
    expect(
      await app().inject({
        method: "POST",
        url: `/v1/bookings/${bookingId}/milestones/${step}/complete`,
        headers: auth(adminToken),
        payload: {},
      }),
      200,
      `milestone ${step}`,
    );
    const current = expect(
      await app().inject({ method: "GET", url: `/v1/bookings/${bookingId}`, headers: auth(adminToken) }),
      200,
      `status after ${step}`,
    );
    assert.equal(current.status, expectedStatus, `milestone ${step} should advance the booking`);
  }

  // --- Daily check-in (Phase 6 / §13 low-bandwidth path) -------------------
  expect(
    await app().inject({
      method: "POST",
      url: `/v1/bookings/${bookingId}/check-ins`,
      headers: auth(adminToken),
      payload: { occurredOn: new Date().toISOString(), status: "ACTIVE_WORK", hoursWorked: 8 },
    }),
    201,
    "daily check-in",
  );

  // --- Completion -----------------------------------------------------------
  for (const toStatus of ["COMPLETION_PENDING", "COMPLETED"]) {
    expect(
      await app().inject({
        method: "POST",
        url: `/v1/bookings/${bookingId}/override`,
        headers: auth(adminToken),
        payload: { toStatus, reason: "e2e happy path completion" },
      }),
      200,
      `override to ${toStatus}`,
    );
  }

  const completed = expect(
    await app().inject({ method: "GET", url: `/v1/bookings/${bookingId}`, headers: auth(adminToken) }),
    200,
    "final booking",
  );
  assert.equal(completed.status, "COMPLETED");
  assert.ok(completed.timeline.completedAt, "completedAt must be stamped");

  // --- Settlement / payouts (Phase 5b, §9) ---------------------------------
  const payouts = expect(
    await app().inject({ method: "GET", url: "/v1/payouts", headers: auth(adminToken) }),
    200,
    "list payouts",
  );
  const pending = (payouts.items as { id: string; status: string; payeeType: string }[]).filter(
    (p) => p.status === "PENDING",
  );
  assert.ok(pending.length > 0, "payment capture must raise payout obligations");
  assert.ok(pending.some((p) => p.payeeType === "SUPPLIER"), "supplier payout obligation must exist");

  for (const payout of pending) {
    // Releases at or above the approval threshold need a second, different
    // approver (Workstream F); smaller payouts settle in a single call.
    const first = await app().inject({
      method: "POST",
      url: `/v1/payouts/${payout.id}/release`,
      headers: auth(adminToken),
      payload: { reason: "e2e settlement" },
    });
    if (first.statusCode === 200) continue;

    assert.equal(
      first.statusCode,
      409,
      `release payout ${payout.id}: expected 200 or 409, got ${first.statusCode} — ${first.body}`,
    );
    expect(
      await app().inject({
        method: "POST",
        url: `/v1/payouts/${payout.id}/approve`,
        headers: auth(financeToken),
        payload: {},
      }),
      200,
      `approve payout ${payout.id}`,
    );
    expect(
      await app().inject({
        method: "POST",
        url: `/v1/payouts/${payout.id}/release`,
        headers: auth(adminToken),
        payload: { reason: "e2e settlement" },
      }),
      200,
      `release payout ${payout.id}`,
    );
  }

  const ledgerFinal = expect(
    await app().inject({ method: "GET", url: `/v1/bookings/${bookingId}/ledger`, headers: auth(adminToken) }),
    200,
    "final ledger",
  );
  const finalTypes = (ledgerFinal.items as { entryType: string }[]).map((e) => e.entryType);
  assert.ok(finalTypes.includes("PAYOUT"), "released payouts must be posted to the ledger");
});

test("re-issuing the same booking request does not create a duplicate", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // The original booking defaulted its idempotency key to the quote id, so a
  // retried request for the same quote must return the same booking.
  const replay = expect(
    await app().inject({
      method: "POST",
      url: "/v1/bookings",
      headers: auth(customerToken),
      payload: { quoteId },
    }),
    200,
    "replay booking creation",
  );

  assert.equal(replay.duplicate, true, "replayed booking request must be flagged as a duplicate");
  assert.equal(replay.id, bookingId, "replayed request must return the original booking");
});

test("a replayed payment webhook is acknowledged as a duplicate without double-posting", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const body = {
    event: "charge.success",
    data: { reference: paymentReference, status: "success", amount: 0, currency: "NGN" },
  };

  const first = expect(
    await app().inject({ method: "POST", url: "/webhooks/paystack", payload: body }),
    200,
    "first webhook",
  );
  assert.equal(first.ok, true);

  const second = expect(
    await app().inject({ method: "POST", url: "/webhooks/paystack", payload: body }),
    200,
    "replayed webhook",
  );
  assert.equal(second.duplicate, true, "replayed webhook must be recognised as a duplicate");
});

test("the background queue runs a job to completion and dedupes by idempotency key", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const first = await app().jobs.enqueue({
    type: "sweep.quote_expiry",
    idempotencyKey: "e2e:dedupe-check",
  });
  const second = await app().jobs.enqueue({
    type: "sweep.quote_expiry",
    idempotencyKey: "e2e:dedupe-check",
  });
  assert.equal(first.id, second.id, "a duplicate idempotency key must reuse the existing job");

  const processed = await app().jobs.runOnce();
  assert.ok(processed >= 1, "the worker must claim at least the enqueued job");

  const row = await app().prisma.backgroundJob.findUnique({ where: { id: first.id } });
  assert.equal(row?.status, "SUCCEEDED", "the job must be marked succeeded");
  assert.ok((row?.attempts ?? 0) >= 1, "the attempt must be counted");
});

test("the hold-expiry sweep expires an overdue hold and its quote", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const quote = expect(
    await app().inject({ method: "POST", url: "/v1/quotes", headers: auth(customerToken), payload: {} }),
    201,
    "sweep quote",
  );

  const startAt = new Date(Date.now() + 30 * 86_400_000);
  const endAt = new Date(startAt.getTime() + 3 * 86_400_000);
  expect(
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
      },
    }),
    200,
    "configure sweep quote",
  );

  const hold = expect(
    await app().inject({ method: "POST", url: `/v1/quotes/${quote.id}/hold`, headers: auth(customerToken), payload: {} }),
    201,
    "sweep hold",
  );
  assert.equal(hold.status, "ACTIVE");

  // Force the hold overdue, then let the durable sweep expire it.
  await app().prisma.availabilityHold.update({
    where: { id: hold.id },
    data: { expiresAt: new Date(Date.now() - 60_000) },
  });
  await app().jobs.enqueue({ type: "sweep.hold_expiry" });
  await app().jobs.runOnce();

  const sweptHold = await app().prisma.availabilityHold.findUnique({ where: { id: hold.id } });
  assert.equal(sweptHold?.status, "EXPIRED", "the overdue hold must be expired");

  const sweptQuote = await app().prisma.quoteSession.findUnique({ where: { id: quote.id } });
  assert.equal(sweptQuote?.status, "EXPIRED", "the quote behind the hold must be expired");
});

// --- Object storage (Workstream C) -----------------------------------------

// A 1×1 PNG: magic bytes 89 50 4E 47 give it a real image signature.
const PNG_1X1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQDJ/pLvAAAAAElFTkSuQmCC";
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString("base64");
const EICAR =
  "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n", "latin1").toString("base64");

test("an upload is validated, scanned, stored and served via a signed URL", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const asset = expect(
    await app().inject({
      method: "POST",
      url: "/v1/assets",
      headers: auth(customerToken),
      payload: { kind: "PHOTO", fileName: "site.png", mimeType: "image/png", dataBase64: PNG_1X1 },
    }),
    201,
    "photo upload",
  );
  assert.equal(asset.scanStatus, "CLEAN", "the built-in scanner must pass a valid image");

  const signed = expect(
    await app().inject({ method: "GET", url: `/v1/assets/${asset.id}/url`, headers: auth(customerToken) }),
    200,
    "signed url",
  );
  assert.ok(signed.url.includes("/v1/storage/objects/"), "local driver must return a self-hosted signed URL");

  // The signed URL must be usable without a session (it is the authorisation).
  const target = new URL(signed.url);
  const download = await app().inject({ method: "GET", url: `${target.pathname}${target.search}` });
  assert.equal(download.statusCode, 200, `signed download must succeed — ${download.body}`);
  assert.equal(download.headers["content-type"], "image/png");
  assert.equal(download.rawPayload.length, Buffer.from(PNG_1X1, "base64").length);

  // A tampered signature must be refused.
  const tampered = target.search.replace(/sig=[^&]+/, "sig=deadbeef");
  const bad = await app().inject({ method: "GET", url: `${target.pathname}${tampered}` });
  assert.equal(bad.statusCode, 403, "a tampered signed URL must be rejected");
});

test("an upload whose bytes contradict its declared type is rejected", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const res = await app().inject({
    method: "POST",
    url: "/v1/assets",
    headers: auth(customerToken),
    payload: { kind: "PHOTO", fileName: "sneaky.png", mimeType: "image/png", dataBase64: JPEG_HEADER },
  });
  assert.equal(res.statusCode, 400, "content/declared-type mismatch must be rejected");
});

test("a file that fails the malware scan is rejected", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const res = await app().inject({
    method: "POST",
    url: "/v1/assets",
    headers: auth(customerToken),
    payload: {
      kind: "DOCUMENT",
      fileName: "malware.pdf",
      mimeType: "application/pdf",
      dataBase64: Buffer.from(EICAR, "latin1").toString("base64"),
    },
  });
  assert.equal(res.statusCode, 400, "an infected upload must be rejected");
});

test("a KYC document requires authentication to read", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const doc = expect(
    await app().inject({
      method: "POST",
      url: "/v1/assets",
      headers: auth(customerToken),
      payload: { kind: "DOCUMENT", fileName: "cac.pdf", mimeType: "application/pdf", dataBase64: PDF },
    }),
    201,
    "document upload",
  );

  const anon = await app().inject({ method: "GET", url: `/v1/assets/${doc.id}/content` });
  assert.equal(anon.statusCode, 401, "anonymously reading a private document must be refused");
});

// --- Admin command centre (Workstream D) -----------------------------------

test("the command centre exposes a permission-scoped exception overview and queue", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const overview = expect(
    await app().inject({ method: "GET", url: "/v1/admin/overview", headers: auth(adminToken) }),
    200,
    "admin overview",
  );
  assert.ok(Array.isArray(overview.exceptions), "overview must return exception counts");
  assert.equal(typeof overview.total, "number");
  assert.ok(["critical", "warning", "info"].every((s) => typeof overview.bySeverity[s] === "number"));

  const queue = expect(
    await app().inject({ method: "GET", url: "/v1/admin/exceptions?limit=50", headers: auth(adminToken) }),
    200,
    "admin exceptions",
  );
  assert.ok(Array.isArray(queue.items), "exception queue must return items");
  for (const item of queue.items as { kind: string; href: string; severity: string }[]) {
    assert.ok(item.kind && item.href && item.severity, "each exception row must be actionable");
  }
});

test("the finance workstation reports escrow, payouts and reconciliation", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const finance = expect(
    await app().inject({ method: "GET", url: "/v1/admin/finance", headers: auth(adminToken) }),
    200,
    "admin finance",
  );
  assert.ok(finance.escrow && typeof finance.escrow.heldMinor === "string", "escrow position must be reported");
  assert.ok(Array.isArray(finance.payouts.awaitingRelease.items));
  assert.ok(Array.isArray(finance.refunds.pending.items));
  assert.equal(typeof finance.reconciliation.flaggedBookings, "number");
});

test("the compliance workstation lists supply verification and document queues", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const compliance = expect(
    await app().inject({ method: "GET", url: "/v1/admin/compliance", headers: auth(adminToken) }),
    200,
    "admin compliance",
  );
  assert.ok(Array.isArray(compliance.suppliers.items));
  assert.ok(Array.isArray(compliance.documents.items));

  const config = expect(
    await app().inject({ method: "GET", url: "/v1/admin/config", headers: auth(adminToken) }),
    200,
    "admin config",
  );
  assert.ok(Array.isArray(config.cities) && config.cities.length >= 1, "territories are configuration data");
});

test("command-centre workstations are refused to callers without the permission", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  for (const url of ["/v1/admin/overview", "/v1/admin/exceptions", "/v1/admin/finance", "/v1/admin/compliance"]) {
    const res = await app().inject({ method: "GET", url, headers: auth(customerToken) });
    assert.equal(res.statusCode, 403, `${url} must require a platform permission`);
  }
});

// --- Financial dual control + reconciliation (Workstream F) -----------------

test("a payout at the approval threshold needs a different second approver", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // A fresh, above-threshold payout obligation on the settled booking.
  const payout = await app().prisma.payout.create({
    data: {
      bookingId,
      payeeType: "SUPPLIER",
      amountMinor: 80_000_000n, // ₦800,000 — above the 50,000,000 default threshold
      currencyCode: "NGN",
      status: "PENDING",
    },
  });

  // The first caller records the request but cannot release without a sign-off.
  const refused = await app().inject({
    method: "POST",
    url: `/v1/payouts/${payout.id}/release`,
    headers: auth(adminToken),
    payload: { reason: "dual control e2e" },
  });
  assert.equal(refused.statusCode, 409, `unapproved release must be refused — ${refused.body}`);

  // The requester cannot approve their own payout.
  const selfApprove = await app().inject({
    method: "POST",
    url: `/v1/payouts/${payout.id}/approve`,
    headers: auth(adminToken),
    payload: {},
  });
  assert.equal(selfApprove.statusCode, 403, "a requester must not approve their own payout");

  // A different finance approver signs off, then the release succeeds.
  expect(
    await app().inject({
      method: "POST",
      url: `/v1/payouts/${payout.id}/approve`,
      headers: auth(financeToken),
      payload: {},
    }),
    200,
    "second approver sign-off",
  );

  const released = expect(
    await app().inject({
      method: "POST",
      url: `/v1/payouts/${payout.id}/release`,
      headers: auth(adminToken),
      payload: { reason: "dual control e2e" },
    }),
    200,
    "release after approval",
  );
  assert.equal(released.status, "PAID");
  assert.notEqual(released.approvedById, released.requestedById, "approver and requester must differ");
});

test("reconciliation reports a paid payout that has no ledger backing", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // A payout marked PAID with no matching ledger debit — a posting that was
  // lost. The balance can still look fine, so only reconciliation catches it.
  await app().prisma.payout.create({
    data: {
      bookingId,
      payeeType: "SUPPLIER",
      amountMinor: 1_000_000n,
      currencyCode: "NGN",
      status: "PAID",
      paidAt: new Date(),
    },
  });

  const { reconciliationFindings } = await import("../../src/modules/reporting/service.js");
  const recon = await reconciliationFindings(app());
  assert.ok(
    recon.findings.some((f) => f.kind === "payout_without_ledger" && f.bookingId === bookingId),
    "a paid payout with no ledger debit must be flagged",
  );

  const finance = expect(
    await app().inject({ method: "GET", url: "/v1/admin/finance", headers: auth(adminToken) }),
    200,
    "finance after drift",
  );
  assert.ok(
    (finance.reconciliation.findings as { kind: string }[]).some((f) => f.kind === "payout_without_ledger"),
    "the finance workstation must surface reconciliation findings",
  );
});
