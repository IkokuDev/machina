import type { FastifyInstance } from "fastify";
import { notFound } from "@abuja/shared";

/**
 * Reference data for locations. Public (unauthenticated) so the configurator
 * and marketing pages can render territories before a user signs in.
 */
export async function locationRoutes(app: FastifyInstance) {
  app.get("/v1/locations/cities", async (_request, reply) => {
    const cities = await app.prisma.city.findMany({
      where: { isActive: true },
      include: { region: { include: { country: true } } },
      orderBy: { name: "asc" },
    });
    return reply.send({
      items: cities.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        currencyCode: c.currencyCode,
        timeZoneCode: c.timeZoneCode,
        region: { code: c.region.code, name: c.region.name },
        country: { code: c.region.country.code, name: c.region.country.name },
      })),
    });
  });

  app.get<{ Params: { code: string } }>("/v1/locations/cities/:code", async (request, reply) => {
    const city = await app.prisma.city.findFirst({
      where: { code: request.params.code, isActive: true },
      include: {
        region: { include: { country: true } },
        serviceAreas: { where: { isActive: true }, orderBy: { name: "asc" } },
        corridors: { where: { isActive: true }, orderBy: { name: "asc" } },
        distanceZones: { where: { isActive: true }, orderBy: { sortOrder: "asc" } },
        operatingHours: { orderBy: { dayOfWeek: "asc" } },
      },
    });
    if (!city) throw notFound(`City ${request.params.code} not found`);

    return reply.send({
      id: city.id,
      code: city.code,
      name: city.name,
      currencyCode: city.currencyCode,
      timeZoneCode: city.timeZoneCode,
      region: { code: city.region.code, name: city.region.name },
      country: { code: city.region.country.code, name: city.region.country.name },
      serviceAreas: city.serviceAreas.map((s) => ({ id: s.id, code: s.code, name: s.name, type: s.type })),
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
    });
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
}
