import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { notFound } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { createTtlCache } from "../../lib/cache.js";
import { cursorArgs, cursorPaginationSchema, toCursorPage } from "../../lib/pagination.js";
import type { AuthContext } from "../../plugins/auth.js";
import { geocodeAddress, resolveServiceAreaMembership, routeDistance, searchPlaces } from "./service.js";

/**
 * Reference data for locations (public, so the configurator can render
 * territories before sign-in) plus the geospatial adapter endpoints and
 * customer site pinning (Workstream E).
 */

const pointSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

const geocodeSchema = z.object({
  address: z.string().min(3).max(400),
  cityCode: z.string().min(1).optional(),
});

const distanceSchema = z.object({
  cityCode: z.string().min(1),
  from: pointSchema,
  to: pointSchema,
  /** Operator-supplied distance (km) that overrides the provider estimate. */
  manualKm: z.number().positive().max(5000).optional(),
});

const createSiteSchema = z.object({
  label: z.string().min(1).max(120),
  addressLine: z.string().min(3).max(400),
  cityCode: z.string().min(1),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  serviceAreaId: z.string().min(1).optional(),
  accessNotes: z.string().max(500).optional(),
});

async function resolveCityId(app: FastifyInstance, cityCode: string): Promise<string> {
  const city = await app.prisma.city.findFirst({ where: { code: cityCode, isActive: true }, select: { id: true } });
  if (!city) throw notFound(`City ${cityCode} not found`);
  return city.id;
}

export async function locationRoutes(app: FastifyInstance) {
  // Reference data (cities, corridors, distance zones, operating hours) is
  // seed-owned and only changes by a data operation, so it is safe to serve a
  // few seconds stale. This keeps the configurator's territory lookups off the
  // database on every render (Workstream L).
  const REFERENCE_TTL_MS = 60_000;

  const citiesCache = createTtlCache(async () => {
    const cities = await app.prisma.city.findMany({
      where: { isActive: true },
      include: { region: { include: { country: true } } },
      orderBy: { name: "asc" },
    });
    return cities.map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      currencyCode: c.currencyCode,
      timeZoneCode: c.timeZoneCode,
      region: { code: c.region.code, name: c.region.name },
      country: { code: c.region.country.code, name: c.region.country.name },
    }));
  }, REFERENCE_TTL_MS);

  const cityDetailCache = createTtlCache(async (code: string) => {
    const city = await app.prisma.city.findFirst({
      where: { code, isActive: true },
      include: {
        region: { include: { country: true } },
        serviceAreas: { where: { isActive: true }, orderBy: { name: "asc" } },
        corridors: { where: { isActive: true }, orderBy: { name: "asc" } },
        distanceZones: { where: { isActive: true }, orderBy: { sortOrder: "asc" } },
        operatingHours: { orderBy: { dayOfWeek: "asc" } },
      },
    });
    if (!city) throw notFound(`City ${code} not found`);

    return {
      id: city.id,
      code: city.code,
      name: city.name,
      currencyCode: city.currencyCode,
      timeZoneCode: city.timeZoneCode,
      latitude: city.latitude?.toString() ?? null,
      longitude: city.longitude?.toString() ?? null,
      region: { code: city.region.code, name: city.region.name },
      country: { code: city.region.country.code, name: city.region.country.name },
      serviceAreas: city.serviceAreas.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        type: s.type,
        latitude: s.latitude?.toString() ?? null,
        longitude: s.longitude?.toString() ?? null,
      })),
      corridors: city.corridors.map((c) => ({ id: c.id, code: c.code, name: c.name, description: c.description })),
      distanceZones: city.distanceZones.map((z) => ({
        id: z.id,
        code: z.code,
        name: z.name,
        minKm: z.minKm?.toString() ?? null,
        maxKm: z.maxKm?.toString() ?? null,
      })),
      operatingHours: city.operatingHours.map((o) => ({
        dayOfWeek: o.dayOfWeek,
        openMinute: o.openMinute,
        closeMinute: o.closeMinute,
        isClosed: o.isClosed,
      })),
    };
  }, REFERENCE_TTL_MS);

  app.get("/v1/locations/cities", async (_request, reply) => {
    return reply.send({ items: await citiesCache.get("active") });
  });

  app.get<{ Params: { code: string } }>("/v1/locations/cities/:code", async (request, reply) => {
    return reply.send(await cityDetailCache.get(request.params.code));
  });

  app.get<{ Params: { code: string } }>(
    "/v1/locations/cities/:code/service-areas",
    async (request, reply) => {
      const city = await app.prisma.city.findFirst({
        where: { code: request.params.code },
        select: { id: true },
      });
      if (!city) throw notFound(`City ${request.params.code} not found`);
      const areas = await app.prisma.serviceArea.findMany({
        where: { cityId: city.id, isActive: true },
        orderBy: { name: "asc" },
      });
      return reply.send({
        items: areas.map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type })),
      });
    },
  );

  app.get<{ Params: { code: string } }>(
    "/v1/locations/cities/:code/corridors",
    async (request, reply) => {
      const city = await app.prisma.city.findFirst({
        where: { code: request.params.code },
        select: { id: true },
      });
      if (!city) throw notFound(`City ${request.params.code} not found`);
      const corridors = await app.prisma.corridor.findMany({
        where: { cityId: city.id, isActive: true },
        orderBy: { name: "asc" },
      });
      return reply.send({
        items: corridors.map((c) => ({ id: c.id, code: c.code, name: c.name, description: c.description })),
      });
    },
  );

  // --- Geospatial adapter (Workstream E) -----------------------------------

  /** Free-text address search over the gazetteer (offline, no provider needed). */
  app.get<{ Querystring: { q?: string; limit?: string } }>("/v1/locations/search", async (request, reply) => {
    const q = (request.query.q ?? "").trim();
    const limit = Math.min(Math.max(Number(request.query.limit ?? 5) || 5, 1), 20);
    if (q.length < 2) return reply.send({ items: [] });
    return reply.send({ items: await searchPlaces(app, q, limit) });
  });

  /** Resolve an address to coordinates + service-area membership. */
  app.post(
    "/v1/locations/geocode",
    { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const input = parseOrThrow(geocodeSchema, request.body);
      return reply.send(jsonSafe(await geocodeAddress(app, input.address, input.cityCode)));
    },
  );

  /** Distance + distance zone between two points, honouring a manual override. */
  app.post(
    "/v1/locations/distance",
    { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const input = parseOrThrow(distanceSchema, request.body);
      const cityId = await resolveCityId(app, input.cityCode);
      return reply.send(
        jsonSafe(await routeDistance(app, cityId, input.from, input.to, input.manualKm ?? null)),
      );
    },
  );

  /** Which service area a coordinate falls in. */
  app.get<{ Params: { code: string }; Querystring: { lat?: string; lng?: string } }>(
    "/v1/locations/cities/:code/nearest-service-area",
    async (request, reply) => {
      const lat = Number(request.query.lat);
      const lng = Number(request.query.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return reply.code(422).send({ error: { code: "VALIDATION_ERROR", message: "lat and lng query params are required" } });
      }
      const cityId = await resolveCityId(app, request.params.code);
      const membership = await resolveServiceAreaMembership(app, cityId, { latitude: lat, longitude: lng });
      return reply.send(jsonSafe({ membership }));
    },
  );

  // --- Site pinning (authenticated) ----------------------------------------

  /** Create (pin) a customer site, geocoding + assigning a service area. */
  app.post("/v1/sites", { preHandler: app.requirePermission("onboarding:self") }, async (request, reply) => {
    const auth: AuthContext = request.auth!;
    const input = parseOrThrow(createSiteSchema, request.body);
    const cityId = await resolveCityId(app, input.cityCode);

    let latitude = input.latitude ?? null;
    let longitude = input.longitude ?? null;
    let serviceAreaId = input.serviceAreaId ?? null;

    // No coordinates supplied — geocode the address and derive membership.
    if (latitude === null || longitude === null) {
      const geocoded = await geocodeAddress(app, input.addressLine, input.cityCode);
      if (geocoded.match) {
        latitude = geocoded.match.latitude;
        longitude = geocoded.match.longitude;
        serviceAreaId = serviceAreaId ?? geocoded.serviceArea?.area.id ?? null;
      }
    } else if (!serviceAreaId) {
      const membership = await resolveServiceAreaMembership(app, cityId, { latitude, longitude });
      serviceAreaId = membership?.area.id ?? null;
    }

    const site = await app.prisma.siteLocation.create({
      data: {
        organisationId: auth.organisationIds[0] ?? null,
        createdById: auth.userId,
        label: input.label,
        addressLine: input.addressLine,
        cityId,
        serviceAreaId,
        latitude,
        longitude,
        accessNotes: input.accessNotes ?? null,
      },
    });

    await app.audit.record({
      actorUserId: auth.userId,
      organisationId: site.organisationId,
      action: "site.created",
      entityType: "SiteLocation",
      entityId: site.id,
      after: { label: site.label, cityId, serviceAreaId, latitude, longitude },
    });

    return reply.code(201).send(jsonSafe(site));
  });

  /** The caller's pinned sites. */
  app.get("/v1/sites", { preHandler: app.requirePermission("location:read") }, async (request, reply) => {
    const auth: AuthContext = request.auth!;
    const query = parseOrThrow(cursorPaginationSchema, request.query);
    const where = auth.isPlatformStaff
      ? {}
      : { OR: [{ createdById: auth.userId }, ...(auth.organisationIds.length ? [{ organisationId: { in: auth.organisationIds } }] : [])] };
    const rows = await app.prisma.siteLocation.findMany({
      where: { isActive: true, ...where },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...cursorArgs(query),
    });
    const { items, nextCursor } = toCursorPage(rows, query.limit);
    return reply.send(jsonSafe({ items, nextCursor }));
  });
}
