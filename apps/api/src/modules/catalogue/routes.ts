import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseOrThrow } from "../../lib/http.js";
import { createTtlCache } from "../../lib/cache.js";

/**
 * Data-driven catalogue (brief §10.5). Adding a machine category, attachment or
 * document requirement is a data operation — no code changes required.
 *
 * All three reads are low-churn, seed-owned reference data, so they are served
 * through a short-lived in-process cache (Workstream L) instead of hitting the
 * database on every configurator render. 60s staleness is acceptable because an
 * admin catalogue change is not money- or safety-critical within that window.
 */
const CATALOGUE_TTL_MS = 60_000;

const scopeEnum = z.enum(["SUPPLIER", "MACHINE", "OPERATOR", "LOWBED", "TECHNICIAN"]);
type CatalogueScope = z.infer<typeof scopeEnum>;

const ALL_SCOPES_KEY = "ALL";

export async function catalogueRoutes(app: FastifyInstance) {
  const categoriesCache = createTtlCache(async () => {
    const categories = await app.prisma.machineCategory.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
      include: {
        classes: { where: { isActive: true }, orderBy: { sortOrder: "asc" } },
        specDefinitions: { orderBy: { sortOrder: "asc" } },
      },
    });

    return categories.map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      description: c.description,
      classes: c.classes.map((k) => ({
        id: k.id,
        code: k.code,
        name: k.name,
        tonnageMin: k.tonnageMin?.toString() ?? null,
        tonnageMax: k.tonnageMax?.toString() ?? null,
      })),
      specDefinitions: c.specDefinitions.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        unit: s.unit,
        dataType: s.dataType,
        isRequired: s.isRequired,
      })),
    }));
  }, CATALOGUE_TTL_MS);

  const attachmentsCache = createTtlCache(async () => {
    const attachments = await app.prisma.attachmentType.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    });
    return attachments.map((a) => ({
      id: a.id,
      code: a.code,
      name: a.name,
      description: a.description,
    }));
  }, CATALOGUE_TTL_MS);

  const documentRequirementsCache = createTtlCache(async (key: string) => {
    const scope = key === ALL_SCOPES_KEY ? undefined : (key as CatalogueScope);
    const requirements = await app.prisma.documentRequirement.findMany({
      where: scope ? { scope } : undefined,
      orderBy: [{ scope: "asc" }, { sortOrder: "asc" }],
    });
    return requirements.map((d) => ({
      id: d.id,
      scope: d.scope,
      code: d.code,
      name: d.name,
      isRequired: d.isRequired,
    }));
  }, CATALOGUE_TTL_MS);

  app.get("/v1/catalogue/categories", async (_request, reply) => {
    return reply.send({ items: await categoriesCache.get("active") });
  });

  app.get("/v1/catalogue/attachments", async (_request, reply) => {
    return reply.send({ items: await attachmentsCache.get("active") });
  });

  app.get("/v1/catalogue/document-requirements", async (request, reply) => {
    const query = parseOrThrow(z.object({ scope: scopeEnum.optional() }), request.query);
    return reply.send({ items: await documentRequirementsCache.get(query.scope ?? ALL_SCOPES_KEY) });
  });
}
