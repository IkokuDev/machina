import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * End-to-end coverage for the low-bandwidth / offline slice (Workstream J):
 * an idempotent batch sync of check-ins captured while out of coverage, the
 * late-sync flag, and the signature-verified inbound SMS fallback.
 */

const CUSTOMER_PHONE = "+2348000000002";
const ADMIN_PHONE = "+2348000000001";
const MACHINE_ID = "machine_demo_cat320";
const OPERATOR_ID = "operator_demo_cat320";

const SMS_SECRET = "e2e-sms-webhook-secret-value";

let envObj: E2EEnv | null = null;
let envError: Error | null = null;

let customerToken = "";
let adminToken = "";
let bookingId = "";
let bookingReference = "";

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
  const otpReq = await app().inject({ method: "POST", url: "/auth/request-otp", payload: { phone } });
  const otp = expect(otpReq, 200, "request-otp");
  assert.ok(otp.devCode, "OTP must be echoed in local/test environments");
  const verify = await app().inject({
    method: "POST",
    url: "/auth/verify-otp",
    payload: { phone, code: otp.devCode },
  });
  return expect(verify, 200, "verify-otp").tokens.accessToken as string;
}

/** A form-encoded SMS webhook body plus its HMAC-SHA256 signature. */
function signedSms(fields: Record<string, string>): { raw: string; signature: string } {
  const raw = new URLSearchParams(fields).toString();
  const signature = createHmac("sha256", SMS_SECRET).update(raw).digest("hex");
  return { raw, signature };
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

test("offline check-in batch sync is idempotent: apply → replay → supersede", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  customerToken = await login(CUSTOMER_PHONE);
  adminToken = await login(ADMIN_PHONE);

  // --- A booking to hang check-ins off (customer flow) ---------------------
  const quote = expect(
    await app().inject({ method: "POST", url: "/v1/quotes", headers: auth(customerToken), payload: {} }),
    201,
    "create quote",
  );
  const startAt = new Date(Date.now() + 3 * 86_400_000);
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
    "configure quote",
  );
  expect(
    await app().inject({ method: "POST", url: `/v1/quotes/${quote.id}/hold`, headers: auth(customerToken), payload: {} }),
    201,
    "create hold",
  );
  const booking = expect(
    await app().inject({ method: "POST", url: "/v1/bookings", headers: auth(customerToken), payload: { quoteId: quote.id } }),
    201,
    "create booking",
  );
  bookingId = booking.id;
  bookingReference = booking.reference;
  assert.ok(bookingReference, "the booking must carry a quotable reference");

  const dayOne = "2026-11-01T00:00:00.000Z";
  const lateCapture = new Date(Date.now() - 48 * 3_600_000).toISOString();

  const batch = [
    // applied
    { clientGeneratedId: "gen-1", occurredOn: "2026-11-01", status: "ACTIVE_WORK", hoursWorked: 8, hourMeterReading: 100 },
    // exact replay of gen-1 inside the same batch → duplicate, no write
    { clientGeneratedId: "gen-1", occurredOn: "2026-11-01", status: "ACTIVE_WORK", hoursWorked: 8 },
    // applied on a different day
    { clientGeneratedId: "gen-2", occurredOn: "2026-11-02", status: "ACTIVE_WORK", hoursWorked: 6 },
    // rejected: a breakdown needs a note
    { occurredOn: "2026-11-03", status: "MACHINE_BREAKDOWN" },
    // applied, but captured 48h ago → lateSync
    { clientGeneratedId: "gen-late", occurredOn: "2026-11-04", status: "ACTIVE_WORK", hoursWorked: 4, clientSubmittedAt: lateCapture },
  ];

  const first = expect(
    await app().inject({
      method: "POST",
      url: `/v1/bookings/${bookingId}/check-ins/sync`,
      headers: auth(adminToken),
      payload: { items: batch, sourceChannel: "SYNC" },
    }),
    200,
    "sync batch",
  );
  assert.equal(first.applied, 3, "three distinct days must be written");
  assert.equal(first.duplicates, 1, "the in-batch replay must be dropped");
  assert.equal(first.merged, 0);
  assert.equal(first.rejected, 1, "the note-less breakdown must be rejected");
  assert.equal(first.late, 1, "the 48h-old capture must be flagged late");

  const outcomes = (first.results as { index: number; outcome: string; lateSync: boolean }[])
    .slice()
    .sort((a, b) => a.index - b.index)
    .map((r) => r.outcome);
  assert.deepEqual(outcomes, ["applied", "duplicate", "applied", "rejected", "applied"]);
  assert.equal((first.results as { index: number; lateSync: boolean }[]).find((r) => r.index === 4)?.lateSync, true);

  // Persistence: the day-one row is stored, tagged with its source channel.
  const dayOneRow = await app().prisma.dailyCheckIn.findUnique({
    where: { bookingId_occurredOn: { bookingId, occurredOn: new Date(dayOne) } },
  });
  assert.ok(dayOneRow, "the synced day-one check-in must be persisted");
  assert.equal(dayOneRow?.clientGeneratedId, "gen-1");
  assert.equal(dayOneRow?.sourceChannel, "SYNC");
  assert.equal(dayOneRow?.lateSync, false);

  const lateRow = await app().prisma.dailyCheckIn.findUnique({
    where: { bookingId_occurredOn: { bookingId, occurredOn: new Date("2026-11-04T00:00:00.000Z") } },
  });
  assert.equal(lateRow?.lateSync, true, "a record captured long before arrival must be flagged late");

  // --- Replay the whole queue: nothing new is written -----------------------
  const replay = expect(
    await app().inject({
      method: "POST",
      url: `/v1/bookings/${bookingId}/check-ins/sync`,
      headers: auth(adminToken),
      payload: { items: batch },
    }),
    200,
    "replay batch",
  );
  assert.equal(replay.applied, 0, "a replayed queue must not create new records");
  assert.equal(replay.updated, 0);
  assert.equal(replay.duplicates, 4, "every stored item plus the in-batch replay is a duplicate");
  assert.equal(replay.rejected, 1);

  // --- A later capture for an already-synced day supersedes it --------------
  const supersede = expect(
    await app().inject({
      method: "POST",
      url: `/v1/bookings/${bookingId}/check-ins/sync`,
      headers: auth(adminToken),
      payload: {
        items: [
          { clientGeneratedId: "gen-1b", occurredOn: "2026-11-01", status: "CLIENT_STANDBY", standbyReason: "client paused work", hoursWorked: 2 },
        ],
      },
    }),
    200,
    "supersede day one",
  );
  assert.equal(supersede.updated, 1, "a new capture for a synced day must update it");
  assert.equal(supersede.applied, 0);

  const updatedRow = await app().prisma.dailyCheckIn.findUnique({
    where: { bookingId_occurredOn: { bookingId, occurredOn: new Date(dayOne) } },
  });
  assert.equal(updatedRow?.status, "CLIENT_STANDBY", "the later capture must win");
  assert.equal(updatedRow?.clientGeneratedId, "gen-1b");
});

test("the SMS fallback webhook is disabled without a secret, verified when set, and idempotent", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);
  assert.ok(bookingReference, "the batch-sync test must have created a booking first");

  const { env } = await import("../../src/env.js");

  // --- Disabled until a secret is configured -------------------------------
  const priorSecret = env.SMS_WEBHOOK_SECRET;
  env.SMS_WEBHOOK_SECRET = undefined;
  const disabled = await app().inject({
    method: "POST",
    url: "/webhooks/sms",
    payload: { MessageSid: "SM-off", From: "+2348000000010", Body: `CI ${bookingReference} 2026-11-05 ACTIVE 8` },
  });
  assert.equal(disabled.statusCode, 412, "the SMS webhook must refuse all traffic until configured");

  // From here on the secret is set and the route accepts signed traffic.
  env.SMS_WEBHOOK_SECRET = SMS_SECRET;
  try {
    // --- A wrong signature is rejected -------------------------------------
    const bad = await app().inject({
      method: "POST",
      url: "/webhooks/sms",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-sms-signature": "deadbeef" },
      payload: new URLSearchParams({ MessageSid: "SM-bad", From: "+2348000000010", Body: "CI ABJ-XXXXXX 2026-11-05 ACTIVE" }).toString(),
    });
    assert.equal(bad.statusCode, 400, "an unsigned/invalid webhook must be refused");

    // --- A signed check-in is logged ---------------------------------------
    const messageId = "SM-verified-1";
    const good = signedSms({
      MessageSid: messageId,
      From: "+2348000000010",
      Body: `CI ${bookingReference} 2026-11-05 ACTIVE 8`,
    });
    const accepted = expect(
      await app().inject({
        method: "POST",
        url: "/webhooks/sms",
        headers: { "content-type": "application/x-www-form-urlencoded", "x-sms-signature": good.signature },
        payload: good.raw,
      }),
      200,
      "signed sms",
    );
    assert.equal(accepted.ok, true);
    assert.equal(accepted.duplicate, false);
    assert.equal(accepted.bookingReference, bookingReference);

    const smsRow = await app().prisma.dailyCheckIn.findUnique({
      where: { bookingId_occurredOn: { bookingId, occurredOn: new Date("2026-11-05T00:00:00.000Z") } },
    });
    assert.ok(smsRow, "the SMS check-in must be persisted");
    assert.equal(smsRow?.sourceChannel, "SMS_FALLBACK");
    assert.equal(smsRow?.clientGeneratedId, `sms:${messageId}`);

    // --- Redelivery of the same message id is a no-op ----------------------
    const redelivered = expect(
      await app().inject({
        method: "POST",
        url: "/webhooks/sms",
        headers: { "content-type": "application/x-www-form-urlencoded", "x-sms-signature": good.signature },
        payload: good.raw,
      }),
      200,
      "redelivered sms",
    );
    assert.equal(redelivered.ok, true);
    assert.equal(redelivered.duplicate, true, "a redelivered SMS must not double-log the day");

    // --- A message that cannot be parsed is acknowledged but not logged -----
    const junk = signedSms({ MessageSid: "SM-junk", From: "+2348000000010", Body: "hello there" });
    const unparsed = expect(
      await app().inject({
        method: "POST",
        url: "/webhooks/sms",
        headers: { "content-type": "application/x-www-form-urlencoded", "x-sms-signature": junk.signature },
        payload: junk.raw,
      }),
      200,
      "unparseable sms",
    );
    assert.equal(unparsed.ok, false, "an unparseable message is reported, not stored");

    // --- A signature missing its message id is refused --------------------
    const noId = signedSms({ From: "+2348000000010", Body: `CI ${bookingReference} 2026-11-06 ACTIVE 8` });
    const missing = await app().inject({
      method: "POST",
      url: "/webhooks/sms",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-sms-signature": noId.signature },
      payload: noId.raw,
    });
    assert.equal(missing.statusCode, 400, "a webhook without a message id must be refused");
  } finally {
    env.SMS_WEBHOOK_SECRET = priorSecret;
  }
});
