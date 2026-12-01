import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * End-to-end coverage for the geospatial slice (Workstream E): the offline
 * gazetteer (search + geocode), service-area membership, distance + zone
 * resolution, site pinning, and how a pinned site flows into quote pricing.
 */

const CUSTOMER_PHONE = "+2348000000002";
const MACHINE_ID = "machine_demo_cat320";
const OPERATOR_ID = "operator_demo_cat320";

// Seeded centroids: Abuja city centre and the Idu Industrial District.
const ABUJA = { latitude: 9.0765, longitude: 7.3986 };
const IDU = { latitude: 9.0367, longitude: 7.3924 };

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

test("geospatial: search, geocode, membership, distance and site pinning drive quote pricing", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  customerToken = await login(CUSTOMER_PHONE);

  // --- Gazetteer search (offline, no provider key) -------------------------
  const search = expect(
    await app().inject({ method: "GET", url: "/v1/locations/search?q=Idu" }),
    200,
    "search",
  );
  assert.ok(search.items.length >= 1, "search must return the Idu service area");
  assert.ok(
    (search.items as { name: string }[]).some((p) => /idu/i.test(p.name)),
    "the search hit must include the Idu area",
  );

  // --- Geocode an address + derive service-area membership -----------------
  const geocoded = expect(
    await app().inject({
      method: "POST",
      url: "/v1/locations/geocode",
      payload: { address: "Idu Industrial District", cityCode: "ABUJA" },
    }),
    200,
    "geocode",
  );
  assert.ok(geocoded.match, "the gazetteer must resolve the Idu address");
  assert.equal(geocoded.serviceArea?.area.code, "IDU", "the point must fall in the Idu service area");
  assert.equal(geocoded.serviceArea?.withinRadius, true);

  // --- Nearest service area for a raw coordinate ---------------------------
  const nearest = expect(
    await app().inject({
      method: "GET",
      url: `/v1/locations/cities/ABUJA/nearest-service-area?lat=${IDU.latitude}&lng=${IDU.longitude}`,
    }),
    200,
    "nearest-service-area",
  );
  assert.equal(nearest.membership?.area.code, "IDU");

  // --- Distance + zone (provider estimate) ---------------------------------
  const distance = expect(
    await app().inject({
      method: "POST",
      url: "/v1/locations/distance",
      payload: { cityCode: "ABUJA", from: ABUJA, to: IDU },
    }),
    200,
    "distance",
  );
  assert.ok(distance.distanceKm > 4 && distance.distanceKm < 7, `expected ~5.8 km, got ${distance.distanceKm}`);
  assert.equal(distance.source, "haversine", "the default manual provider estimates via haversine");
  assert.equal(distance.zone?.code, "ZONE_1", "city centre → Idu falls in the 0–15 km zone");

  // --- Distance honours a manual override ----------------------------------
  const manual = expect(
    await app().inject({
      method: "POST",
      url: "/v1/locations/distance",
      payload: { cityCode: "ABUJA", from: ABUJA, to: IDU, manualKm: 42 },
    }),
    200,
    "distance (manual)",
  );
  assert.equal(manual.source, "manual");
  assert.equal(manual.distanceKm, 42);
  assert.equal(manual.zone?.code, "ZONE_3", "42 km falls in the 35–60 km zone");

  // --- Site pinning (authenticated) ----------------------------------------
  const site = expect(
    await app().inject({
      method: "POST",
      url: "/v1/sites",
      headers: auth(customerToken),
      payload: { label: "Idu worksite", addressLine: "Idu Industrial District", cityCode: "ABUJA" },
    }),
    201,
    "create site",
  );
  assert.ok(site.id, "a site must be created");
  assert.equal(site.serviceAreaId, geocoded.serviceArea.area.id, "site membership is derived from the geocode");
  assert.ok(site.latitude && site.longitude, "the site carries the geocoded coordinates");

  const sites = expect(
    await app().inject({ method: "GET", url: "/v1/sites", headers: auth(customerToken) }),
    200,
    "list sites",
  );
  assert.ok(
    (sites.items as { id: string }[]).some((s) => s.id === site.id),
    "the created site must appear in the caller's sites",
  );

  // --- A pinned site flows into the quote's distance + zone -----------------
  const quote = expect(
    await app().inject({ method: "POST", url: "/v1/quotes", headers: auth(customerToken), payload: {} }),
    201,
    "create quote",
  );
  const startAt = new Date(Date.now() + 3 * 86_400_000);
  const endAt = new Date(startAt.getTime() + 3 * 86_400_000);

  const pinned = expect(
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
        includeLowbed: false,
        siteAddress: "Idu Industrial District",
        siteLatitude: IDU.latitude,
        siteLongitude: IDU.longitude,
      },
    }),
    200,
    "configure quote with pinned site",
  );
  assert.deepEqual(pinned.issues, [], `configuration issues: ${JSON.stringify(pinned.issues)}`);
  assert.equal(pinned.configuration.distanceSource, "PROVIDER", "a pinned site yields a provider-estimated distance");
  assert.ok(Number(pinned.configuration.distanceKm) > 4, "the resolved distance must be positive");
  assert.ok(pinned.configuration.distanceZoneId, "the resolved distance must map to a zone");

  // --- A manual override on the quote wins and is stamped MANUAL ------------
  const overridden = expect(
    await app().inject({
      method: "PATCH",
      url: `/v1/quotes/${quote.id}`,
      headers: auth(customerToken),
      payload: { manualDistanceKm: 42 },
    }),
    200,
    "override quote distance",
  );
  assert.equal(overridden.configuration.distanceSource, "MANUAL");
  assert.equal(Number(overridden.configuration.distanceKm), 42);
  assert.ok(overridden.configuration.distanceZoneId, "the manual distance still resolves a zone");
});
