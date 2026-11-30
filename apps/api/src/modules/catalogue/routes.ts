import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseOrThrow } from "../../lib/http.js";

/**
 * Data-driven catalogue (brief §10.5). Adding a machine category, attachment or
 * document requirement is a data operation — no code changes required.
 */
export async function catalogueRoutes(app: FastifyInstance) {
  app.get("/v1/catalogue/categories", async (_request, reply) => {
    const categories = await app.prisma.machineCategory.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
      include: {
        classes: { where: { isActive: true }, orderBy: { sortOrder: "asc" } },
        specDefinitions: { orderBy: { sortOrder: "asc" } },
      },
    });

    return reply.send({
      items: categories.map((c) => ({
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
      })),
    });
  });

  app.get("/v1/catalogue/attachments", async (_request, reply) => {
    const attachments = await app.prisma.attachmentType.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    });
    return reply.send({
      items: attachments.map((a) => ({
        id: a.id,
        code: a.code,
        name: a.name,
        description: a.description,
      })),
    });
  });

  app.get("/v1/catalogue/document-requirements", async (request, reply) => {
    const query = parseOrThrow(
      z.object({
        scope: z.enum(["SUPPLIER", "MACHINE", "OPERATOR", "LOWBED", "TECHNICIAN"]).optional(),
      }),
      request.query,
    );

    const requirements = await app.prisma.documentRequirement.findMany({
      where: query.scope ? { scope: query.scope } : undefined,
      orderBy: [{ scope: "asc" }, { sortOrder: "asc" }],
    });
    return reply.send({
      items: requirements.map((d) => ({
        id: d.id,
        scope: d.scope,
        code: d.code,
        name: d.name,
        isRequired: d.isRequired,
      })),
    });
  });
}
