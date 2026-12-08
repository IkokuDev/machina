import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { RECONCILIATION_SOURCE_TYPES, RECONCILIATION_STATUSES } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { toCursorPage } from "../../lib/pagination.js";
import {
  addNote,
  assignItem,
  getReconciliationItem,
  importReconciliationItems,
  listReconciliationItems,
  reconciliationDashboard,
  resolveItem,
  syntheticReconciliationFixtures,
  waiveItem,
} from "./service.js";

const recordSchema = z.object({
  externalReference: z.string().max(200).nullable().optional(),
  internalReference: z.string().max(200).nullable().optional(),
  bookingId: z.string().nullable().optional(),
  paymentId: z.string().nullable().optional(),
  payoutId: z.string().nullable().optional(),
  refundId: z.string().nullable().optional(),
  amountMinor: z
    .union([z.string().regex(/^\d+$/), z.number().int().nonnegative()])
    .transform((v) => String(v))
    .nullable()
    .optional(),
  currency: z.string().max(8).nullable().optional(),
  transactionDate: z.string().nullable().optional(),
});

const importSchema = z.object({
  sourceType: z.enum(RECONCILIATION_SOURCE_TYPES),
  batchLabel: z.string().max(100).optional(),
  dateWindowDays: z.coerce.number().int().min(0).max(30).optional(),
  mode: z.enum(["records", "synthetic"]).default("records"),
  records: z.array(recordSchema).max(1000).optional(),
  bookingReference: z.string().max(100).optional(),
});

const listQuerySchema = z.object({
  status: z.enum(RECONCILIATION_STATUSES).optional(),
  sourceType: z.enum(RECONCILIATION_SOURCE_TYPES).optional(),
  assignedToUserId: z.string().min(1).optional(),
  bookingId: z.string().min(1).optional(),
  minAmountMinor: z
    .union([z.string().regex(/^\d+$/), z.number().int().nonnegative()])
    .transform((v) => BigInt(v))
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).optional(),
});

const assignSchema = z.object({ assignedToUserId: z.string().min(1).nullable() });
const noteSchema = z.object({ note: z.string().min(2).max(1000) });
const resolveSchema = z.object({ reason: z.string().min(3).max(500), ledgerTransactionId: z.string().nullable().optional() });
const waiveSchema = z.object({ reason: z.string().min(3).max(500) });

/**
 * Reconciliation console. `view` for reading/importing/assigning; `resolve` for
 * resolving, and an elevated check for waiving. The dashboard is bounded and
 * paginated so no single query scans the whole table.
 */
export async function reconciliationRoutes(app: FastifyInstance) {
  app.get("/v1/admin/reconciliation", { preHandler: app.requirePermission("reconciliation:view") }, async (request, reply) => {
    return reply.send(jsonSafe(await reconciliationDashboard(app, request.auth!)));
  });

  app.get("/v1/admin/reconciliation/items", { preHandler: app.requirePermission("reconciliation:view") }, async (request, reply) => {
    const query = parseOrThrow(listQuerySchema, request.query ?? {});
    const rows = await listReconciliationItems(app, query);
    const page = toCursorPage(rows, query.limit);
    return reply.send(jsonSafe({ items: page.items, nextCursor: page.nextCursor }));
  });

  app.get("/v1/admin/reconciliation/items/:id", { preHandler: app.requirePermission("reconciliation:view") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.send(jsonSafe(await getReconciliationItem(app, id)));
  });

  app.post("/v1/admin/reconciliation/import", { preHandler: app.requirePermission("reconciliation:view") }, async (request, reply) => {
    const input = parseOrThrow(importSchema, request.body ?? {});
    const records =
      input.mode === "synthetic"
        ? syntheticReconciliationFixtures(input.bookingReference)
        : (input.records ?? []);
    const result = await importReconciliationItems(app, request.auth!, {
      sourceType: input.sourceType,
      batchLabel: input.batchLabel,
      dateWindowDays: input.dateWindowDays,
      records,
    });
    return reply.code(201).send(jsonSafe(result));
  });

  app.post("/v1/admin/reconciliation/items/:id/assign", { preHandler: app.requirePermission("reconciliation:view") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(assignSchema, request.body ?? {});
    return reply.send(jsonSafe(await assignItem(app, request.auth!, id, input.assignedToUserId)));
  });

  app.post("/v1/admin/reconciliation/items/:id/note", { preHandler: app.requirePermission("reconciliation:view") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(noteSchema, request.body ?? {});
    return reply.send(jsonSafe(await addNote(app, request.auth!, id, input.note)));
  });

  app.post("/v1/admin/reconciliation/items/:id/resolve", { preHandler: app.requirePermission("reconciliation:resolve") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(resolveSchema, request.body ?? {});
    return reply.send(jsonSafe(await resolveItem(app, request.auth!, id, input.reason, input.ledgerTransactionId ?? null)));
  });

  /**
   * Waiving is an elevated action: it needs `reconciliation:resolve` *and* an
   * explicit reason, and it is recorded in the audit trail. A waived item keeps
   * its full history (it is never deleted).
   */
  app.post("/v1/admin/reconciliation/items/:id/waive", { preHandler: app.requirePermission("reconciliation:resolve") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(waiveSchema, request.body ?? {});
    return reply.send(jsonSafe(await waiveItem(app, request.auth!, id, input.reason)));
  });
}
