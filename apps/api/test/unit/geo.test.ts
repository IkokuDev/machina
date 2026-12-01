import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyDistanceZone,
  DEFAULT_ROAD_FACTOR,
  haversineKm,
  isValidPoint,
  nearestServiceArea,
  normalizeText,
  roadDistanceKm,
  roundKm,
  type ServiceAreaLike,
  type ZoneLike,
} from "../../src/lib/geo/index.js";
import { createGeoProvider, ManualGeoProvider, type GeoPlace } from "../../src/lib/geo/provider.js";

/**
 * Unit coverage for the geospatial primitives + provider adapter (Workstream E).
 * Every primitive is a pure transform, so distances and zone assignments are
 * exactly assertable from fixed inputs.
 */

const ABUJA = { latitude: 9.0765, longitude: 7.3986 };
const IDU = { latitude: 9.0367, longitude: 7.3924 };

test("haversineKm returns the great-circle distance between two points", () => {
  const km = haversineKm(ABUJA, IDU);
  // City centre to Idu is ~4.5 km straight-line.
  assert.ok(km > 4 && km < 5, `expected ~4.5 km, got ${km}`);
});

test("haversineKm is zero for identical points and symmetric", () => {
  assert.equal(haversineKm(ABUJA, ABUJA), 0);
  assert.ok(Math.abs(haversineKm(ABUJA, IDU) - haversineKm(IDU, ABUJA)) < 1e-9);
});

test("roadDistanceKm scales the straight-line distance by the road factor", () => {
  const straight = haversineKm(ABUJA, IDU);
  assert.ok(Math.abs(roadDistanceKm(ABUJA, IDU) - straight * DEFAULT_ROAD_FACTOR) < 1e-9);
  assert.ok(Math.abs(roadDistanceKm(ABUJA, IDU, 2) - straight * 2) < 1e-9);
});

test("roundKm keeps two decimals", () => {
  assert.equal(roundKm(12.345), 12.35);
  assert.equal(roundKm(12.344), 12.34);
  assert.equal(roundKm(0), 0);
});

const zones: ZoneLike[] = [
  { id: "z1", code: "ZONE_1", name: "0–15 km", minKm: 0, maxKm: 15, sortOrder: 1 },
  { id: "z2", code: "ZONE_2", name: "15–35 km", minKm: 15, maxKm: 35, sortOrder: 2 },
  { id: "z3", code: "ZONE_3", name: "35–60 km", minKm: 35, maxKm: 60, sortOrder: 3 },
  { id: "z4", code: "ZONE_4", name: "60+ km", minKm: 60, maxKm: null, sortOrder: 4 },
];

test("classifyDistanceZone uses half-open [min, max) boundaries", () => {
  assert.equal(classifyDistanceZone(0, zones)?.code, "ZONE_1");
  assert.equal(classifyDistanceZone(14.99, zones)?.code, "ZONE_1");
  assert.equal(classifyDistanceZone(15, zones)?.code, "ZONE_2"); // 15 is the start of ZONE_2
  assert.equal(classifyDistanceZone(35, zones)?.code, "ZONE_3");
  assert.equal(classifyDistanceZone(59.99, zones)?.code, "ZONE_3");
  assert.equal(classifyDistanceZone(60, zones)?.code, "ZONE_4");
  assert.equal(classifyDistanceZone(500, zones)?.code, "ZONE_4"); // open-ended top zone
});

test("classifyDistanceZone returns null when no zone matches", () => {
  const gapped: ZoneLike[] = [{ id: "z", code: "GAP", name: "gap", minKm: 10, maxKm: 20, sortOrder: 1 }];
  assert.equal(classifyDistanceZone(5, gapped), null);
});

test("classifyDistanceZone picks the highest minKm when zones overlap", () => {
  const overlapping: ZoneLike[] = [
    { id: "wide", code: "WIDE", name: "wide", minKm: 0, maxKm: 100, sortOrder: 1 },
    { id: "narrow", code: "NARROW", name: "narrow", minKm: 40, maxKm: 100, sortOrder: 2 },
  ];
  assert.equal(classifyDistanceZone(50, overlapping)?.code, "NARROW");
});

const areas: ServiceAreaLike[] = [
  { id: "idu", code: "IDU", name: "Idu", latitude: 9.0367, longitude: 7.3924, radiusKm: 6 },
  { id: "karmo", code: "KARMO", name: "Karmo", latitude: 9.0667, longitude: 7.4167, radiusKm: 3 },
];

test("nearestServiceArea prefers an area whose radius contains the point", () => {
  // A point just outside Karmo's 3 km radius but inside Idu's 6 km radius.
  const membership = nearestServiceArea({ latitude: 9.04, longitude: 7.395 }, areas);
  assert.ok(membership);
  assert.equal(membership?.area.code, "IDU");
  assert.equal(membership?.withinRadius, true);
});

test("nearestServiceArea ignores areas without coordinates", () => {
  const noCoords: ServiceAreaLike[] = [
    { id: "x", code: "X", name: "X", latitude: null, longitude: null, radiusKm: 5 },
  ];
  assert.equal(nearestServiceArea(ABUJA, noCoords), null);
});

test("nearestServiceArea rounds the reported distance", () => {
  const membership = nearestServiceArea(ABUJA, areas);
  assert.ok(membership);
  // Two decimals (the stored precision).
  assert.equal(membership?.distanceKm, roundKm(membership!.distanceKm));
});

test("normalizeText lower-cases, strips punctuation and collapses whitespace", () => {
  assert.equal(normalizeText("  Idu Industrial,  District! "), "idu industrial district");
});

test("isValidPoint accepts in-range coordinates and rejects junk", () => {
  assert.equal(isValidPoint({ latitude: 9.07, longitude: 7.39 }), true);
  assert.equal(isValidPoint({ latitude: 100, longitude: 7 }), false);
  assert.equal(isValidPoint({ latitude: 9, longitude: 200 }), false);
  assert.equal(isValidPoint({ latitude: Number.NaN, longitude: 7 }), false);
  assert.equal(isValidPoint({ latitude: "9" as unknown, longitude: 7 }), false);
});

const gazetteer: GeoPlace[] = [
  {
    latitude: 9.0367,
    longitude: 7.3924,
    name: "Idu Industrial District",
    formattedAddress: "Idu Industrial District, Abuja",
    cityCode: "ABUJA",
    serviceAreaCode: "IDU",
    provider: "manual",
  },
  {
    latitude: 9.0765,
    longitude: 7.3986,
    name: "Abuja",
    formattedAddress: "Abuja, Nigeria",
    cityCode: "ABUJA",
    provider: "manual",
  },
];

test("ManualGeoProvider geocodes against the gazetteer", async () => {
  const provider = new ManualGeoProvider(gazetteer);
  const match = await provider.geocode("Idu Industrial");
  assert.equal(match?.serviceAreaCode, "IDU");
});

test("ManualGeoProvider returns null for an empty or unmatched query", async () => {
  const provider = new ManualGeoProvider(gazetteer);
  assert.equal(await provider.geocode(""), null);
  assert.equal(await provider.geocode("zzzzzz"), null);
});

test("ManualGeoProvider routes with the haversine road estimate", async () => {
  const provider = new ManualGeoProvider(gazetteer, 1.3);
  const route = await provider.route(ABUJA, IDU);
  assert.equal(route.source, "haversine");
  assert.equal(route.durationMinutes, null);
  assert.ok(route.distanceKm > 4 && route.distanceKm < 7);
});

test("createGeoProvider falls back to the offline manual driver without a key", () => {
  const provider = createGeoProvider(
    { provider: "google", roadFactor: 1.3 }, // no googleApiKey
    gazetteer,
  );
  assert.equal(provider.name, "manual");

  const mapbox = createGeoProvider({ provider: "mapbox", roadFactor: 1.3 }, gazetteer);
  assert.equal(mapbox.name, "manual");
});

test("createGeoProvider selects the configured driver when a credential is present", () => {
  const google = createGeoProvider({ provider: "google", googleApiKey: "key", roadFactor: 1.3 }, gazetteer);
  assert.equal(google.name, "google");

  const mapbox = createGeoProvider({ provider: "mapbox", mapboxToken: "token", roadFactor: 1.3 }, gazetteer);
  assert.equal(mapbox.name, "mapbox");
});
