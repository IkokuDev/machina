import {
  DEFAULT_ROAD_FACTOR,
  isValidPoint,
  normalizeText,
  roundKm,
  roadDistanceKm,
  type GeoPoint,
} from "./index.js";

/**
 * Geospatial provider adapter (Workstream E).
 *
 * The platform never depends on a single maps vendor. A `GeoProvider` is asked
 * to geocode an address and to route between two points; the `manual` driver is
 * fully offline (a gazetteer built from the database + a road-factor estimate),
 * so the pilot works with no external key. `google` / `mapbox` drivers are used
 * only when the operator configures a key. Every caller must tolerate a null
 * geocode result and fall back to a manual override.
 */

export type GeoProviderName = "manual" | "google" | "mapbox";

export interface GeoPlace extends GeoPoint {
  /** Human label, e.g. "Idu Industrial District". */
  name: string;
  formattedAddress: string;
  cityCode?: string;
  serviceAreaCode?: string;
  provider: GeoProviderName;
}

export interface RouteResult {
  distanceKm: number;
  durationMinutes: number | null;
  /** "provider" when a routing API answered; "haversine" for the local estimate. */
  source: "provider" | "haversine";
}

export interface GeoProvider {
  readonly name: GeoProviderName;
  /** Resolve a free-text address to coordinates, or null when unresolved. */
  geocode(query: string): Promise<GeoPlace | null>;
  /** Travel distance between two points. */
  route(from: GeoPoint, to: GeoPoint): Promise<RouteResult>;
}

export interface GeoProviderConfig {
  provider: GeoProviderName;
  googleApiKey?: string;
  mapboxToken?: string;
  roadFactor: number;
}

/** Weighted token overlap between a query and a candidate place. */
function matchScore(query: string, place: GeoPlace): number {
  const tokens = query.split(" ").filter(Boolean);
  if (tokens.length === 0) return 0;
  const name = normalizeText(place.name);
  const codes = normalizeText(`${place.cityCode ?? ""} ${place.serviceAreaCode ?? ""}`);
  const address = normalizeText(place.formattedAddress);
  let score = 0;
  for (const token of tokens) {
    if (name.includes(token)) score += 3;
    else if (codes.includes(token)) score += 2;
    else if (address.includes(token)) score += 1;
  }
  return score;
}

/**
 * Offline driver. Geocoding matches against a gazetteer (typically the active
 * cities and service areas, which carry centroids); routing uses haversine ×
 * road factor. Deterministic and dependency-free — the default.
 */
export class ManualGeoProvider implements GeoProvider {
  readonly name = "manual" as const;

  constructor(
    private readonly gazetteer: GeoPlace[],
    private readonly roadFactor: number = DEFAULT_ROAD_FACTOR,
  ) {}

  async geocode(query: string): Promise<GeoPlace | null> {
    const normalized = normalizeText(query);
    if (normalized.length === 0) return null;
    let best: { place: GeoPlace; score: number } | null = null;
    for (const place of this.gazetteer) {
      const score = matchScore(normalized, place);
      if (score > 0 && (best === null || score > best.score)) best = { place, score };
    }
    return best?.place ?? null;
  }

  async route(from: GeoPoint, to: GeoPoint): Promise<RouteResult> {
    return {
      distanceKm: roundKm(roadDistanceKm(from, to, this.roadFactor)),
      durationMinutes: null,
      source: "haversine",
    };
  }
}

interface GoogleGeocodeResponse {
  results?: { formatted_address?: string; geometry?: { location?: { lat?: number; lng?: number } } }[];
}
interface GoogleDistanceResponse {
  rows?: { elements?: { distance?: { value?: number }; duration?: { value?: number } }[] }[];
}

/** Network budget for a live maps call; a hung vendor degrades to the estimate. */
const GEO_TIMEOUT_MS = 15_000;

/**
 * Google Maps Platform driver (geocoding + distance matrix). `baseUrl` is
 * injectable so the sandbox suite can point the *real* driver at a local fake
 * (`test/unit/provider-sandbox.test.ts`).
 */
export class GoogleGeoProvider implements GeoProvider {
  readonly name = "google" as const;

  constructor(
    private readonly apiKey: string,
    private readonly roadFactor: number = DEFAULT_ROAD_FACTOR,
    private readonly baseUrl: string = "https://maps.googleapis.com",
  ) {}

  async geocode(query: string): Promise<GeoPlace | null> {
    const url = `${this.baseUrl}/maps/api/geocode/json?address=${encodeURIComponent(
      query,
    )}&region=ng&key=${encodeURIComponent(this.apiKey)}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(GEO_TIMEOUT_MS) });
      if (!res.ok) return null;
      const json = (await res.json()) as GoogleGeocodeResponse;
      const first = json.results?.[0];
      const loc = first?.geometry?.location;
      if (!first || !loc || !isValidPoint({ latitude: loc.lat, longitude: loc.lng })) return null;
      return {
        latitude: loc.lat as number,
        longitude: loc.lng as number,
        name: first.formatted_address ?? query,
        formattedAddress: first.formatted_address ?? query,
        provider: this.name,
      };
    } catch {
      return null;
    }
  }

  async route(from: GeoPoint, to: GeoPoint): Promise<RouteResult> {
    const url =
      `${this.baseUrl}/maps/api/distancematrix/json` +
      `?origins=${from.latitude},${from.longitude}&destinations=${to.latitude},${to.longitude}` +
      `&mode=driving&key=${encodeURIComponent(this.apiKey)}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(GEO_TIMEOUT_MS) });
      if (!res.ok) return this.fallbackRoute(from, to);
      const json = (await res.json()) as GoogleDistanceResponse;
      const el = json.rows?.[0]?.elements?.[0];
      const metres = el?.distance?.value;
      if (typeof metres !== "number") return this.fallbackRoute(from, to);
      return {
        distanceKm: roundKm(metres / 1000),
        durationMinutes: typeof el?.duration?.value === "number" ? Math.round(el.duration.value / 60) : null,
        source: "provider",
      };
    } catch {
      return this.fallbackRoute(from, to);
    }
  }

  private fallbackRoute(from: GeoPoint, to: GeoPoint): RouteResult {
    return {
      distanceKm: roundKm(roadDistanceKm(from, to, this.roadFactor)),
      durationMinutes: null,
      source: "haversine",
    };
  }
}

interface MapboxGeocodeResponse {
  features?: { place_name?: string; center?: [number, number] }[];
}
interface MapboxDirectionsResponse {
  routes?: { distance?: number; duration?: number }[];
}

/** Mapbox driver (geocoding v5 + directions v5). `baseUrl` is injectable for the sandbox suite. */
export class MapboxGeoProvider implements GeoProvider {
  readonly name = "mapbox" as const;

  constructor(
    private readonly token: string,
    private readonly roadFactor: number = DEFAULT_ROAD_FACTOR,
    private readonly baseUrl: string = "https://api.mapbox.com",
  ) {}

  async geocode(query: string): Promise<GeoPlace | null> {
    const url =
      `${this.baseUrl}/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json` +
      `?country=ng&limit=1&access_token=${encodeURIComponent(this.token)}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(GEO_TIMEOUT_MS) });
      if (!res.ok) return null;
      const json = (await res.json()) as MapboxGeocodeResponse;
      const first = json.features?.[0];
      const center = first?.center; // [lng, lat]
      if (!first || !center || !isValidPoint({ latitude: center[1], longitude: center[0] })) return null;
      return {
        latitude: center[1],
        longitude: center[0],
        name: first.place_name ?? query,
        formattedAddress: first.place_name ?? query,
        provider: this.name,
      };
    } catch {
      return null;
    }
  }

  async route(from: GeoPoint, to: GeoPoint): Promise<RouteResult> {
    const url =
      `${this.baseUrl}/directions/v5/mapbox/driving/` +
      `${from.longitude},${from.latitude};${to.longitude},${to.latitude}` +
      `?overview=false&access_token=${encodeURIComponent(this.token)}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(GEO_TIMEOUT_MS) });
      if (!res.ok) return this.fallbackRoute(from, to);
      const json = (await res.json()) as MapboxDirectionsResponse;
      const first = json.routes?.[0];
      if (!first || typeof first.distance !== "number") return this.fallbackRoute(from, to);
      return {
        distanceKm: roundKm(first.distance / 1000),
        durationMinutes: typeof first.duration === "number" ? Math.round(first.duration / 60) : null,
        source: "provider",
      };
    } catch {
      return this.fallbackRoute(from, to);
    }
  }

  private fallbackRoute(from: GeoPoint, to: GeoPoint): RouteResult {
    return {
      distanceKm: roundKm(roadDistanceKm(from, to, this.roadFactor)),
      durationMinutes: null,
      source: "haversine",
    };
  }
}

/**
 * Select the configured driver. Falls back to the offline manual driver when the
 * chosen provider has no credential, so a misconfigured key degrades to an
 * offline estimate rather than failing a quote.
 */
export function createGeoProvider(config: GeoProviderConfig, gazetteer: GeoPlace[]): GeoProvider {
  if (config.provider === "google" && config.googleApiKey) {
    return new GoogleGeoProvider(config.googleApiKey, config.roadFactor);
  }
  if (config.provider === "mapbox" && config.mapboxToken) {
    return new MapboxGeoProvider(config.mapboxToken, config.roadFactor);
  }
  return new ManualGeoProvider(gazetteer, config.roadFactor);
}
