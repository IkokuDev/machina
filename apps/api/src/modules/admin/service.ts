import type { FastifyInstance } from "fastify";
import type { Permission } from "@abuja/shared";
import { reconciliationFindings, reconciliationReport } from "../reporting/service.js";
import { payoutReleaseState } from "../../lib/payout-policy.js";
import { collectExpiringDocuments, EXPIRY_WINDOW_LABELS, type ExpiryWindows } from "../../lib/expiry.js";
import { env } from "../../env.js";

/**
 * Admin command centre (Workstream D).
 *
 * The command centre is *exception-first*: the home screen answers "what needs a
 * human right now?" before it shows any totals. Every figure is derived on read
 * from the transactional tables (bookings, milestones, PDI, incidents, disputes,
 * payouts, refunds, jobs, compliance) — nothing is cached or estimated — so each
 * exception links straight to the row an operator has to act on.
 *
 * Visibility is permission-scoped: an exception kind is only surfaced to a
 * caller who holds the permission required to act on it, so a finance-only
 * operator never sees supply-compliance rows and vice-versa.
 */

export type ExceptionSeverity = "critical" | "warning" | "info";

export interface ExceptionRow {
  kind: string;
  severity: ExceptionSeverity;
  label: string;
  entityType: string;
  entityId: string;
  bookingId: string | null;
  reference: string | null;
  title: string;
  detail: string | null;
  ageMinutes: number;
  href: string;
}

export interface ExceptionCount {
  kind: string;
  label: string;
  severity: ExceptionSeverity;
  count: number;
  href: string;
}

interface ExceptionKind {
  kind: string;
  label: string;
  severity: ExceptionSeverity;
  permission: Permission;
  href: string;
  count(app: FastifyInstance): Promise<number>;
  rows(app: FastifyInstance, limit: number): Promise<ExceptionRow[]>;
}

const OUTSTANDING_PARTICIPANT_STATUSES = ["PENDING", "NOTIFIED"] as const;
const OPEN_INCIDENT_STATUSES = ["OPEN", "INVESTIGATING"] as const;
const OPEN_DISPUTE_STATUSES = ["OPEN", "UNDER_REVIEW", "ESCALATED"] as const;
const AWAITING_RELEASE_PAYOUT_STATUSES = ["PENDING", "APPROVED"] as const;
const AWAITING_PROCESS_REFUND_STATUSES = ["PENDING", "APPROVED"] as const;

/** Configured document-expiry warning windows (Part 5), shared by count + rows. */
const EXPIRY_WINDOWS: ExpiryWindows = {
  d30: env.DOCUMENT_EXPIRY_WARN_DAYS_30,
  d14: env.DOCUMENT_EXPIRY_WARN_DAYS_14,
  d7: env.DOCUMENT_EXPIRY_WARN_DAYS_7,
};

function ageMinutes(since: Date | null | undefined): number {
  if (!since) return 0;
  return Math.max(0, Math.floor((Date.now() - since.getTime()) / 60_000));
}

function truncate(value: string, max = 90): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** The catalogue of exceptions the command centre tracks, in priority order. */
const EXCEPTION_KINDS: ExceptionKind[] = [
  {
    kind: "dispute_open",
    label: "Open dispute",
    severity: "critical",
    permission: "dispute:manage",
    href: "/ops",
    count: (app) => app.prisma.disputeCase.count({ where: { status: { in: [...OPEN_DISPUTE_STATUSES] } } }),
    rows: async (app, limit) => {
      const cases = await app.prisma.disputeCase.findMany({
        where: { status: { in: [...OPEN_DISPUTE_STATUSES] } },
        orderBy: { createdAt: "asc" },
        take: limit,
        include: { booking: { select: { reference: true } } },
      });
      return cases.map((c) => ({
        kind: "dispute_open",
        severity: "critical",
        label: "Open dispute",
        entityType: "DisputeCase",
        entityId: c.id,
        bookingId: c.bookingId,
        reference: c.booking.reference,
        title: `${c.category} dispute on ${c.booking.reference}`,
        detail: truncate(c.description),
        ageMinutes: ageMinutes(c.createdAt),
        href: `/ops?booking=${c.bookingId}`,
      }));
    },
  },
  {
    kind: "incident_open",
    label: "Open breakdown incident",
    severity: "critical",
    permission: "dispatch:update",
    href: "/ops",
    count: (app) => app.prisma.breakdownIncident.count({ where: { status: { in: [...OPEN_INCIDENT_STATUSES] } } }),
    rows: async (app, limit) => {
      const incidents = await app.prisma.breakdownIncident.findMany({
        where: { status: { in: [...OPEN_INCIDENT_STATUSES] } },
        orderBy: { occurredAt: "asc" },
        take: limit,
        include: { booking: { select: { reference: true } } },
      });
      return incidents.map((i) => ({
        kind: "incident_open",
        severity: "critical",
        label: "Open breakdown incident",
        entityType: "BreakdownIncident",
        entityId: i.id,
        bookingId: i.bookingId,
        reference: i.booking.reference,
        title: truncate(i.description),
        detail: i.category ? `Category: ${i.category}` : null,
        ageMinutes: ageMinutes(i.occurredAt),
        href: `/ops?booking=${i.bookingId}`,
      }));
    },
  },
  {
    kind: "milestone_overdue",
    label: "Dispatch milestone overdue",
    severity: "critical",
    permission: "dispatch:update",
    href: "/ops",
    count: (app) =>
      app.prisma.bookingMilestone.count({
        where: { status: { in: ["PENDING", "IN_PROGRESS"] }, dueAt: { lt: new Date() } },
      }),
    rows: async (app, limit) => {
      const milestones = await app.prisma.bookingMilestone.findMany({
        where: { status: { in: ["PENDING", "IN_PROGRESS"] }, dueAt: { lt: new Date() } },
        orderBy: { dueAt: "asc" },
        take: limit,
        include: { booking: { select: { reference: true } } },
      });
      return milestones.map((m) => ({
        kind: "milestone_overdue",
        severity: "critical",
        label: "Dispatch milestone overdue",
        entityType: "BookingMilestone",
        entityId: m.id,
        bookingId: m.bookingId,
        reference: m.booking.reference,
        title: `${m.step} overdue on ${m.booking.reference}`,
        detail: m.dueAt ? `Due ${m.dueAt.toISOString()}` : null,
        ageMinutes: ageMinutes(m.dueAt),
        href: `/ops?booking=${m.bookingId}`,
      }));
    },
  },
  {
    kind: "job_dead_letter",
    label: "Dead-lettered background job",
    severity: "critical",
    permission: "job:read",
    href: "/ops/jobs",
    count: (app) => app.prisma.backgroundJob.count({ where: { status: "DEAD_LETTER" } }),
    rows: async (app, limit) => {
      const jobs = await app.prisma.backgroundJob.findMany({
        where: { status: "DEAD_LETTER" },
        orderBy: { updatedAt: "asc" },
        take: limit,
      });
      return jobs.map((j) => ({
        kind: "job_dead_letter",
        severity: "critical",
        label: "Dead-lettered background job",
        entityType: "BackgroundJob",
        entityId: j.id,
        bookingId: null,
        reference: null,
        title: `${j.type} exhausted retries`,
        detail: j.lastError ? truncate(j.lastError) : null,
        ageMinutes: ageMinutes(j.updatedAt),
        href: "/ops/jobs",
      }));
    },
  },
  {
    kind: "reconciliation_flag",
    label: "Ledger reconciliation discrepancy",
    severity: "critical",
    permission: "ledger:read",
    href: "/ops/finance",
    count: async (app) => (await reconciliationFindings(app)).findings.length,
    rows: async (app, limit) => {
      const { findings } = await reconciliationFindings(app);
      return findings.slice(0, limit).map((f) => ({
        kind: "reconciliation_flag",
        severity: "critical" as const,
        label: "Ledger reconciliation discrepancy",
        entityType: "LedgerReconciliation",
        entityId: f.bookingId ?? f.kind,
        bookingId: f.bookingId,
        reference: f.reference,
        title: `${f.kind}${f.reference ? ` on ${f.reference}` : ""}`,
        detail: truncate(f.detail),
        ageMinutes: 0,
        href: f.bookingId ? `/ops?booking=${f.bookingId}` : "/ops/finance",
      }));
    },
  },
  {
    kind: "confirmation_pending",
    label: "Booking awaiting confirmation",
    severity: "warning",
    permission: "booking:manage",
    href: "/ops",
    count: (app) =>
      app.prisma.booking.count({
        where: {
          status: "PENDING_CONFIRMATION",
          participants: { some: { status: { in: [...OUTSTANDING_PARTICIPANT_STATUSES] } } },
        },
      }),
    rows: async (app, limit) => {
      const bookings = await app.prisma.booking.findMany({
        where: {
          status: "PENDING_CONFIRMATION",
          participants: { some: { status: { in: [...OUTSTANDING_PARTICIPANT_STATUSES] } } },
        },
        orderBy: { createdAt: "asc" },
        take: limit,
        include: {
          participants: {
            where: { status: { in: [...OUTSTANDING_PARTICIPANT_STATUSES] } },
            select: { partyType: true, displayName: true, status: true },
          },
        },
      });
      return bookings.map((b) => ({
        kind: "confirmation_pending",
        severity: "warning",
        label: "Booking awaiting confirmation",
        entityType: "Booking",
        entityId: b.id,
        bookingId: b.id,
        reference: b.reference,
        title: `${b.reference} awaiting ${b.participants.length} confirmation(s)`,
        detail: b.participants.map((p) => `${p.partyType}: ${p.displayName ?? "unassigned"} (${p.status})`).join(", "),
        ageMinutes: ageMinutes(b.createdAt),
        href: `/ops?booking=${b.id}`,
      }));
    },
  },
  {
    kind: "pdi_pending",
    label: "PDI awaiting completion",
    severity: "warning",
    permission: "pdi:assign",
    href: "/ops",
    count: (app) => app.prisma.pDIOrder.count({ where: { status: { in: ["SCHEDULED", "IN_PROGRESS"] } } }),
    rows: async (app, limit) => {
      const orders = await app.prisma.pDIOrder.findMany({
        where: { status: { in: ["SCHEDULED", "IN_PROGRESS"] } },
        orderBy: { createdAt: "asc" },
        take: limit,
        include: { booking: { select: { reference: true } } },
      });
      return orders.map((o) => ({
        kind: "pdi_pending",
        severity: "warning",
        label: "PDI awaiting completion",
        entityType: "PDIOrder",
        entityId: o.id,
        bookingId: o.bookingId,
        reference: o.booking.reference,
        title: `PDI ${o.status} for ${o.booking.reference}`,
        detail: o.technicianProfileId ? null : "No technician assigned",
        ageMinutes: ageMinutes(o.createdAt),
        href: `/ops?booking=${o.bookingId}`,
      }));
    },
  },
  {
    kind: "payout_pending",
    label: "Payout awaiting release",
    severity: "warning",
    permission: "payout:read",
    href: "/ops/finance",
    count: (app) => app.prisma.payout.count({ where: { status: { in: [...AWAITING_RELEASE_PAYOUT_STATUSES] } } }),
    rows: async (app, limit) => {
      const payouts = await app.prisma.payout.findMany({
        where: { status: { in: [...AWAITING_RELEASE_PAYOUT_STATUSES] } },
        orderBy: { createdAt: "asc" },
        take: limit,
        include: { booking: { select: { reference: true } } },
      });
      return payouts.map((p) => ({
        kind: "payout_pending",
        severity: "warning",
        label: "Payout awaiting release",
        entityType: "Payout",
        entityId: p.id,
        bookingId: p.bookingId,
        reference: p.booking.reference,
        title: `${p.payeeType} payout ${p.status} (${p.currencyCode} ${p.amountMinor.toString()})`,
        detail: `Booking ${p.booking.reference}`,
        ageMinutes: ageMinutes(p.createdAt),
        href: "/ops/finance",
      }));
    },
  },
  {
    kind: "refund_pending",
    label: "Refund awaiting processing",
    severity: "warning",
    permission: "refund:manage",
    href: "/ops/finance",
    count: (app) => app.prisma.refund.count({ where: { status: { in: [...AWAITING_PROCESS_REFUND_STATUSES] } } }),
    rows: async (app, limit) => {
      const refunds = await app.prisma.refund.findMany({
        where: { status: { in: [...AWAITING_PROCESS_REFUND_STATUSES] } },
        orderBy: { createdAt: "asc" },
        take: limit,
        include: { booking: { select: { reference: true } } },
      });
      return refunds.map((r) => ({
        kind: "refund_pending",
        severity: "warning",
        label: "Refund awaiting processing",
        entityType: "Refund",
        entityId: r.id,
        bookingId: r.bookingId,
        reference: r.booking.reference,
        title: `Refund ${r.status} (${r.currencyCode} ${r.amountMinor.toString()})`,
        detail: r.reason ? truncate(r.reason) : `Booking ${r.booking.reference}`,
        ageMinutes: ageMinutes(r.createdAt),
        href: "/ops/finance",
      }));
    },
  },
  {
    kind: "supplier_pending",
    label: "Supplier awaiting verification",
    severity: "warning",
    permission: "supplier:verify",
    href: "/ops/compliance",
    count: (app) => app.prisma.supplierProfile.count({ where: { status: "PENDING_VERIFICATION" } }),
    rows: async (app, limit) => {
      const suppliers = await app.prisma.supplierProfile.findMany({
        where: { status: "PENDING_VERIFICATION" },
        orderBy: { createdAt: "asc" },
        take: limit,
      });
      return suppliers.map((s) => ({
        kind: "supplier_pending",
        severity: "warning",
        label: "Supplier awaiting verification",
        entityType: "SupplierProfile",
        entityId: s.id,
        bookingId: null,
        reference: null,
        title: `${s.displayName} (${s.type}) awaiting verification`,
        detail: null,
        ageMinutes: ageMinutes(s.createdAt),
        href: "/ops/compliance",
      }));
    },
  },
  {
    kind: "document_pending",
    label: "Compliance document awaiting review",
    severity: "warning",
    permission: "supplier:verify",
    href: "/ops/compliance",
    count: (app) => app.prisma.complianceDocument.count({ where: { status: "PENDING" } }),
    rows: async (app, limit) => {
      const documents = await app.prisma.complianceDocument.findMany({
        where: { status: "PENDING" },
        orderBy: { createdAt: "asc" },
        take: limit,
        include: { supplierProfile: { select: { displayName: true } } },
      });
      return documents.map((d) => ({
        kind: "document_pending",
        severity: "warning",
        label: "Compliance document awaiting review",
        entityType: "ComplianceDocument",
        entityId: d.id,
        bookingId: null,
        reference: null,
        title: `${d.docCode} for ${d.supplierProfile.displayName}`,
        detail: d.number ? `No. ${d.number}` : null,
        ageMinutes: ageMinutes(d.createdAt),
        href: "/ops/compliance",
      }));
    },
  },
  {
    kind: "document_expiring",
    label: "Document expiring or expired",
    severity: "warning",
    permission: "supplier:verify",
    href: "/ops/compliance",
    count: async (app) => (await collectExpiringDocuments(app, new Date(), EXPIRY_WINDOWS)).length,
    rows: async (app, limit) => {
      const expiring = await collectExpiringDocuments(app, new Date(), EXPIRY_WINDOWS);
      return expiring.slice(0, limit).map((d) => ({
        kind: "document_expiring",
        severity: "warning" as const,
        label: "Document expiring or expired",
        entityType: d.entityType,
        entityId: d.entityId,
        bookingId: null,
        reference: null,
        title: `${d.docCode} for ${d.ownerName}`,
        detail: `${EXPIRY_WINDOW_LABELS[d.window]} · expires ${d.expiresAt.toISOString().slice(0, 10)}`,
        // Age is how long an *expired* document has been overdue; a still-valid
        // document has no age yet.
        ageMinutes: d.window === "EXPIRED" ? ageMinutes(d.expiresAt) : 0,
        href: "/ops/compliance",
      }));
    },
  },
];

/** Age beyond which a pending approval is highlighted as ageing. */
const APPROVAL_AGEING_WARN_HOURS = 24;

/**
 * Admin-controls summary cards (hardening §9). Every figure is derived on read,
 * and each card is only returned to a caller who holds the permission needed to
 * act on it — a caller never receives a sensitive amount they cannot view.
 */
export async function adminControlsSummary(
  app: FastifyInstance,
  permissions: Set<Permission>,
  opts: { periodDays?: number } = {},
) {
  const periodDays = opts.periodDays ?? 7;
  const now = new Date();
  const periodStart = new Date(now.getTime() - periodDays * 86_400_000);
  const ageingBefore = new Date(now.getTime() - APPROVAL_AGEING_WARN_HOURS * 3_600_000);

  const cards: Record<string, unknown> = {};

  if (permissions.has("approval:read")) {
    const [pending, ageing] = await Promise.all([
      app.prisma.approvalRequest.count({ where: { status: "PENDING" } }),
      app.prisma.approvalRequest.count({ where: { status: "PENDING", requestedAt: { lt: ageingBefore } } }),
    ]);
    cards.approvals = { pending, ageingBeyondHours: APPROVAL_AGEING_WARN_HOURS, ageing };
  }

  if (permissions.has("payout:read")) {
    cards.payoutsAwaitingApproval = await app.prisma.payout.count({ where: { status: "PENDING" } });
  }
  if (permissions.has("refund:manage")) {
    cards.refundsAwaitingApproval = await app.prisma.refund.count({ where: { status: "PENDING" } });
  }

  if (permissions.has("audit:read")) {
    const [piiEvents, alerts] = await Promise.all([
      app.prisma.auditEvent.count({
        where: { action: { in: ["pii.revealed", "pii.downloaded"] }, createdAt: { gte: periodStart } },
      }),
      app.prisma.suspiciousActionAlert.count({ where: { status: "OPEN" } }),
    ]);
    cards.piiAccessEvents = { periodDays, count: piiEvents };
    cards.suspiciousAlerts = { open: alerts };
  }

  if (permissions.has("reconciliation:view")) {
    const highValueThreshold = BigInt(env.RECONCILIATION_HIGH_VALUE_MINOR);
    const [unmatched, exceptions, highValue] = await Promise.all([
      app.prisma.reconciliationItem.count({ where: { status: { in: ["UNMATCHED", "PARTIAL"] } } }),
      app.prisma.reconciliationItem.count({ where: { status: "EXCEPTION" } }),
      app.prisma.reconciliationItem.count({
        where: { status: "EXCEPTION", amountMinor: { gte: highValueThreshold } },
      }),
    ]);
    cards.reconciliation = { unmatched, exceptions, highValueExceptions: highValue };
  }

  if (permissions.has("ledger:read")) {
    const suspense = await app.prisma.ledgerEntry.groupBy({
      by: ["direction"],
      where: { accountCode: "9000" },
      _sum: { amountMinor: true },
    });
    const debits = suspense.find((s) => s.direction === "DEBIT")?._sum.amountMinor ?? 0n;
    const credits = suspense.find((s) => s.direction === "CREDIT")?._sum.amountMinor ?? 0n;
    cards.suspenseBalanceMinor = debits - credits;
  }

  if (permissions.has("observability:read") || permissions.has("audit:read")) {
    const failed = await app.prisma.auditEvent.count({
      where: {
        outcome: "FAILURE",
        createdAt: { gte: periodStart },
        OR: [{ action: { contains: "provider" } }, { action: { contains: "webhook" } }],
      },
    });
    cards.failedProviderEvents = { periodDays, count: failed };
  }

  return { generatedAt: now, periodDays, cards };
}

const SEVERITY_RANK: Record<ExceptionSeverity, number> = { critical: 0, warning: 1, info: 2 };

function visibleKinds(permissions: Set<Permission>, kind?: string): ExceptionKind[] {
  return EXCEPTION_KINDS.filter((k) => permissions.has(k.permission)).filter((k) => !kind || k.kind === kind);
}

/** Exception counts per kind — the numbers on the command-centre home screen. */
export async function overview(app: FastifyInstance, permissions: Set<Permission>) {
  const kinds = visibleKinds(permissions);
  const exceptions: ExceptionCount[] = await Promise.all(
    kinds.map(async (k) => ({
      kind: k.kind,
      label: k.label,
      severity: k.severity,
      count: await k.count(app),
      href: k.href,
    })),
  );

  const bySeverity: Record<ExceptionSeverity, number> = { critical: 0, warning: 0, info: 0 };
  let total = 0;
  for (const e of exceptions) {
    bySeverity[e.severity] += e.count;
    total += e.count;
  }

  return { generatedAt: new Date(), total, bySeverity, exceptions };
}

/** The unified exception queue: every open item an operator can act on, ranked. */
export async function exceptionQueue(
  app: FastifyInstance,
  permissions: Set<Permission>,
  opts: { kind?: string; limit?: number } = {},
) {
  const kinds = visibleKinds(permissions, opts.kind);
  const perKind = opts.limit ?? 25;
  const groups = await Promise.all(kinds.map((k) => k.rows(app, perKind)));
  const items = groups.flat();
  items.sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.ageMinutes - a.ageMinutes,
  );
  return { generatedAt: new Date(), items };
}

/** Finance workstation: money awaiting a decision plus the escrow position. */
export async function financeWorkstation(app: FastifyInstance) {
  const [payoutsByStatus, refundsByStatus, ledger, awaitingPayouts, pendingRefunds, reconciliation, recon] = await Promise.all([
    app.prisma.payout.groupBy({ by: ["status"], _sum: { amountMinor: true }, _count: { _all: true } }),
    app.prisma.refund.groupBy({ by: ["status"], _sum: { amountMinor: true }, _count: { _all: true } }),
    app.prisma.escrowLedgerEntry.groupBy({ by: ["direction"], _sum: { amountMinor: true } }),
    app.prisma.payout.findMany({
      where: { status: { in: [...AWAITING_RELEASE_PAYOUT_STATUSES] } },
      orderBy: { createdAt: "asc" },
      take: 100,
      include: { booking: { select: { id: true, reference: true } } },
    }),
    app.prisma.refund.findMany({
      where: { status: { in: [...AWAITING_PROCESS_REFUND_STATUSES] } },
      orderBy: { createdAt: "asc" },
      take: 100,
      include: { booking: { select: { id: true, reference: true } } },
    }),
    reconciliationReport(app, {}),
    reconciliationFindings(app),
  ]);

  const credits = ledger.find((l) => l.direction === "CREDIT")?._sum.amountMinor ?? 0n;
  const debits = ledger.find((l) => l.direction === "DEBIT")?._sum.amountMinor ?? 0n;

  // Release readiness (pilot hardening, Part 4 #6): show the operator every
  // reason a payout could not be released *before* they attempt it, using the
  // same policy the release path enforces. Batched so the board stays cheap.
  const bookingIds = [...new Set(awaitingPayouts.map((p) => p.bookingId))];
  const flaggedBookingIds = new Set(recon.findings.map((f) => f.bookingId).filter((id): id is string => Boolean(id)));
  const [payoutBookings, pdiOrders, openIncidents, openDisputes] = await Promise.all([
    app.prisma.booking.findMany({
      where: { id: { in: bookingIds } },
      select: { id: true, reference: true, status: true, pdiRequired: true },
    }),
    app.prisma.pDIOrder.findMany({
      where: { bookingId: { in: bookingIds } },
      orderBy: { createdAt: "desc" },
      select: { bookingId: true, status: true },
    }),
    app.prisma.breakdownIncident.findMany({
      where: { bookingId: { in: bookingIds }, status: { in: ["OPEN", "INVESTIGATING"] } },
      select: { bookingId: true },
    }),
    app.prisma.disputeCase.findMany({
      where: { bookingId: { in: bookingIds }, status: { in: ["OPEN", "UNDER_REVIEW", "ESCALATED"] } },
      select: { bookingId: true },
    }),
  ]);
  const bookingById = new Map(payoutBookings.map((b) => [b.id, b]));
  const latestPdiByBooking = new Map<string, string>();
  for (const order of pdiOrders) {
    if (!latestPdiByBooking.has(order.bookingId)) latestPdiByBooking.set(order.bookingId, order.status);
  }
  const incidentBookings = new Set(openIncidents.map((i) => i.bookingId));
  const disputeBookings = new Set(openDisputes.map((d) => d.bookingId));

  return {
    escrow: { creditedMinor: credits, releasedMinor: debits, heldMinor: credits - debits },
    payouts: {
      byStatus: payoutsByStatus.map((p) => ({ status: p.status, count: p._count._all, amountMinor: p._sum.amountMinor ?? 0n })),
      awaitingRelease: {
        count: awaitingPayouts.length,
        totalMinor: awaitingPayouts.reduce((acc, p) => acc + p.amountMinor, 0n),
        items: awaitingPayouts.map((p) => {
          const booking = bookingById.get(p.bookingId);
          const releaseState = payoutReleaseState({
            bookingReference: booking?.reference ?? p.booking.reference,
            bookingStatus: booking?.status ?? "UNKNOWN",
            pdiRequired: booking?.pdiRequired ?? false,
            latestPdiStatus: latestPdiByBooking.get(p.bookingId) ?? null,
            hasOpenIncident: incidentBookings.has(p.bookingId),
            hasOpenDispute: disputeBookings.has(p.bookingId),
            hasReconciliationFinding: flaggedBookingIds.has(p.bookingId),
          });
          return {
            id: p.id,
            bookingId: p.bookingId,
            reference: p.booking.reference,
            payeeType: p.payeeType,
            status: p.status,
            amountMinor: p.amountMinor,
            currencyCode: p.currencyCode,
            createdAt: p.createdAt,
            releasable: releaseState.releasable,
            releaseBlockCode: releaseState.code,
            releaseBlockReason: releaseState.reason,
          };
        }),
      },
    },
    refunds: {
      byStatus: refundsByStatus.map((r) => ({ status: r.status, count: r._count._all, amountMinor: r._sum.amountMinor ?? 0n })),
      pending: {
        count: pendingRefunds.length,
        totalMinor: pendingRefunds.reduce((acc, r) => acc + r.amountMinor, 0n),
        items: pendingRefunds.map((r) => ({
          id: r.id,
          bookingId: r.bookingId,
          reference: r.booking.reference,
          status: r.status,
          amountMinor: r.amountMinor,
          currencyCode: r.currencyCode,
          reason: r.reason,
          createdAt: r.createdAt,
        })),
      },
    },
    reconciliation: {
      flaggedBookings: reconciliation.totals.flaggedBookings,
      escrowBalanceMinor: reconciliation.totals.escrowBalanceMinor,
      discrepancies: reconciliation.bookings.filter((b) => b.discrepancy),
      findings: recon.findings,
    },
  };
}

/** Compliance workstation: supply verification and document review queues. */
export async function complianceWorkstation(app: FastifyInstance) {
  const [suppliers, documents] = await Promise.all([
    app.prisma.supplierProfile.findMany({
      where: { status: "PENDING_VERIFICATION" },
      orderBy: { createdAt: "asc" },
      take: 100,
      include: {
        organisation: { select: { name: true } },
        _count: { select: { documents: true, machines: true, operatorProfiles: true, lowbedVehicles: true } },
      },
    }),
    app.prisma.complianceDocument.findMany({
      where: { status: "PENDING" },
      orderBy: { createdAt: "asc" },
      take: 100,
      include: { supplierProfile: { select: { id: true, displayName: true } } },
    }),
  ]);

  return {
    suppliers: {
      count: suppliers.length,
      items: suppliers.map((s) => ({
        id: s.id,
        displayName: s.displayName,
        type: s.type,
        status: s.status,
        organisationName: s.organisation.name,
        documents: s._count.documents,
        machines: s._count.machines,
        operators: s._count.operatorProfiles,
        lowbeds: s._count.lowbedVehicles,
        createdAt: s.createdAt,
      })),
    },
    documents: {
      count: documents.length,
      items: documents.map((d) => ({
        id: d.id,
        supplierProfileId: d.supplierProfileId,
        supplierName: d.supplierProfile.displayName,
        docCode: d.docCode,
        number: d.number,
        expiresAt: d.expiresAt,
        assetId: d.assetId,
        createdAt: d.createdAt,
      })),
    },
  };
}

/** Configuration workstation: territories and the policy rules that price them. */
export async function configWorkstation(app: FastifyInstance) {
  const [cities, policySets] = await Promise.all([
    app.prisma.city.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      include: {
        region: { include: { country: true } },
        serviceAreas: { where: { isActive: true }, orderBy: { name: "asc" } },
        corridors: { where: { isActive: true }, orderBy: { name: "asc" } },
        distanceZones: { where: { isActive: true }, orderBy: { sortOrder: "asc" } },
        operatingHours: { orderBy: { dayOfWeek: "asc" } },
      },
    }),
    app.prisma.policySet.findMany({
      where: { status: "ACTIVE" },
      orderBy: { effectiveFrom: "desc" },
      include: { rules: { orderBy: { key: "asc" } } },
    }),
  ]);

  return {
    cities: cities.map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      currencyCode: c.currencyCode,
      timeZoneCode: c.timeZoneCode,
      country: c.region.country.name,
      region: c.region.name,
      serviceAreas: c.serviceAreas.map((s) => ({ code: s.code, name: s.name, type: s.type })),
      corridors: c.corridors.map((x) => ({ code: x.code, name: x.name })),
      distanceZones: c.distanceZones.map((z) => ({
        code: z.code,
        name: z.name,
        minKm: z.minKm?.toString() ?? null,
        maxKm: z.maxKm?.toString() ?? null,
      })),
      operatingHours: c.operatingHours.map((o) => ({
        dayOfWeek: o.dayOfWeek,
        openMinute: o.openMinute,
        closeMinute: o.closeMinute,
        isClosed: o.isClosed,
      })),
    })),
    activePolicies: policySets.map((p) => ({
      id: p.id,
      name: p.name,
      version: p.version,
      currencyCode: p.currencyCode,
      cityId: p.cityId,
      effectiveFrom: p.effectiveFrom,
      rules: p.rules.map((r) => ({ key: r.key, value: r.valueJson, description: r.description })),
    })),
  };
}
