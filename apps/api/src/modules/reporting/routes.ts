import type { FastifyInstance } from "fastify";
import { jsonSafe } from "../../lib/json.js";
import {
  financeDashboard,
  fulfilmentDashboard,
  operationsDashboard,
  reconciliationReport,
  supplierScorecards,
  toCsv,
  type ReportRange,
} from "./service.js";

/** Parse optional ISO `from`/`to` query bounds into a report range. */
function parseRange(query: unknown): ReportRange {
  const q = (query ?? {}) as { from?: string; to?: string };
  const range: ReportRange = {};
  if (q.from) range.from = new Date(q.from);
  if (q.to) range.to = new Date(q.to);
  return range;
}

function wantsCsv(query: unknown): boolean {
  return ((query ?? {}) as { format?: string }).format === "csv";
}

/**
 * Reporting surface (Phase 7). Read-only, permission-gated, and every figure
 * traces back to a booking or ledger row.
 */
export async function reportingRoutes(app: FastifyInstance) {
  app.get("/v1/admin/dashboard", { preHandler: app.requirePermission("report:read") }, async (request, reply) => {
    const range = parseRange(request.query);
    const [fulfilment, finance, operations] = await Promise.all([
      fulfilmentDashboard(app, range),
      financeDashboard(app, range),
      operationsDashboard(app, range),
    ]);
    return reply.send(jsonSafe({ range, fulfilment, finance, operations }));
  });

  app.get("/v1/reports/fulfilment", { preHandler: app.requirePermission("report:read") }, async (request, reply) => {
    return reply.send(jsonSafe(await fulfilmentDashboard(app, parseRange(request.query))));
  });

  app.get("/v1/reports/finance", { preHandler: app.requirePermission("report:read") }, async (request, reply) => {
    return reply.send(jsonSafe(await financeDashboard(app, parseRange(request.query))));
  });

  app.get("/v1/reports/operations", { preHandler: app.requirePermission("report:read") }, async (request, reply) => {
    return reply.send(jsonSafe(await operationsDashboard(app, parseRange(request.query))));
  });

  app.get("/v1/reports/suppliers", { preHandler: app.requirePermission("report:read") }, async (request, reply) => {
    const cards = await supplierScorecards(app, parseRange(request.query));
    if (wantsCsv(request.query)) {
      const csv = toCsv(
        cards.map((c) => ({
          supplierProfileId: c.supplierProfileId,
          displayName: c.displayName,
          type: c.type ?? "",
          verificationStatus: c.verificationStatus ?? "",
          bookings: c.bookings,
          completed: c.completed,
          cancelled: c.cancelled,
          completionRatePct: c.completionRatePct,
          cancellationRatePct: c.cancellationRatePct,
          gmvMinor: c.gmvMinor.toString(),
          disputes: c.disputes,
          incidents: c.incidents,
        })),
      );
      return reply.type("text/csv").send(csv);
    }
    return reply.send(jsonSafe({ items: cards }));
  });

  app.get("/v1/reports/reconciliation", { preHandler: app.requirePermission("report:read") }, async (request, reply) => {
    const report = await reconciliationReport(app, parseRange(request.query));
    if (wantsCsv(request.query)) {
      const csv = toCsv(
        report.bookings.map((b) => ({
          bookingId: b.bookingId,
          reference: b.reference ?? "",
          status: b.status ?? "",
          currencyCode: b.currencyCode,
          chargedMinor: b.chargedMinor.toString(),
          releasedMinor: b.releasedMinor.toString(),
          escrowBalanceMinor: b.escrowBalanceMinor.toString(),
          discrepancy: b.discrepancy,
        })),
      );
      return reply.type("text/csv").send(csv);
    }
    return reply.send(jsonSafe(report));
  });
}
