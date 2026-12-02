import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { cursorArgs, cursorPaginationSchema, toCursorPage } from "../../lib/pagination.js";

/**
 * Public supply directory (brief §3). The customer configurator picks the
 * "ingredients" of an order from here — a verified machine, operator and
 * flatbed — so the app behaves like a build-your-own flow rather than a fixed
 * bundle. Only verified supply is ever exposed.
 */

const operatorQuery = cursorPaginationSchema.extend({
  cityCode: z.string().optional(),
  categoryCode: z.string().optional(),
  classCode: z.string().optional(),
});

const lowbedQuery = cursorPaginationSchema.extend({
  cityCode: z.string().optional(),
  minPayloadTons: z.coerce.number().positive().optional(),
});

export async function directoryRoutes(app: FastifyInstance) {
  app.get("/v1/directory/operators", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (request, reply) => {
    const query = parseOrThrow(operatorQuery, request.query);

    let cityId: string | undefined;
    if (query.cityCode) {
      const city = await app.prisma.city.findFirst({ where: { code: query.cityCode }, select: { id: true } });
      if (!city) return reply.send({ items: [], nextCursor: null });
      cityId = city.id;
    }

    const operators = await app.prisma.operatorProfile.findMany({
      where: {
        status: "VERIFIED",
        OR: [{ supplierProfileId: null }, { supplierProfile: { status: "VERIFIED" } }],
        ...(cityId ? { primaryCityId: cityId } : {}),
        ...(query.classCode ? { competencies: { some: { class: { code: query.classCode } } } } : {}),
        ...(query.categoryCode
          ? { competencies: { some: { class: { category: { code: query.categoryCode } } } } }
          : {}),
      },
      include: {
        rates: { where: { effectiveTo: null }, orderBy: { effectiveFrom: "desc" }, take: 1 },
        competencies: { include: { class: { select: { code: true, name: true } } } },
        serviceAreas: { include: { serviceArea: { select: { code: true, name: true } } } },
        supplierProfile: { select: { displayName: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...cursorArgs(query),
    });
    const page = toCursorPage(operators, query.limit);

    return reply.send(
      jsonSafe({
        items: page.items.map((o) => ({
          id: o.id,
          fullName: o.fullName,
          status: o.status,
          supplier: o.supplierProfile?.displayName ?? null,
          dailyRateMinor: o.rates[0]?.dailyRateMinor ?? null,
          currencyCode: o.rates[0]?.currencyCode ?? "NGN",
          competencies: o.competencies.map((c) => ({ code: c.class.code, name: c.class.name })),
          serviceAreas: o.serviceAreas.map((s) => ({ code: s.serviceArea.code, name: s.serviceArea.name })),
        })),
        nextCursor: page.nextCursor,
      }),
    );
  });

  app.get("/v1/directory/lowbeds", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (request, reply) => {
    const query = parseOrThrow(lowbedQuery, request.query);

    let cityId: string | undefined;
    if (query.cityCode) {
      const city = await app.prisma.city.findFirst({ where: { code: query.cityCode }, select: { id: true } });
      if (!city) return reply.send({ items: [], nextCursor: null });
      cityId = city.id;
    }

    const lowbeds = await app.prisma.lowbedVehicle.findMany({
      where: {
        status: "VERIFIED",
        supplierProfile: { status: "VERIFIED" },
        ...(cityId ? { primaryCityId: cityId } : {}),
        ...(query.minPayloadTons ? { payloadTons: { gte: query.minPayloadTons } } : {}),
      },
      include: {
        supplierProfile: { select: { displayName: true } },
        rates: { where: { effectiveTo: null }, orderBy: { effectiveFrom: "desc" }, take: 1 },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...cursorArgs(query),
    });
    const page = toCursorPage(lowbeds, query.limit);

    // Fall back to the city-wide card (lowbedVehicleId = null) for trucks that
    // quote by corridor rather than per vehicle, so a rate is still shown.
    const missingCityIds = [...new Set(page.items.filter((l) => l.rates.length === 0 && l.primaryCityId).map((l) => l.primaryCityId!))];
    const cityCards = missingCityIds.length
      ? await app.prisma.lowbedRateCard.findMany({
          where: { lowbedVehicleId: null, effectiveTo: null, cityId: { in: missingCityIds } },
          orderBy: { effectiveFrom: "desc" },
        })
      : [];
    const cityCardByCity = new Map<string, (typeof cityCards)[number]>();
    for (const card of cityCards) if (!cityCardByCity.has(card.cityId)) cityCardByCity.set(card.cityId, card);

    return reply.send(
      jsonSafe({
        items: page.items.map((l) => {
          const rate = l.rates[0] ?? (l.primaryCityId ? cityCardByCity.get(l.primaryCityId) : undefined) ?? null;
          return {
            id: l.id,
            plateNumber: l.plateNumber,
            payloadTons: l.payloadTons,
            supplier: l.supplierProfile.displayName,
            baseMinor: rate?.baseMinor ?? null,
            perTonMinor: rate?.perTonMinor ?? null,
            currencyCode: rate?.currencyCode ?? "NGN",
          };
        }),
        nextCursor: page.nextCursor,
      }),
    );
  });
}
