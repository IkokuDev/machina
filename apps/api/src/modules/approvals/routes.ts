import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { APPROVAL_STATUSES } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { toCursorPage } from "../../lib/pagination.js";
import {
  cancelApproval,
  decideApproval,
  expireStaleApprovals,
  getApproval,
  initiateApproval,
  listApprovals,
  maskApprovalSnapshot,
} from "./service.js";

const listQuerySchema = z.object({
  status: z.enum(APPROVAL_STATUSES).optional(),
  actionType: z.string().min(1).optional(),
  resourceType: z.string().min(1).optional(),
  requestedById: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().min(1).optional(),
});

const initiateSchema = z.object({
  actionType: z.string().min(1),
  resourceType: z.string().min(1),
  resourceId: z.string().min(1),
  reason: z.string().max(500).optional(),
  requestSnapshot: z.unknown().optional(),
  beforeSnapshot: z.unknown().optional(),
  afterSnapshot: z.unknown().optional(),
  providerReference: z.string().max(200).nullable().optional(),
  idempotencyKey: z.string().min(1).max(200).nullable().optional(),
  correlationId: z.string().min(1).max(200).nullable().optional(),
});

const decisionSchema = z.object({ reason: z.string().min(3).max(500).optional() });
const rejectSchema = z.object({ reason: z.string().min(3).max(500) });
const cancelSchema = z.object({ reason: z.string().min(3).max(500) });

/**
 * Admin approval queue (maker-checker). Every route is permission-gated on the
 * server; the initiator cannot decide their own request (enforced in the
 * service). Snapshots are masked by default and only revealed to a caller who
 * holds `pii:reveal`.
 */
export async function approvalRoutes(app: FastifyInstance) {
  app.post("/v1/admin/approvals", { preHandler: app.requirePermission("approval:initiate") }, async (request, reply) => {
    const input = parseOrThrow(initiateSchema, request.body ?? {});
    const approval = await initiateApproval(app, request.auth!, input);
    return reply.code(201).send(jsonSafe(approval));
  });

  app.get("/v1/admin/approvals", { preHandler: app.requirePermission("approval:read") }, async (request, reply) => {
    const query = parseOrThrow(listQuerySchema, request.query ?? {});
    const rows = await listApprovals(app, query);
    const page = toCursorPage(rows, query.limit);
    return reply.send(
      jsonSafe({
        items: page.items.map((a) => ({
          id: a.id,
          actionType: a.actionType,
          resourceType: a.resourceType,
          resourceId: a.resourceId,
          status: a.status,
          risk: a.risk,
          requestedById: a.requestedById,
          reason: a.reason,
          providerReference: a.providerReference,
          requestedAt: a.requestedAt,
          expiresAt: a.expiresAt,
          decidedAt: a.decidedAt,
        })),
        nextCursor: page.nextCursor,
      }),
    );
  });

  app.get("/v1/admin/approvals/:id", { preHandler: app.requirePermission("approval:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const approval = await getApproval(app, id);
    const reveal = request.auth!.permissions.has("pii:reveal");
    return reply.send(
      jsonSafe({
        ...approval,
        requestSnapshotJson: maskApprovalSnapshot(approval.requestSnapshotJson, reveal),
        beforeSnapshotJson: maskApprovalSnapshot(approval.beforeSnapshotJson, reveal),
        afterSnapshotJson: maskApprovalSnapshot(approval.afterSnapshotJson, reveal),
      }),
    );
  });

  app.post("/v1/admin/approvals/:id/approve", { preHandler: app.requirePermission("approval:approve") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(decisionSchema, request.body ?? {});
    const approval = await decideApproval(app, request.auth!, id, "APPROVE", input.reason);
    return reply.send(jsonSafe(approval));
  });

  app.post("/v1/admin/approvals/:id/reject", { preHandler: app.requirePermission("approval:reject") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(rejectSchema, request.body ?? {});
    const approval = await decideApproval(app, request.auth!, id, "REJECT", input.reason);
    return reply.send(jsonSafe(approval));
  });

  app.post("/v1/admin/approvals/:id/cancel", { preHandler: app.requirePermission("approval:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(cancelSchema, request.body ?? {});
    const approval = await cancelApproval(app, request.auth!, id, input.reason);
    return reply.send(jsonSafe(approval));
  });

  /** Sweep expired requests on demand (also callable from a scheduled job). */
  app.post("/v1/admin/approvals/expire-stale", { preHandler: app.requirePermission("approval:approve") }, async (_request, reply) => {
    const expired = await expireStaleApprovals(app);
    return reply.send({ expired });
  });
}
