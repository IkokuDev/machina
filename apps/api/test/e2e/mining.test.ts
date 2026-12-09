import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * Mining operating vertical — end-to-end regression suite (brief §19, §20).
 *
 * Proves the mining journey works end to end on the real application and the
 * real migrations, and that the construction journey still works afterwards.
 * The synthetic fixtures come from the seed (`mining_project_demo`,
 * `machine_mining_adt40`, `operator_mining_haul01`, `mine_site_demo`).
 *
 * It also locks the trust rules: unauthenticated callers are refused, mining
 * records are permission-gated, ineligible operators cannot be selected, a site
 * with an expired mandatory requirement blocks confirmation, and every material
 * change is routed through a change order with dual approval.
 */

const CUSTOMER_PHONE = "+2348000000002";
const ADMIN_PHONE = "+2348000000001";

const PROJECT_ID = "mining_project_demo";
const SITE_ID = "mine_site_demo";
const ADT_MACHINE = "machine_mining_adt40";
const HAUL_OPERATOR = "operator_mining_haul01";
const LOAD_OPERATOR = "operator_mining_load01";
const CONSTRUCTION_MACHINE = "machine_demo_cat320";
const CONSTRUCTION_OPERATOR = "operator_demo_cat320";
const LOWBED_ID = "lowbed_demo_01";
const TECHNICIAN_ID = "technician_demo_01";

let envObj: E2EEnv | null = null;
let envError: Error | null = null;

let customerToken = "";
let adminToken = "";
let projectId = "";
let cleanSiteId = "";
let miningBookingId = "";
let changeOrderId = "";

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
  const otp = expect(
    await app().inject({ method: "POST", url: "/auth/request-otp", payload: { phone } }),
    200,
    `request-otp ${phone}`,
  );
  assert.ok(otp.devCode, "OTP must be echoed in local/test environments");
  const verify = expect(
    await app().inject({ method: "POST", url: "/auth/verify-otp", payload: { phone, code: otp.devCode } }),
    200,
    "verify-otp",
  );
  assert.ok(verify.tokens?.accessToken, "login must return a token");
  return verify.tokens.accessToken as string;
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

test("the mining surface requires authentication", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  for (const url of ["/v1/mining/projects", "/v1/mining/equipment", "/v1/mining/compliance", "/v1/mining/bookings"]) {
    const res = await app().inject({ method: "GET", url });
    assert.equal(res.statusCode, 401, `${url} must require authentication`);
  }

  customerToken = await login(CUSTOMER_PHONE);
  adminToken = await login(ADMIN_PHONE);
});

test("customer can list and create mining projects, with useful validation errors", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const list = expect(
    await app().inject({ method: "GET", url: "/v1/mining/projects", headers: auth(customerToken) }),
    200,
    "list projects",
  );
  assert.ok(
    (list.items as { id: string }[]).some((p) => p.id === PROJECT_ID),
    "the seeded mining project must be visible to its owning customer",
  );

  const created = expect(
    await app().inject({
      method: "POST",
      url: "/v1/mining/projects",
      headers: auth(customerToken),
      payload: { name: "e2e Mining Project", status: "PLANNED", procApprovalRequired: true },
    }),
    201,
    "create project",
  );
  projectId = created.id;
  assert.ok(projectId && created.reference.startsWith("MP-"), "a project reference must be minted");

  const invalid = await app().inject({
    method: "POST",
    url: "/v1/mining/projects",
    headers: auth(customerToken),
    payload: { name: "x" },
  });
  assert.equal(invalid.statusCode, 422, "a too-short project name must be rejected");

  const site = expect(
    await app().inject({
      method: "POST",
      url: `/v1/mining/projects/${projectId}/sites`,
      headers: auth(customerToken),
      payload: { name: "e2e Clean Site", addressLine: "Plot 1, Industrial Layout", inductionRequired: false },
    }),
    201,
    "create site",
  );
  cleanSiteId = site.id;
  assert.ok(cleanSiteId);
});

test("mining equipment and the operator directory filter by capability", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const adt = await app().prisma.machine.findUniqueOrThrow({ where: { id: ADT_MACHINE } });

  const equipment = expect(
    await app().inject({
      method: "GET",
      url: "/v1/mining/equipment?categoryCode=ARTICULATED_DUMP_TRUCK&limit=50",
      headers: auth(customerToken),
    }),
    200,
    "mining equipment",
  );
  assert.ok(
    (equipment.items as { id: string }[]).some((m) => m.id === ADT_MACHINE),
    "the mining-eligible ADT must appear in the mining catalogue",
  );

  const operators = expect(
    await app().inject({
      method: "GET",
      url: `/v1/mining/operators?classId=${adt.classId}&requiredExperienceYears=5&limit=50`,
      headers: auth(customerToken),
    }),
    200,
    "operator directory",
  );
  const haul = (operators.items as { id: string; eligible: boolean }[]).find((o) => o.id === HAUL_OPERATOR);
  assert.ok(haul, "the seeded haul operator must be listed");
  assert.equal(haul?.eligible, true, "the haul operator must be eligible for its own class");
  // Private data must never leak into the customer-safe directory.
  assert.equal((haul as Record<string, unknown>).phoneE164, undefined, "phone numbers must not leak");
});

test("a mining quote previews every material cost component", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const quote = expect(
    await app().inject({
      method: "POST",
      url: "/v1/mining/quote",
      headers: auth(customerToken),
      payload: {
        machineId: ADT_MACHINE,
        pricingBasis: "DAILY",
        quantity: 30,
        machineCount: 2,
        operatorDays: 30,
        operatorSource: "PLATFORM",
        operatorDailyRateMinor: "4200000",
        includePdi: true,
        mobilisationMinor: "60000000",
        remoteSiteSurchargeMinor: "8000000",
      },
    }),
    200,
    "mining quote",
  );
  const codes = (quote.lines as { code: string }[]).map((l) => l.code);
  for (const code of ["MINING_EQUIPMENT_HIRE", "MINING_OPERATOR", "MINING_PDI", "MINING_MOBILISATION", "MINING_REMOTE_SITE", "CUSTOMER_CONVENIENCE_FEE"]) {
    assert.ok(codes.includes(code), `quote must expose a ${code} line`);
  }
  assert.ok(BigInt(quote.customerTotalMinor) > 0n, "customer total must be positive");
});

test("a customer can create a mining booking, idempotently", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const startAt = new Date(Date.now() + 5 * 86_400_000);
  const endAt = new Date(startAt.getTime() + 30 * 86_400_000);
  const payload = {
    miningProjectId: projectId,
    mineSiteId: cleanSiteId,
    machineId: ADT_MACHINE,
    operatorSource: "PLATFORM",
    operatorProfileId: HAUL_OPERATOR,
    lowbedVehicleId: LOWBED_ID,
    technicianProfileId: TECHNICIAN_ID,
    startAt: startAt.toISOString(),
    endAt: endAt.toISOString(),
    pricingBasis: "DAILY",
    quantity: 30,
    machineCount: 1,
    operatorDays: 30,
    includePdi: true,
    mobilisationMinor: "60000000",
    idempotencyKey: "e2e-mining-booking-001",
  };

  const created = expect(
    await app().inject({ method: "POST", url: "/v1/mining/bookings", headers: auth(customerToken), payload }),
    201,
    "create mining booking",
  );
  miningBookingId = created.booking.id;
  assert.ok(miningBookingId, "a booking id must be returned");
  assert.equal(created.booking.vertical, "MINING");
  assert.equal(created.booking.pdiRequired, true, "a booking with an inspection must be flagged PDI-required");
  assert.equal(created.duplicate, false);

  const replay = expect(
    await app().inject({ method: "POST", url: "/v1/mining/bookings", headers: auth(customerToken), payload }),
    200,
    "replay mining booking",
  );
  assert.equal(replay.duplicate, true, "a replayed request must be a duplicate");
  assert.equal(replay.booking.id, miningBookingId, "a replay must return the same booking");
});

test("ineligible operators and blocking compliance requirements are refused", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const startAt = new Date(Date.now() + 9 * 86_400_000);
  const endAt = new Date(startAt.getTime() + 14 * 86_400_000);
  const base = {
    miningProjectId: PROJECT_ID,
    machineId: ADT_MACHINE,
    startAt: startAt.toISOString(),
    endAt: endAt.toISOString(),
    pricingBasis: "DAILY" as const,
    quantity: 14,
    operatorDays: 14,
    operatorSource: "PLATFORM" as const,
  };

  // The seeded site carries a mandatory, expired medical requirement.
  const blocked = await app().inject({
    method: "POST",
    url: "/v1/mining/bookings",
    headers: auth(customerToken),
    payload: { ...base, mineSiteId: SITE_ID, operatorProfileId: HAUL_OPERATOR, idempotencyKey: "e2e-min-compliance" },
  });
  assert.equal(blocked.statusCode, 409, `a site with an expired mandatory requirement must block — ${blocked.body}`);
  const blockers = blocked.json().error?.details?.blockers as string[] | undefined;
  assert.ok(
    blockers?.some((b) => b.toLowerCase().includes("expired")),
    "the blocker reason must explain the expiry",
  );

  // The loading operator is qualified on excavators, not ADTs.
  const ineligible = await app().inject({
    method: "POST",
    url: "/v1/mining/bookings",
    headers: auth(customerToken),
    payload: { ...base, miningProjectId: projectId, mineSiteId: cleanSiteId, operatorProfileId: LOAD_OPERATOR, idempotencyKey: "e2e-min-ineligible" },
  });
  assert.equal(ineligible.statusCode, 409, `an operator unqualified on the class must be refused — ${ineligible.body}`);
});

test("operational records are structured and permission-gated", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // A plain customer may read mining data but may not record operations.
  const denied = await app().inject({
    method: "POST",
    url: `/v1/mining/bookings/${miningBookingId}/shift-logs`,
    headers: auth(customerToken),
    payload: {
      shiftDate: new Date().toISOString(),
      shiftName: "Day",
      startAt: new Date().toISOString(),
      endAt: new Date(Date.now() + 3_600_000).toISOString(),
      operatingHours: 10,
    },
  });
  assert.equal(denied.statusCode, 403, "a customer must not record a shift log");

  const shift = expect(
    await app().inject({
      method: "POST",
      url: `/v1/mining/bookings/${miningBookingId}/shift-logs`,
      headers: auth(adminToken),
      payload: {
        shiftDate: new Date().toISOString(),
        shiftName: "Day",
        startAt: new Date().toISOString(),
        endAt: new Date(Date.now() + 12 * 3_600_000).toISOString(),
        operatingHours: 10.5,
        idleHours: 0.5,
        standbyHours: 1,
        meterStart: 5000,
        meterEnd: 5010.5,
        fuelIssuedLitres: 300,
        workArea: "Pit 1",
      },
    }),
    201,
    "record shift log",
  );
  assert.equal(Number(shift.operatingHours), 10.5);
  assert.equal(Number(shift.meterEnd), 5010.5);

  const production = expect(
    await app().inject({
      method: "POST",
      url: `/v1/mining/bookings/${miningBookingId}/production`,
      headers: auth(adminToken),
      payload: { productionDate: new Date().toISOString(), quantity: 1850.5, unit: "TONNES", workArea: "Pit 1" },
    }),
    201,
    "record production",
  );
  assert.equal(production.unit, "TONNES");

  const missingUnit = await app().inject({
    method: "POST",
    url: `/v1/mining/bookings/${miningBookingId}/production`,
    headers: auth(adminToken),
    payload: { productionDate: new Date().toISOString(), quantity: 100 },
  });
  assert.equal(missingUnit.statusCode, 422, "a production record without a unit must be rejected");

  expect(
    await app().inject({
      method: "POST",
      url: `/v1/mining/bookings/${miningBookingId}/events`,
      headers: auth(adminToken),
      payload: { type: "ARRIVED_MINE_SITE" },
    }),
    201,
    "record event",
  );

  const downtime = expect(
    await app().inject({
      method: "POST",
      url: `/v1/mining/bookings/${miningBookingId}/downtime`,
      headers: auth(adminToken),
      payload: { faultDescription: "e2e breakdown: hydraulic leak", severity: "HIGH", startedAt: new Date().toISOString() },
    }),
    201,
    "report downtime",
  );
  assert.equal(downtime.status, "REPORTED");

  const ack = expect(
    await app().inject({
      method: "PATCH",
      url: `/v1/mining/downtime/${downtime.id}`,
      headers: auth(adminToken),
      payload: { status: "ACKNOWLEDGED" },
    }),
    200,
    "acknowledge downtime",
  );
  assert.equal(ack.status, "ACKNOWLEDGED");

  // A reported breakdown must also appear on the mining event timeline.
  const events = expect(
    await app().inject({
      method: "GET",
      url: `/v1/mining/bookings/${miningBookingId}/events`,
      headers: auth(adminToken),
    }),
    200,
    "list events",
  );
  assert.ok(
    (events.items as { type: string }[]).some((e) => e.type === "BREAKDOWN_REPORTED"),
    "a breakdown must create an operational event",
  );
});

test("material changes flow through a change order with dual approval", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // A notes-only change is not material.
  const nonMaterial = await app().inject({
    method: "POST",
    url: `/v1/mining/bookings/${miningBookingId}/change-orders`,
    headers: auth(customerToken),
    payload: { reason: "Update the site contact", change: { fields: ["notes"] } },
  });
  assert.equal(nonMaterial.statusCode, 400, "a non-material change must be refused");

  const co = expect(
    await app().inject({
      method: "POST",
      url: `/v1/mining/bookings/${miningBookingId}/change-orders`,
      headers: auth(customerToken),
      payload: { reason: "Extend the hire by 7 days", change: { fields: ["endAt"], endAt: new Date(Date.now() + 40 * 86_400_000).toISOString() } },
    }),
    201,
    "create change order",
  );
  changeOrderId = co.id;
  assert.equal(co.status, "AWAITING_CUSTOMER");

  // Customer approval moves it to operations; only operations may finalise it.
  const customerApproval = expect(
    await app().inject({
      method: "POST",
      url: `/v1/mining/change-orders/${changeOrderId}/decision`,
      headers: auth(customerToken),
      payload: { decision: "APPROVE", party: "CUSTOMER" },
    }),
    200,
    "customer approve change order",
  );
  assert.equal(customerApproval.status, "AWAITING_OPERATIONS");

  const customerAsOps = await app().inject({
    method: "POST",
    url: `/v1/mining/change-orders/${changeOrderId}/decision`,
    headers: auth(customerToken),
    payload: { decision: "APPROVE", party: "OPERATIONS" },
  });
  assert.equal(customerAsOps.statusCode, 403, "a customer must not approve on behalf of operations");

  const operationsApproval = expect(
    await app().inject({
      method: "POST",
      url: `/v1/mining/change-orders/${changeOrderId}/decision`,
      headers: auth(adminToken),
      payload: { decision: "APPROVE", party: "OPERATIONS" },
    }),
    200,
    "operations approve change order",
  );
  assert.equal(operationsApproval.status, "APPROVED");
  assert.ok(operationsApproval.operationsApprovedAt, "the operations approval must be timestamped");
});

test("mining dashboards respect role and scope boundaries", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const customerBoard = expect(
    await app().inject({ method: "GET", url: "/v1/mining/dashboards/customer", headers: auth(customerToken) }),
    200,
    "customer dashboard",
  );
  assert.ok(Array.isArray(customerBoard.projects.items));
  assert.ok(customerBoard.projects.items.some((p: { id: string }) => p.id === PROJECT_ID));
  assert.equal(typeof customerBoard.productionSummary.basis, "string", "a report must state its basis");

  // Cross-tenant boards require mining:manage.
  for (const url of ["/v1/mining/dashboards/operations", "/v1/mining/dashboards/finance"]) {
    const denied = await app().inject({ method: "GET", url, headers: auth(customerToken) });
    assert.equal(denied.statusCode, 403, `${url} must require the platform permission`);
  }

  for (const url of [
    "/v1/mining/dashboards/operations",
    "/v1/mining/dashboards/finance",
    "/v1/mining/dashboards/machine-owner",
    "/v1/mining/dashboards/operator",
    "/v1/mining/dashboards/technician",
  ]) {
    const res = await app().inject({ method: "GET", url, headers: auth(adminToken) });
    assert.equal(res.statusCode, 200, `${url} must be readable by operations`);
  }

  const finance = expect(
    await app().inject({ method: "GET", url: "/v1/mining/dashboards/finance", headers: auth(adminToken) }),
    200,
    "finance dashboard",
  );
  assert.ok(finance.definitions && typeof finance.definitions.utilisation === "string", "figures must define their basis");
  assert.ok(finance.miningBookings >= 1, "seeded mining bookings must be counted");
});

test("the construction journey still works after the mining changes", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const quote = expect(
    await app().inject({ method: "POST", url: "/v1/quotes", headers: auth(customerToken), payload: {} }),
    201,
    "construction quote",
  );

  // A clear future window; the demo lowbed and technician are free because the
  // seed only creates reference data (live demo operations are opt-in).
  const startAt = new Date(Date.now() + 70 * 86_400_000);
  const endAt = new Date(startAt.getTime() + 3 * 86_400_000);
  const configured = expect(
    await app().inject({
      method: "PATCH",
      url: `/v1/quotes/${quote.id}`,
      headers: auth(customerToken),
      payload: {
        currentStep: 5,
        machineId: CONSTRUCTION_MACHINE,
        operatorSource: "PLATFORM",
        operatorProfileId: CONSTRUCTION_OPERATOR,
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
    "configure construction quote",
  );
  assert.deepEqual(configured.issues, [], `construction configuration issues: ${JSON.stringify(configured.issues)}`);
  assert.ok(configured.pricing, "a construction quote must still price");

  expect(
    await app().inject({ method: "POST", url: `/v1/quotes/${quote.id}/hold`, headers: auth(customerToken), payload: {} }),
    201,
    "construction hold",
  );

  const booking = expect(
    await app().inject({ method: "POST", url: "/v1/bookings", headers: auth(customerToken), payload: { quoteId: quote.id } }),
    201,
    "construction booking",
  );
  assert.equal(booking.status, "PENDING_CONFIRMATION");
  assert.equal(booking.milestones.length, 12, "the construction dispatch chain must be intact");
  const storedVertical = await app().prisma.booking.findUniqueOrThrow({ where: { id: booking.id }, select: { vertical: true } });
  assert.equal(storedVertical.vertical, "CONSTRUCTION", "an ordinary booking must remain a construction booking");

  for (const participant of booking.participants as { id: string }[]) {
    expect(
      await app().inject({
        method: "POST",
        url: `/v1/bookings/${booking.id}/participants/${participant.id}/confirm`,
        headers: auth(customerToken),
        payload: { decision: "CONFIRM" },
      }),
      200,
      "confirm construction participant",
    );
  }

  const afterConfirm = expect(
    await app().inject({ method: "GET", url: `/v1/bookings/${booking.id}`, headers: auth(customerToken) }),
    200,
    "construction booking after confirm",
  );
  assert.equal(afterConfirm.status, "AWAITING_PAYMENT", "the construction flow must still reach awaiting payment");
});
