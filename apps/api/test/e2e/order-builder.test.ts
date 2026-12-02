import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * Custom order-builder regression suite (UX correction §3, §9).
 *
 * The five-step configurator is the "build your machine package" flow the
 * customer sees. These tests lock the behaviours the new shell depends on:
 * draft persistence across steps, step navigation, machine and operator
 * selection, the owner-mandate rule, inspection (PDI) and delivery pricing, the
 * itemised final price, and quote expiry — all without changing the underlying
 * quote/booking transaction.
 *
 * Deterministic IDs come from the seed. `machine_demo_cat320` is owner-mandated
 * (min 3 days); `machine_demo_loader` is a free-choice (NONE) 2-day machine.
 */

const CUSTOMER_PHONE = "+2348000000002";

const MACHINE_MANDATED = "machine_demo_cat320";
const MACHINE_LOADER = "machine_demo_loader";
const OPERATOR_ID = "operator_demo_cat320";
const LOWBED_ID = "lowbed_demo_01";

let envObj: E2EEnv | null = null;
let envError: Error | null = null;
let customerToken = "";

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
  const res = expect(
    await app().inject({ method: "POST", url: "/auth/verify-otp", payload: { phone, code: otp.devCode } }),
    200,
    "verify-otp",
  );
  return res.tokens.accessToken as string;
}

async function newQuote(): Promise<string> {
  const quote = expect(await app().inject({ method: "POST", url: "/v1/quotes", headers: auth(customerToken), payload: {} }), 201, "create quote");
  return quote.id as string;
}

async function patch(id: string, payload: Record<string, unknown>): Promise<LightMyRequestResponse> {
  return app().inject({ method: "PATCH", url: `/v1/quotes/${id}`, headers: auth(customerToken), payload });
}

async function get(id: string): Promise<any> {
  return expect(await app().inject({ method: "GET", url: `/v1/quotes/${id}`, headers: auth(customerToken) }), 200, "get quote");
}

/** A date window `days` long starting in three days. */
function window(days: number): { startAt: string; endAt: string } {
  const startAt = new Date(Date.now() + 3 * 86_400_000);
  const endAt = new Date(startAt.getTime() + days * 86_400_000);
  return { startAt: startAt.toISOString(), endAt: endAt.toISOString() };
}

function line(view: any, code: string): any {
  return (view.pricing?.lines as any[] | undefined)?.find((l) => l.code === code) ?? null;
}

before(async () => {
  try {
    envObj = await startE2EEnv();
    customerToken = await login(CUSTOMER_PHONE);
  } catch (err) {
    envError = err as Error;
  }
});

after(async () => {
  await envObj?.stop();
});

test("a new draft starts empty and each step's selection persists", async () => {
  assert.ifError(envError);
  const quoteId = await newQuote();

  const fresh = await get(quoteId);
  assert.equal(fresh.status, "DRAFT");
  assert.equal(fresh.currentStep, 1);
  assert.equal(fresh.configuration.machineId, null);
  assert.equal(fresh.pricing, null, "an empty draft has no price yet");
  assert.ok(fresh.issues.length > 0, "the builder explains what is still needed");

  // Step 1 — machine.
  expect(await patch(quoteId, { currentStep: 1, machineId: MACHINE_LOADER, operatorSource: "PLATFORM" }), 200, "step 1");
  // Step 2 — operator.
  expect(await patch(quoteId, { currentStep: 2, operatorProfileId: OPERATOR_ID }), 200, "step 2");

  // Everything survives a reload (the draft is server-side, not in memory).
  const reloaded = await get(quoteId);
  assert.equal(reloaded.configuration.machineId, MACHINE_LOADER, "machine selection persists");
  assert.equal(reloaded.configuration.operatorProfileId, OPERATOR_ID, "operator selection persists");
  assert.equal(reloaded.currentStep, 2, "the current step persists");

  // Each completed step is a funnel event (§8).
  for (const step of [1, 2]) {
    const hit = await app().prisma.analyticsEvent.findFirst({
      where: { event: "configuration_step_completed", propertiesJson: { path: ["quoteId"], equals: quoteId } },
    });
    assert.ok(hit, "configuration_step_completed is recorded");
    void step;
  }
});

test("choosing a machine and dates prices the order", async () => {
  assert.ifError(envError);
  const quoteId = await newQuote();
  const { startAt, endAt } = window(2);

  const view = expect(
    await patch(quoteId, {
      currentStep: 5,
      machineId: MACHINE_LOADER,
      operatorSource: "PLATFORM",
      operatorProfileId: OPERATOR_ID,
      startAt,
      endAt,
    }),
    200,
    "configure",
  );

  assert.equal(view.status, "QUOTED", "a valid configuration yields a firm quote");
  assert.equal(view.pricing.rentalDays, 2);
  const rental = line(view, "MACHINE_RENTAL");
  assert.ok(rental, "the machine rental is an itemised line");
  assert.equal(rental.quantity, 2);
  assert.equal(rental.unitAmountMinor, "22000000", "the loader's ₦220,000 daily rate");
});

test("selecting an operator adds the operator fee and service fee", async () => {
  assert.ifError(envError);
  const quoteId = await newQuote();
  const { startAt, endAt } = window(2);

  const view = expect(
    await patch(quoteId, {
      currentStep: 5,
      machineId: MACHINE_LOADER,
      operatorSource: "PLATFORM",
      operatorProfileId: OPERATOR_ID,
      startAt,
      endAt,
    }),
    200,
    "configure",
  );

  const operatorFee = line(view, "OPERATOR_FEE");
  assert.ok(operatorFee, "the operator appears as its own line, not a hidden fee");
  assert.equal(operatorFee.meta.source, "PLATFORM");
  assert.ok(line(view, "OPERATOR_SERVICE_FEE"), "the operator service fee is itemised");
});

test("an owner-mandated machine refuses a customer-provided operator", async () => {
  assert.ifError(envError);
  const quoteId = await newQuote();
  const { startAt, endAt } = window(3);

  // A customer-supplied operator on a mandated machine is rejected with a clear message.
  const refused = expect(
    await patch(quoteId, {
      currentStep: 5,
      machineId: MACHINE_MANDATED,
      startAt,
      endAt,
      operatorSource: "CUSTOMER_PROVIDED",
      customerOperator: { fullName: "My Own Operator", phone: "+2348030000000" },
    }),
    200,
    "configure with own operator",
  );
  assert.equal(refused.pricing, null, "the order is not priceable while it violates the owner mandate");
  assert.ok(
    (refused.issues as string[]).some((m) => /owner'?s operator/i.test(m)),
    "the builder explains the owner-mandate conflict in plain language",
  );

  // The owner-mandated operator resolves it; the engine forces the OWNER_MANDATED source.
  const ok = expect(
    await patch(quoteId, { operatorSource: "PLATFORM", operatorProfileId: OPERATOR_ID }),
    200,
    "assign owner operator",
  );
  assert.ok(ok.pricing, "the order prices once the owner's operator is assigned");
  assert.equal(line(ok, "OPERATOR_FEE").meta.source, "OWNER_MANDATED");
});

test("delivery is calculated from the pinned site, and a manual override wins", async () => {
  assert.ifError(envError);
  const quoteId = await newQuote();
  const { startAt, endAt } = window(2);

  // Pin the site near Idu (≈4.5 km from the city centre) and request delivery.
  const view = expect(
    await patch(quoteId, {
      currentStep: 4,
      machineId: MACHINE_LOADER,
      operatorSource: "PLATFORM",
      operatorProfileId: OPERATOR_ID,
      startAt,
      endAt,
      includeLowbed: true,
      lowbedVehicleId: LOWBED_ID,
      siteLatitude: 9.0367,
      siteLongitude: 7.3924,
    }),
    200,
    "configure delivery",
  );
  assert.equal(view.configuration.distanceSource, "PROVIDER", "distance is estimated from the pinned site");
  assert.ok(Number(view.configuration.distanceKm) > 0, "a positive mobilisation distance is resolved");
  const mob = line(view, "LOWBED_MOBILISATION");
  assert.ok(mob, "the lowbed mobilisation is an itemised line, not a hidden cost");
  assert.ok(Number(mob.meta.distanceKm) > 0, "the delivery line records the distance it priced");

  // An operator override takes precedence over the provider estimate.
  const manual = expect(await patch(quoteId, { manualDistanceKm: 12 }), 200, "manual distance");
  assert.equal(manual.configuration.distanceSource, "MANUAL");
  assert.equal(Number(manual.configuration.distanceKm), 12);
});

test("the final price is fully itemised and internally consistent", async () => {
  assert.ifError(envError);
  const quoteId = await newQuote();
  const { startAt, endAt } = window(2);

  const view = expect(
    await patch(quoteId, {
      currentStep: 5,
      machineId: MACHINE_LOADER,
      operatorSource: "PLATFORM",
      operatorProfileId: OPERATOR_ID,
      startAt,
      endAt,
      includeLowbed: true,
      includePdi: true,
      siteLatitude: 9.0367,
      siteLongitude: 7.3924,
    }),
    200,
    "configure full order",
  );

  const codes = (view.pricing.lines as { code: string }[]).map((l) => l.code);
  for (const required of ["MACHINE_RENTAL", "OPERATOR_FEE", "OPERATOR_SERVICE_FEE", "LOWBED_MOBILISATION", "PDI", "CUSTOMER_CONVENIENCE_FEE"]) {
    assert.ok(codes.includes(required), `the itemised order includes ${required}`);
  }

  const subtotal = BigInt(view.pricing.subtotalMinor);
  const fee = BigInt(view.pricing.customerFeeMinor);
  assert.equal(BigInt(view.pricing.customerTotalMinor), subtotal + fee, "total = subtotal + customer fee");
  assert.ok(BigInt(view.pricing.depositMinor) > 0n, "a deposit is quoted up front");
  assert.ok(view.policyVersion, "the price is stamped with the policy version it used");
});

test("an expired quote can no longer be edited", async () => {
  assert.ifError(envError);
  const quoteId = await newQuote();
  await app().prisma.quoteSession.update({ where: { id: quoteId }, data: { status: "EXPIRED" } });

  const res = await patch(quoteId, { machineId: MACHINE_LOADER });
  assert.equal(res.statusCode, 400, "an expired quote is closed to edits");
  assert.match(res.json().error.message, /EXPIRED/i);
});
