import type { FastifyInstance } from "fastify";
import { env } from "../../env.js";
import {
  classifyDistanceZone,
  nearestServiceArea,
  roundKm,
  type GeoPoint,
  type ServiceAreaLike,
  type ZoneLike,
} from "../../lib/geo/index.js";
import { createGeoProvider, type GeoPlace, type GeoProvider, type RouteResult } from "../../lib/geo/provider.js";

/**
 * Geospatial service (Workstream E). Turns a free-text address into coordinates,
 * assigns the point to a service area, and computes mobilisation distance +
 * distance zone. The provider adapter (`lib/geo`) is selected from config; the
 * database supplies the gazetteer (city + service-area centroids).
 */

/** Prisma Decimal (or number/null) -> number/null. */
function toNum(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function toServiceAreaLike(a: {
  id: string;
  code: string;
  name: string;
  latitude: unknown;
  longitude: unknown;
  radiusKm: unknown;
}): ServiceAreaLike {
  return {
    id: a.id,
    code: a.code,
    name: a.name,
    latitude: toNum(a.latitude),
    longitude: toNum(a.longitude),
    radiusKm: toNum(a.radiusKm),
  };
}

export function toZoneLike(z: {
  id: string;
  code: string;
  name: string;
  minKm: unknown;
  maxKm: unknown;
  sortOrder: number;
}): ZoneLike {
  return {
    id: z.id,
    code: z.code,
    name: z.name,
    minKm: toNum(z.minKm),
    maxKm: toNum(z.maxKm),
    sortOrder: z.sortOrder,
  };
}

/** The active cities + service areas that carry a centroid, as provider places. */
export async function buildGazetteer(app: FastifyInstance): Promise<GeoPlace[]> {
  const [cities, areas] = await Promise.all([
    app.prisma.city.findMany({ where: { isActive: true } }),
    app.prisma.serviceArea.findMany({ where: { isActive: true }, include: { city: true } }),
  ]);

  const places: GeoPlace[] = [];
  for (const c of cities) {
    const latitude = toNum(c.latitude);
    const longitude = toNum(c.longitude);
    if (latitude === null || longitude === null) continue;
    places.push({
      latitude,
      longitude,
      name: c.name,
      formattedAddress: `${c.name}, Nigeria`,
      cityCode: c.code,
      provider: "manual",
    });
  }
  for (const a of areas) {
    const latitude = toNum(a.latitude);
    const longitude = toNum(a.longitude);
    if (latitude === null || longitude === null) continue;
    places.push({
      latitude,
      longitude,
      name: a.name,
      formattedAddress: `${a.name}, ${a.city.name}`,
      cityCode: a.city.code,
      serviceAreaCode: a.code,
      provider: "manual",
    });
  }
  return places;
}

export async function geoProvider(app: FastifyInstance): Promise<GeoProvider> {
  const gazetteer = await buildGazetteer(app);
  // Workstream I: switching to a paid live provider is a staged rollout. Even
  // when GEO_PROVIDER selects google/mapbox, the `geo.live_provider` flag must
  // be on — otherwise we stay on the offline estimate (the pilot default).
  const live = await app.flags.isEnabled("geo.live_provider", {});
  return createGeoProvider(
    {
      provider: live ? env.GEO_PROVIDER : "manual",
      googleApiKey: env.GOOGLE_MAPS_API_KEY,
      mapboxToken: env.MAPBOX_ACCESS_TOKEN,
      roadFactor: env.GEO_ROAD_FACTOR,
    },
    gazetteer,
  );
}

export interface AreaMembershipResult {
  area: { id: string; code: string; name: string };
  distanceKm: number;
  withinRadius: boolean;
}

/** Which service area a point falls in (or is nearest to) within a city. */
export async function resolveServiceAreaMembership(
  app: FastifyInstance,
  cityId: string,
  point: GeoPoint,
): Promise<AreaMembershipResult | null> {
  const areas = await app.prisma.serviceArea.findMany({ where: { cityId, isActive: true } });
  const membership = nearestServiceArea(point, areas.map(toServiceAreaLike));
  if (!membership) return null;
  return {
    area: { id: membership.area.id, code: membership.area.code, name: membership.area.name },
    distanceKm: membership.distanceKm,
    withinRadius: membership.withinRadius,
  };
}

export interface GeocodeResult {
  provider: GeoProvider["name"];
  match: GeoPlace | null;
  city: { id: string; code: string; name: string } | null;
  serviceArea: AreaMembershipResult | null;
}

/**
 * Resolve an address. When the provider resolves a point the point is also
 * assigned to a service area (membership is derived, never hand-entered).
 */
export async function geocodeAddress(
  app: FastifyInstance,
  query: string,
  cityCode?: string,
): Promise<GeocodeResult> {
  const provider = await geoProvider(app);
  const match = await provider.geocode(query);
  if (!match) return { provider: provider.name, match: null, city: null, serviceArea: null };

  const city = await app.prisma.city.findFirst({
    where: { code: cityCode ?? match.cityCode ?? undefined, isActive: true },
  });
  const resolvedCity = city ? { id: city.id, code: city.code, name: city.name } : null;
  const serviceArea = city ? await resolveServiceAreaMembership(app, city.id, match) : null;
  return { provider: provider.name, match, city: resolvedCity, serviceArea };
}

/** Free-text search over the gazetteer (offline address lookup). */
export async function searchPlaces(
  app: FastifyInstance,
  query: string,
  limit = 5,
): Promise<GeoPlace[]> {
  const provider = await geoProvider(app);
  const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (escaped.length < 2) return [];
  const pattern = new RegExp(escaped, "i");
  const gazetteer = await buildGazetteer(app);
  const matches = gazetteer.filter(
    (p) => pattern.test(p.name) || pattern.test(p.formattedAddress) || (p.serviceAreaCode ?? "").match(pattern),
  );
  // Fall back to the provider's fuzzy match when no literal substring is found.
  if (matches.length === 0) {
    const single = await provider.geocode(query);
    return single ? [single] : [];
  }
  return matches.slice(0, limit);
}

export interface DistanceResult {
  distanceKm: number;
  durationMinutes: number | null;
  source: "provider" | "haversine" | "manual";
  zone: { id: string; code: string; name: string } | null;
}

/**
 * Distance between two points, honouring a manual override. The corresponding
 * distance zone for the city is attached when zones are configured.
 */
export async function routeDistance(
  app: FastifyInstance,
  cityId: string,
  from: GeoPoint,
  to: GeoPoint,
  manualKm?: number | null,
): Promise<DistanceResult> {
  let distanceKm: number;
  let durationMinutes: number | null = null;
  let source: DistanceResult["source"];

  if (manualKm !== undefined && manualKm !== null) {
    distanceKm = roundKm(manualKm);
    source = "manual";
  } else {
    const provider = await geoProvider(app);
    const route: RouteResult = await provider.route(from, to);
    distanceKm = roundKm(route.distanceKm);
    durationMinutes = route.durationMinutes;
    source = route.source;
  }

  const zone = await distanceZoneForCity(app, cityId, distanceKm);
  return { distanceKm, durationMinutes, source, zone };
}

/** The distance zone a kilometre value falls into for a city, if any. */
export async function distanceZoneForCity(
  app: FastifyInstance,
  cityId: string,
  km: number,
): Promise<{ id: string; code: string; name: string } | null> {
  const zones = await app.prisma.distanceZone.findMany({ where: { cityId, isActive: true } });
  const zone = classifyDistanceZone(km, zones.map(toZoneLike));
  return zone ? { id: zone.id, code: zone.code, name: zone.name } : null;
}
