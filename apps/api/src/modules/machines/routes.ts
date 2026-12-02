import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { notFound } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";

const searchSchema = z.object({
  cityCode: z.string().optional(),
  categoryCode: z.string().optional(),
  classCode: z.string().optional(),
  serviceAreaCode: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().optional(),
});

/**
 * Public equipment search over verified, published supply. Returns only what a
 * customer may legitimately see — supplier identity is limited to display name.
 */
export async function machineRoutes(app: FastifyInstance) {
  app.get("/v1/machines", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (request, reply) => {
    const query = parseOrThrow(searchSchema, request.query);

    let cityId: string | undefined;
    let serviceAreaId: string | undefined;
    if (query.cityCode) {
      const city = await app.prisma.city.findFirst({
        where: { code: query.cityCode },
        select: { id: true },
      });
      if (!city) return reply.send({ items: [], nextCursor: null });
      cityId = city.id;
    }
    if (query.serviceAreaCode && cityId) {
      const area = await app.prisma.serviceArea.findFirst({
        where: { cityId, code: query.serviceAreaCode },
        select: { id: true },
      });
      serviceAreaId = area?.id;
    }

    const machines = await app.prisma.machine.findMany({
      where: {
        status: "PUBLISHED",
        supplierProfile: { status: "VERIFIED" },
        ...(cityId ? { primaryCityId: cityId } : {}),
        ...(serviceAreaId ? { currentServiceAreaId: serviceAreaId } : {}),
        ...(query.categoryCode ? { category: { code: query.categoryCode } } : {}),
        ...(query.classCode ? { class: { code: query.classCode } } : {}),
      },
      include: {
        category: { select: { code: true, name: true } },
        class: { select: { code: true, name: true, tonnageMin: true, tonnageMax: true } },
        supplierProfile: {
          select: {
            displayName: true,
            type: true,
            operatorProfiles: {
              where: { status: "VERIFIED" },
              take: 1,
              orderBy: { createdAt: "asc" },
              select: { id: true, fullName: true },
            },
          },
        },
        attachments: { include: { attachmentType: { select: { code: true, name: true } } } },
        photos: { orderBy: { sortOrder: "asc" }, take: 1, include: { asset: { select: { storageKey: true } } } },
        rateCards: { orderBy: { effectiveFrom: "desc" }, take: 1 },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = machines.length > query.limit;
    const page = hasMore ? machines.slice(0, query.limit) : machines;

    return reply.send(
      jsonSafe({
        items: page.map((m) => {
          const currentRate = m.rateCards[0];
          return {
            id: m.id,
            title: m.title,
            description: m.description,
            year: m.year,
            status: m.status,
            operatorLockRule: m.operatorLockRule,
            minRentalDays: m.minRentalDays,
            category: m.category,
            class: m.class,
            supplier: {
              displayName: m.supplierProfile.displayName,
              type: m.supplierProfile.type,
            },
            ownerOperator: m.supplierProfile.operatorProfiles[0]
              ? { id: m.supplierProfile.operatorProfiles[0].id, fullName: m.supplierProfile.operatorProfiles[0].fullName }
              : null,
            attachments: m.attachments.map((a) => ({
              code: a.attachmentType.code,
              name: a.attachmentType.name,
              isIncluded: a.isIncluded,
              surchargePerDayMinor: a.surchargePerDayMinor,
            })),
            photoKey: m.photos[0]?.asset.storageKey ?? null,
            rate: currentRate
              ? {
                  currencyCode: currentRate.currencyCode,
                  dailyRateMinor: currentRate.dailyRateMinor,
                  weeklyRateMinor: currentRate.weeklyRateMinor,
                  monthlyRateMinor: currentRate.monthlyRateMinor,
                  minRentalDays: currentRate.minRentalDays,
                  effectiveFrom: currentRate.effectiveFrom,
                }
              : null,
          };
        }),
        nextCursor: hasMore ? page[page.length - 1]?.id ?? null : null,
      }),
    );
  });

  app.get<{ Params: { id: string } }>("/v1/machines/:id", async (request, reply) => {
    const machine = await app.prisma.machine.findFirst({
      where: { id: request.params.id, status: "PUBLISHED" },
      include: {
        category: true,
        class: true,
        supplierProfile: { select: { displayName: true, type: true, status: true } },
        attachments: { include: { attachmentType: true } },
        specValues: { include: { specDefinition: true } },
        photos: { orderBy: { sortOrder: "asc" } },
        rateCards: { orderBy: { effectiveFrom: "desc" } },
      },
    });
    if (!machine) throw notFound("Machine not found");

    return reply.send(
      jsonSafe({
        id: machine.id,
        title: machine.title,
        description: machine.description,
        year: machine.year,
        operatorLockRule: machine.operatorLockRule,
        minRentalDays: machine.minRentalDays,
        category: { code: machine.category.code, name: machine.category.name },
        class: { code: machine.class.code, name: machine.class.name },
        supplier: machine.supplierProfile,
        attachments: machine.attachments.map((a) => ({
          code: a.attachmentType.code,
          name: a.attachmentType.name,
          isIncluded: a.isIncluded,
          surchargePerDayMinor: a.surchargePerDayMinor,
        })),
        specs: machine.specValues.map((s) => ({
          code: s.specDefinition.code,
          name: s.specDefinition.name,
          unit: s.specDefinition.unit,
          value: s.valueText ?? s.valueNumber?.toString() ?? (s.valueBool === null ? null : String(s.valueBool)),
        })),
        rateCards: machine.rateCards.map((r) => ({
          currencyCode: r.currencyCode,
          dailyRateMinor: r.dailyRateMinor,
          weeklyRateMinor: r.weeklyRateMinor,
          monthlyRateMinor: r.monthlyRateMinor,
          minRentalDays: r.minRentalDays,
          effectiveFrom: r.effectiveFrom,
          effectiveTo: r.effectiveTo,
        })),
      }),
    );
  });
}
