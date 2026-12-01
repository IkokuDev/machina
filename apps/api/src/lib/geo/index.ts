/**
 * Pure geospatial primitives (Workstream E). No I/O — every function here is a
 * deterministic transform, so a distance or zone assignment can always be
 * reproduced from stored inputs. Network calls live in `provider.ts`.
 *
 * All distances are kilometres. The straight-line (haversine) distance is
 * scaled by a road factor to approximate driving distance until a routing
 * provider is configured.
 */

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_KM = 6371.0088;

/** Straight-line distance is scaled by this to approximate road distance. */
export const DEFAULT_ROAD_FACTOR = 1.3;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Great-circle (haversine) distance in kilometres between two points. */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Road-distance approximation: haversine scaled by a detour factor. */
export function roadDistanceKm(a: GeoPoint, b: GeoPoint, factor = DEFAULT_ROAD_FACTOR): number {
  return haversineKm(a, b) * factor;
}

/** Round to two decimals — the precision the database stores. */
export function roundKm(km: number): number {
  return Math.round(km * 100) / 100;
}

export interface ZoneLike {
  id: string;
  code: string;
  name: string;
  minKm: number | null;
  maxKm: number | null;
  sortOrder: number;
}

/**
 * Assign a distance to its distance zone. Zones are half-open `[minKm, maxKm)`;
 * a null `maxKm` is open-ended. When configuration overlaps, the zone with the
 * highest `minKm` wins — deterministic, independent of row order.
 */
export function classifyDistanceZone(km: number, zones: ZoneLike[]): ZoneLike | null {
  const matches = zones.filter((z) => {
    const min = z.minKm ?? 0;
    const max = z.maxKm;
    return km >= min && (max === null || km < max);
  });
  if (matches.length === 0) return null;
  const sorted = [...matches].sort((a, b) => (b.minKm ?? 0) - (a.minKm ?? 0));
  return sorted[0] ?? null;
}

export interface ServiceAreaLike {
  id: string;
  code: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
  radiusKm: number | null;
}

export interface AreaMembership {
  area: ServiceAreaLike;
  distanceKm: number;
  withinRadius: boolean;
}

/**
 * Nearest service area to a point. An area whose radius contains the point
 * always beats a merely-nearer one, so membership reflects coverage rather than
 * raw proximity. Returns null when no area has coordinates configured.
 */
export function nearestServiceArea(point: GeoPoint, areas: ServiceAreaLike[]): AreaMembership | null {
  const located = areas.filter(
    (a): a is ServiceAreaLike & { latitude: number; longitude: number } =>
      a.latitude !== null && a.longitude !== null,
  );
  if (located.length === 0) return null;

  let best: AreaMembership | null = null;
  for (const area of located) {
    const distanceKm = haversineKm(point, { latitude: area.latitude, longitude: area.longitude });
    const withinRadius = area.radiusKm !== null && distanceKm <= area.radiusKm;
    const current: AreaMembership = { area, distanceKm: roundKm(distanceKm), withinRadius };
    if (best === null) {
      best = current;
      continue;
    }
    if (withinRadius && !best.withinRadius) best = current;
    else if (withinRadius === best.withinRadius && current.distanceKm < best.distanceKm) best = current;
  }
  return best;
}

/** Lower-case, collapse whitespace and strip punctuation for fuzzy matching. */
export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** In-range coordinate check — guards against a provider returning junk. */
export function isValidPoint(p: { latitude?: unknown; longitude?: unknown }): boolean {
  const { latitude, longitude } = p;
  return (
    typeof latitude === "number" &&
    typeof longitude === "number" &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}
