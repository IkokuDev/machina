import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * Booking-level unit economics (brief §5).
 *
 * The report must keep GMV, platform revenue (gross take), the supply-side
 * fulfilment cost, the platform's own variable operating cost, contribution
 * profit, fixed overhead and net operating P&L *separate* — and must never
 * present gross take as profit. These tests drive a real paid booking end to
 * end and reconcile every figure against the booking and payout rows that
 * produced it.
 */

const CUSTOMER_PHONE = "+2348000000002";
const ADMIN_PHONE = "+2348000000001";

const MACHINE_ID = "machine_demo_cat320";
const OPERATOR_ID = "operator_demo_cat320";
const LOWBED_ID = "lowbed_demo_01";
const TECHNICIAN_ID = "technician_demo_01";

let envObj: E2EEnv | null = null;
let envError: Error | null = null;

let customerToken = "";
let adminToken = "";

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
  const verify = await app().inject({ method: "POST", url: "/auth/verify-otp", payload: { phone, code: otp.devCode } });
  return expect(verify, 200, "verify-otp").tokens.accessToken as string;
}

/** Drive a quote through hold → booking → confirmation → payment. */
async function createPaidBooking(includePdi: boolean, startOffsetDays: number): Promise<string> {
  const quote = expect(
    await app().inject({ method: "POST", url: "/v1/quotes", headers: auth(customerToken), payload: {} }),
    201,
    "create quote",
  );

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
        ...(includePdi
          ? { includeLowbed: true, lowbedVehicleId: LOWBED_ID, includePdi: true, technicianProfileId: TECHNICIAN_ID }
          : {}),
      },
    }),
    200,
    "configure quote",
  );
  assert.deepEqual(configured.issues, [], `configuration issues: ${JSON.stringify(configured.issues)}`);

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
    await app().inject({
      method: "POST",
      url: `/v1/bookings/${booking.id}/payment-intent`,
      headers: auth(customerToken),
      payload: {},
    }),
    201,
    "create payment intent",
  );
  expect(
    await app().inject({ method: "POST", url: `/v1/payments/intents/${intent.id}/verify`, headers: auth(customerToken), payload: {} }),
    200,
    "verify payment",
  );

  return booking.id as string;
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

test("the report separates gross take from profit and reconciles every booking line", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  customerToken = await login(CUSTOMER_PHONE);
  adminToken = await login(ADMIN_PHONE);

  const bookingId = await createPaidBooking(true, 3);

  const booking = await app().prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
  const payoutRows = await app().prisma.payout.findMany({ where: { bookingId } });
  const fulfilment = payoutRows.reduce((acc, p) => acc + p.amountMinor, 0n);

  const report = expect(
    await app().inject({ method: "GET", url: "/v1/reports/unit-economics", headers: auth(adminToken) }),
    200,
    "unit economics report",
  );

  // The definitions must state plainly that take is not profit.
  assert.match(report.note, /not profit/i);
  assert.match(report.definitions.platformRevenue, /NOT profit/);

  const row = (report.items as any[]).find((r) => r.bookingId === bookingId);
  assert.ok(row, "the paid booking must appear in the report");

  assert.equal(row.gmvMinor, booking.customerTotalMinor.toString(), "GMV must equal the customer charge");
  assert.equal(
    row.platformRevenueMinor,
    booking.platformFeeMinor.toString(),
    "platform revenue must be the gross take",
  );
  assert.equal(
    row.variableFulfilmentCostMinor,
    fulfilment.toString(),
    "variable fulfilment cost must equal the supply-side payouts raised for the booking",
  );

  // The core arithmetic rules, in BigInt.
  assert.equal(
    BigInt(row.contributionProfitMinor),
    BigInt(row.platformRevenueMinor) - BigInt(row.variableOperatingCostMinor),
    "contribution profit = take − the platform's own variable operating cost",
  );
  assert.equal(
    BigInt(row.netOperatingPnlMinor),
    BigInt(row.contributionProfitMinor) - BigInt(row.fixedOverheadMinor),
    "net operating P&L = contribution profit − allocated fixed overhead",
  );

  // Gross take must NOT equal contribution profit (i.e. take is not presented as profit).
  assert.ok(BigInt(row.variableOperatingCostMinor) > 0n, "payment processing must be a non-zero variable cost");
  assert.notEqual(
    row.platformRevenueMinor,
    row.contributionProfitMinor,
    "gross take must not be presented as profit",
  );

  // Totals must reconcile with the item lines.
  const gmvSum = (report.items as any[]).reduce((acc, r) => acc + BigInt(r.gmvMinor), 0n);
  assert.equal(BigInt(report.totals.gmvMinor), gmvSum, "totals must reconcile with the item lines");

  // CSV export works and carries the booking reference.
  const csv = await app().inject({
    method: "GET",
    url: "/v1/reports/unit-economics?format=csv",
    headers: auth(adminToken),
  });
  assert.equal(csv.statusCode, 200, csv.body);
  assert.match(csv.headers["content-type"] as string, /text\/csv/);
  assert.ok(csv.body.includes(booking.reference), "the CSV must include the booking row");

  // The report is platform-staff only.
  const forbidden = await app().inject({ method: "GET", url: "/v1/reports/unit-economics", headers: auth(customerToken) });
  assert.equal(forbidden.statusCode, 403, `a customer must not read the report — ${forbidden.body}`);
});

test("filters and fixed-overhead allocation flow through the report", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const paidBookingId = await createPaidBooking(false, 40);
  // The seeded pilot forces a PDI above ₦500,000, so every demo booking is
  // PDI-required regardless of the quote. Establish the exact precondition
  // under test: a settled booking with no open inspection.
  await app().prisma.booking.update({ where: { id: paidBookingId }, data: { pdiRequired: false, status: "PAID" } });
  const paidBooking = await app().prisma.booking.findUniqueOrThrow({ where: { id: paidBookingId } });
  assert.equal(paidBooking.status, "PAID", "the booking must be settled");

  const machine = await app().prisma.machine.findUniqueOrThrow({
    where: { id: MACHINE_ID },
    select: { supplierProfileId: true },
  });

  // --- Status filter -------------------------------------------------------
  const paidOnly = expect(
    await app().inject({ method: "GET", url: "/v1/reports/unit-economics?status=PAID", headers: auth(adminToken) }),
    200,
    "status-filtered report",
  );
  assert.ok(
    (paidOnly.items as any[]).every((r) => r.status === "PAID"),
    "the status filter must be applied",
  );
  assert.ok(
    (paidOnly.items as any[]).some((r) => r.bookingId === paidBookingId),
    "the PAID booking must be included",
  );

  // --- Supplier filter -----------------------------------------------------
  const bySupplier = expect(
    await app().inject({
      method: "GET",
      url: `/v1/reports/unit-economics?supplierProfileId=${machine.supplierProfileId}`,
      headers: auth(adminToken),
    }),
    200,
    "supplier-filtered report",
  );
  assert.ok(
    (bySupplier.items as any[]).every((r) => r.supplierProfileId === machine.supplierProfileId),
    "the supplier filter must be applied",
  );

  // --- Fixed-overhead allocation ------------------------------------------
  const overhead = "1000000";
  const withOverhead = expect(
    await app().inject({
      method: "GET",
      url: `/v1/reports/unit-economics?status=PAID&fixedOverheadMinor=${overhead}`,
      headers: auth(adminToken),
    }),
    200,
    "fixed-overhead report",
  );
  assert.equal(withOverhead.totals.fixedOverheadMinor, overhead, "the whole overhead must be allocated across the filtered bookings");
  const overheadRow = (withOverhead.items as any[]).find((r) => r.bookingId === paidBookingId);
  assert.ok(overheadRow, "the PAID booking must be present");
  assert.equal(
    BigInt(overheadRow.netOperatingPnlMinor),
    BigInt(overheadRow.contributionProfitMinor) - BigInt(overheadRow.fixedOverheadMinor),
    "net operating P&L must deduct the allocated overhead",
  );
  assert.equal(BigInt(overheadRow.fixedOverheadMinor), BigInt(overhead) / BigInt((withOverhead.items as any[]).length));
});
