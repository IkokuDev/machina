import type { FastifyInstance } from "fastify";
import { notFound } from "@abuja/shared";
import {
  DEFAULT_ALERT_THRESHOLDS,
  evaluateAlerts,
  type AlertEventInput,
  type AlertFinding,
  type AlertThresholds,
} from "@abuja/shared";
import type { Prisma } from "@abuja/db";
import type { AuthContext } from "../../plugins/auth.js";

/** Mirrors the Prisma `AuditOutcome` enum without importing the runtime enum. */
export type AuditOutcome = "SUCCESS" | "FAILURE" | "DENIED" | "PENDING";

/**
 * Audit-console read layer + deterministic suspicious-action alerting.
 *
 * The audit trail is append-only: this module only ever *reads* `AuditEvent`,
 * never updates or deletes it. Search is cursor-paginated and every filter maps
 * to an existing index so the console cannot be asked to table-scan.
 */

function roleLabel(auth: AuthContext): string {
  return auth.roles[0] ?? "UNKNOWN";
}

/** A single export may not pull the entire table; this is a hard ceiling. */
export const AUDIT_EXPORT_MAX = 2000;

export interface AuditSearchQuery {
  actorUserId?: string;
  action?: string;
  resourceType?: string;
  resourceId?: string;
  entityType?: string;
  entityId?: string;
  outcome?: AuditOutcome;
  source?: string;
  providerReference?: string;
  correlationId?: string;
  /** Convenience aliases: the audit row stores the target id as resourceId. */
  bookingId?: string;
  paymentId?: string;
  payoutId?: string;
  refundId?: string;
  from?: Date;
  to?: Date;
  limit: number;
  cursor?: string;
}

/** Translate the console's filters into an indexed Prisma where-clause. */
function buildAuditWhere(query: AuditSearchQuery): Prisma.AuditEventWhereInput {
  const resourceId = query.resourceId ?? query.bookingId ?? query.paymentId ?? query.payoutId ?? query.refundId;
  return {
    ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
    ...(query.action ? { action: query.action } : {}),
    ...(query.resourceType ? { resourceType: query.resourceType } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(query.entityType ? { entityType: query.entityType } : {}),
    ...(query.entityId ? { entityId: query.entityId } : {}),
    ...(query.outcome ? { outcome: query.outcome } : {}),
    ...(query.source ? { source: query.source as Prisma.AuditEventWhereInput["source"] } : {}),
    ...(query.providerReference ? { providerReference: query.providerReference } : {}),
    ...(query.correlationId ? { correlationId: query.correlationId } : {}),
    ...(query.from || query.to
      ? { createdAt: { ...(query.from ? { gte: query.from } : {}), ...(query.to ? { lte: query.to } : {}) } }
      : {}),
  };
}

export async function searchAuditEvents(app: FastifyInstance, query: AuditSearchQuery) {
  return app.prisma.auditEvent.findMany({
    where: buildAuditWhere(query),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  });
}

export async function getAuditEvent(app: FastifyInstance, id: string) {
  const event = await app.prisma.auditEvent.findUnique({ where: { id } });
  if (!event) throw notFound("Audit event not found");
  return event;
}

/**
 * Restricted export. Bounded in size and itself audited — an export of the
 * audit trail is a sensitive read and must leave a trace.
 */
export async function exportAuditEvents(
  app: FastifyInstance,
  auth: AuthContext,
  query: AuditSearchQuery,
) {
  const items = await app.prisma.auditEvent.findMany({
    where: buildAuditWhere(query),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: AUDIT_EXPORT_MAX,
  });

  await app.audit.record({
    actorUserId: auth.userId,
    actorRole: roleLabel(auth),
    action: "audit.exported",
    resourceType: "AuditEvent",
    resourceId: "export",
    outcome: "SUCCESS",
    source: "ADMIN_UI",
    metadata: { count: items.length, filters: { ...query, limit: undefined, cursor: undefined } },
  });

  return { exportedAt: new Date().toISOString(), count: items.length, items };
}

// ---------------------------------------------------------------------------
// Suspicious-action alerts (deterministic rules over the audit stream)
// ---------------------------------------------------------------------------

export interface ListAlertsQuery {
  status?: string;
  rule?: string;
  actorUserId?: string;
  limit: number;
  cursor?: string;
}

export async function listAlerts(app: FastifyInstance, query: ListAlertsQuery) {
  return app.prisma.suspiciousActionAlert.findMany({
    where: {
      ...(query.status ? { status: query.status } : {}),
      ...(query.rule ? { rule: query.rule } : {}),
      ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
    },
    orderBy: [{ detectedAt: "desc" }, { id: "desc" }],
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  });
}

/**
 * Run the deterministic alert rules over recent audit events and persist any
 * new findings. De-duplicated per (rule, actor) against alerts already open in
 * the same window so a repeated evaluation does not spam the console. Safe to
 * run from a job or on demand.
 */
export async function evaluateSuspiciousActions(
  app: FastifyInstance,
  auth: AuthContext,
  overrides: Partial<AlertThresholds> = {},
): Promise<{ findings: AlertFinding[]; created: number }> {
  const thresholds = { ...DEFAULT_ALERT_THRESHOLDS, ...overrides };
  const now = new Date();
  const windowStart = new Date(now.getTime() - thresholds.windowMinutes * 60_000);

  const recent = await app.prisma.auditEvent.findMany({
    where: { createdAt: { gte: windowStart } },
    orderBy: { createdAt: "desc" },
    take: 2000,
    select: { id: true, actorUserId: true, action: true, outcome: true, resourceType: true, createdAt: true },
  });

  const events: AlertEventInput[] = recent.map((e) => ({
    id: e.id,
    actorUserId: e.actorUserId,
    action: e.action,
    outcome: e.outcome,
    resourceType: e.resourceType,
    occurredAt: e.createdAt,
  }));

  const findings = evaluateAlerts(events, thresholds, now);

  let created = 0;
  for (const finding of findings) {
    const existing = await app.prisma.suspiciousActionAlert.findFirst({
      where: {
        rule: finding.rule,
        actorUserId: finding.actorUserId || null,
        status: "OPEN",
        detectedAt: { gte: windowStart },
      },
      select: { id: true },
    });
    if (existing) continue;

    const alert = await app.prisma.suspiciousActionAlert.create({
      data: {
        rule: finding.rule,
        severity: finding.severity,
        actorUserId: finding.actorUserId || null,
        message: finding.message,
        count: finding.count,
        windowMinutes: finding.windowMinutes,
        status: "OPEN",
      },
    });
    created += 1;

    await app.audit.record({
      actorUserId: auth.userId,
      actorRole: roleLabel(auth),
      action: "alert.created",
      resourceType: "SuspiciousActionAlert",
      resourceId: alert.id,
      outcome: "SUCCESS",
      source: "ADMIN_UI",
      metadata: { rule: finding.rule, severity: finding.severity, actorUserId: finding.actorUserId, count: finding.count },
    });
  }

  return { findings, created };
}

export async function resolveAlert(
  app: FastifyInstance,
  auth: AuthContext,
  alertId: string,
  reason: string,
) {
  const alert = await app.prisma.suspiciousActionAlert.findUnique({ where: { id: alertId } });
  if (!alert) throw notFound("Alert not found");
  const updated = await app.prisma.suspiciousActionAlert.update({
    where: { id: alert.id },
    data: { status: "RESOLVED", resolvedById: auth.userId, resolvedAt: new Date(), resolutionReason: reason },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    actorRole: roleLabel(auth),
    action: "alert.resolved",
    resourceType: "SuspiciousActionAlert",
    resourceId: alert.id,
    outcome: "SUCCESS",
    source: "ADMIN_UI",
    reason,
  });
  return updated;
}
