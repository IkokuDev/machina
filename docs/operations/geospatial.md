# Geospatial & Mobilisation Distance (Workstream E)

The platform turns a delivery address into coordinates, assigns it to a
**service area**, and computes a **mobilisation distance** that selects a
**distance zone** and, where configured, a distance-based flatbed (lowbed) rate
card. Everything is reproducible from stored inputs, and the pilot works fully
**offline** — no map vendor key is required.

## Design principles

- **Offline-first.** The default provider is a **manual gazetteer** built from the
  active cities + service-area centroids in the database, with a haversine
  estimate for routing. A misconfigured or missing vendor key degrades to this
  offline estimate rather than failing a quote.
- **Derived membership, not hand-assignment.** A geocoded point belongs to the
  nearest service area whose **coverage radius** contains it. Membership is
  computed (`nearestServiceArea`), so it can never drift from the data.
- **Manual override wins.** An operator-supplied distance is stamped
  `DistanceSource.MANUAL` and survives every later recompute until cleared.
- **Nothing Abuja-specific is hardcoded.** Centroids, radii and zones are seed /
  policy rows; the code is city-agnostic (brief §10).

## Provider adapter

`apps/api/src/lib/geo/provider.ts` defines a single `GeoProvider` interface
(`geocode`, `route`) with three drivers:

| Driver | `GEO_PROVIDER` | Geocoding | Routing | Credential |
| --- | --- | --- | --- | --- |
| Manual (default) | `manual` | gazetteer token match | haversine × road factor | none |
| Google | `google` | Geocoding API | Distance Matrix API | `GOOGLE_MAPS_API_KEY` |
| Mapbox | `mapbox` | Geocoding v5 | Directions v5 | `MAPBOX_ACCESS_TOKEN` |

`createGeoProvider()` selects the driver; when the chosen provider's credential
is absent it silently falls back to the **manual** driver, so a missing key never
blocks a booking. Both live drivers also fall back to the haversine estimate if
their API call fails.

`GEO_ROAD_FACTOR` (default `1.3`) scales the straight-line distance to
approximate driving distance for the manual driver **and** is the fallback factor
for the live drivers. This is an estimate to be tuned against field data.

### Pure primitives (`lib/geo/index.ts`)

No I/O — every function is a deterministic transform:

- `haversineKm(a, b)` — great-circle distance.
- `roadDistanceKm(a, b, factor)` — haversine × road factor.
- `roundKm(km)` — half-up to two decimals (the stored precision).
- `classifyDistanceZone(km, zones)` — half-open `[minKm, maxKm)`; a null `maxKm`
  is open-ended; when configuration overlaps the zone with the **highest
  `minKm`** wins (deterministic).
- `nearestServiceArea(point, areas)` — an area whose radius **contains** the point
  beats a merely-nearer one; areas without coordinates are ignored.
- `normalizeText` / `isValidPoint` — fuzzy-match and coordinate-range guards.

## Service layer

`apps/api/src/modules/locations/service.ts`:

| Function | Purpose |
| --- | --- |
| `buildGazetteer(app)` | Active cities + service areas that carry a centroid → `GeoPlace[]`. |
| `geocodeAddress(app, query, cityCode?)` | Provider geocode + derived service-area membership. |
| `searchPlaces(app, query, limit)` | Offline gazetteer search (falls back to provider fuzzy match). |
| `resolveServiceAreaMembership(app, cityId, point)` | Which area a coordinate falls in. |
| `routeDistance(app, cityId, from, to, manualKm?)` | Distance + zone, honouring a manual override. |
| `distanceZoneForCity(app, cityId, km)` | The zone a kilometre value falls into. |

## API

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/v1/locations/search?q=&limit=` | public | Offline address search over the gazetteer. |
| `POST` | `/v1/locations/geocode` | public (rate-limited 60/min) | Address → coordinates + service-area membership. |
| `POST` | `/v1/locations/distance` | public (rate-limited 60/min) | Distance + zone between two points, with optional `manualKm`. |
| `GET` | `/v1/locations/cities/:code/nearest-service-area?lat=&lng=` | public | Which service area a coordinate falls in. |
| `POST` | `/v1/sites` | `onboarding:self` | Pin a customer site (geocodes + assigns a service area; writes `site.created`). |
| `GET` | `/v1/sites` | `location:read` | The caller's pinned sites (tenant-scoped). |

`GET /v1/locations/cities/:code` additionally exposes each city's and service
area's `latitude` / `longitude` so the client can render a picker.

## Quote integration

A quote carries pinned site coordinates + the resolved mobilisation distance:

| Field (`QuoteSession`) | Meaning |
| --- | --- |
| `siteLatitude` / `siteLongitude` | The pinned worksite. |
| `distanceKm` | Resolved one-way distance (2 dp). |
| `distanceZoneId` | The matched `DistanceZone`. |
| `distanceSource` | `PROVIDER` (coords/provider estimate) or `MANUAL` (override). |

`resolveQuoteDistance()` (in `modules/quotes/service.ts`):
1. A `MANUAL` override wins.
2. Otherwise the distance runs from the **city centre** (lowbed depot proxy) to
   the pinned site, scaled by `GEO_ROAD_FACTOR`.
3. The distance is classified into a `DistanceZone`.

Lowbed rate-card resolution then prefers, in order: **(vehicle + zone)** →
**(city + zone)** → **(vehicle, no zone)** → **(city, no zone)**. A card's
`perKmMinor`, when set, is added to the lowbed line as `perKm × distanceKm` (see
`modules/pricing/engine.ts`).

The client (`apps/web/src/app/book/page.tsx`, step “1b · Delivery site`) pins a
site by geocoding an address and shows the resolved distance + whether it was a
manual override; a **manual distance override** input clears/overrides the
estimate.

## Data model (additive)

Migration `20261201150000_add_geospatial` (additive only — existing rows keep
`NULL` coordinates and are treated as “not yet geocoded”):

- `service_area`: `latitude`, `longitude` (Decimal 9,6), `radiusKm` (Decimal 6,2).
- `quote_session`: `siteLatitude`, `siteLongitude`, `distanceKm` (Decimal 8,2),
  `distanceZoneId`, `distanceSource`.
- New enum `DistanceSource { PROVIDER, MANUAL }`.

Rollback: drop the added columns and the enum; no existing column or row is
altered.

## Seed data

`packages/db/prisma/seed.ts` gives all 11 Abuja service areas an approximate
centroid + radius (Idu, Karmo, Gudu, Kugbo, Airport Road, Lugbe, Sabon Lugbe,
Kubwa, Kuje, Bwari, Gwagwalada) and the city a centre. **These coordinates are
approximate and must be field-validated during the pilot.** The four distance
zones (`ZONE_1` 0–15 km, `ZONE_2` 15–35 km, `ZONE_3` 35–60 km, `ZONE_4` 60+ km)
are seeded with the city-wide lowbed card (no zone-specific card by default).

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `GEO_PROVIDER` | `manual` | `manual` \| `google` \| `mapbox`. |
| `GOOGLE_MAPS_API_KEY` | — | Required when `GEO_PROVIDER=google` (fatal when deployed). |
| `MAPBOX_ACCESS_TOKEN` | — | Required when `GEO_PROVIDER=mapbox` (fatal when deployed). |
| `GEO_ROAD_FACTOR` | `1.3` | Straight-line → road-distance scale. |

Selecting a live provider without its credential is **fatal when deployed**
(`staging`/`production`) and a **warning locally** — and at runtime it degrades to
the offline manual estimate regardless.

## Verifying the slice

```bash
pnpm generate          # regenerate the Prisma client for the new fields/enum
pnpm db:start          # boot the embedded dev Postgres (port 5433)
pnpm db:migrate        # applies 20261201150000_add_geospatial
pnpm db:seed           # service-area centroids + distance zones
pnpm typecheck         # 4/4 packages
pnpm --filter @abuja/api test:unit   # includes test/unit/geo.test.ts
pnpm --filter @abuja/api test:e2e    # includes test/e2e/geospatial.test.ts
pnpm build             # API bundle + web (15 pages)
```

## Gaps (tracked, not yet built)

- **Live-provider integration tests** — the `google` / `mapbox` drivers are
  unit-covered for selection and fallback only; a live key is required to
  exercise the network paths end-to-end.
- **Route geometry / travel time** — the manual driver estimates distance only
  (no ETA); a routing provider is needed for duration-aware scheduling.
- **Zone-specific lowbed rate cards** — the resolution order supports them, but
  the seed ships only a city-wide card; per-zone cards await finance input.
- **Default depot location** — the city centre is a proxy for the lowbed depot;
  a real depot coordinate should replace it before distance pricing is trusted.

## Requires human / financial / field validation

- **Centroid + radius accuracy** — the seeded coordinates and coverage radii are
  approximations; they must be validated on the ground (or replaced by a
  geocoding provider) before membership drives pricing.
- **Road-detour factor** — `GEO_ROAD_FACTOR=1.3` is a placeholder; calibrate
  against real driving distances in Abuja.
- **Distance-pricing policy** — whether/how mobilisation distance affects the
  customer price is a commercial decision owned by finance, not the platform.
