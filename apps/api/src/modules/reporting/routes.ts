import type { FastifyInstance, FastifyRequest } from "fastify";
import { forbidden } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import {
  bookingUnitEconomics,
  financeDashboard,
  fulfilmentDashboard,
  operationsDashboard,
  reconciliationReport,
  supplierScorecards,
  toCsv,
  type ReportRange,
  type UnitEconomicsFilters,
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

/** Parse the optional filters for the booking-level unit-economics report (§5). */
function parseUnitEconomicsFilters(query: unknown): UnitEconomicsFilters {
  const q = (query ?? {}) as {
    from?: string;
    to?: string;
    status?: string;
    cityId?: string;
    supplierProfileId?: string;
    fixedOverheadMinor?: string;
    limit?: string;
  };
  const filters: UnitEconomicsFilters = {};
  if (q.from) filters.from = new Date(q.from);
  if (q.to) filters.to = new Date(q.to);
  if (q.status) filters.status = q.status;
  if (q.cityId) filters.cityId = q.cityId;
  if (q.supplierProfileId) filters.supplierProfileId = q.supplierProfileId;
  if (q.fixedOverheadMinor && /^\d+$/.test(q.fixedOverheadMinor)) filters.fixedOverheadMinor = BigInt(q.fixedOverheadMinor);
  if (q.limit && /^\d+$/.test(q.limit)) filters.limit = Number(q.limit);
  return filters;
}

/** Unit economics exposes platform margins, so it is staff-only (not tenant admins). */
async function platformStaffOnly(request: FastifyRequest) {
  if (!request.auth?.isPlatformStaff) throw forbidden("Platform staff only");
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

  app.get(
    "/v1/reports/unit-economics",
    { preHandler: [app.requirePermission("report:read"), platformStaffOnly] },
    async (request, reply) => {
      const report = await bookingUnitEconomics(app, parseUnitEconomicsFilters(request.query));
      if (wantsCsv(request.query)) {
        return reply.type("text/csv").send(
          toCsv(
            report.items.map((r) => ({
              bookingId: r.bookingId,
              reference: r.reference,
              status: r.status,
              cityId: r.cityId,
              supplierProfileId: r.supplierProfileId,
              currencyCode: r.currencyCode,
              completedAt: r.completedAt ? r.completedAt.toISOString() : "",
              gmvMinor: r.gmvMinor.toString(),
              platformRevenueMinor: r.platformRevenueMinor.toString(),
              variableFulfilmentCostMinor: r.variableFulfilmentCostMinor.toString(),
              variableOperatingCostMinor: r.variableOperatingCostMinor.toString(),
              contributionProfitMinor: r.contributionProfitMinor.toString(),
              fixedOverheadMinor: r.fixedOverheadMinor.toString(),
              netOperatingPnlMinor: r.netOperatingPnlMinor.toString(),
              takeRatePct: r.takeRatePct,
              contributionMarginPct: r.contributionMarginPct,
              supplierPayoutMinor: r.supplierPayoutMinor.toString(),
              operatorPayoutMinor: r.operatorPayoutMinor.toString(),
              lowbedPayoutMinor: r.lowbedPayoutMinor.toString(),
              pdiPayoutMinor: r.pdiPayoutMinor.toString(),
              refundMinor: r.refundMinor.toString(),
            })),
          ),
        );
      }
      return reply.send(jsonSafe(report));
    },
  );
}
