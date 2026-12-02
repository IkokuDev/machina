import { createHmac } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { env } from "../../env.js";
import { histogramQuantile, ratePct, type AppMetrics } from "../../lib/metrics/index.js";
import { reconciliationFindings } from "../reporting/service.js";

/**
 * Observability service (Workstream H).
 *
 * Two jobs:
 *  1. `refreshQueueGauges` samples the durable job table into the in-process
 *     gauges so the Prometheus scrape and the in-app board read the same numbers.
 *  2. `observabilitySignals` turns raw metrics into a *severity-scored* board —
 *     the operational equivalent of the exception queue: "what is unhealthy right
 *     now?", answerable without a query language.
 *
 * Every signal is derived on read from live counters or the transactional tables;
 * nothing is cached or estimated, consistent with the rest of the platform.
 */

type JobStatus = "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED" | "DEAD_LETTER" | "CANCELLED";
const JOB_STATUSES: JobStatus[] = ["PENDING", "RUNNING", "SUCCEEDED", "FAILED", "DEAD_LETTER", "CANCELLED"];

/**
 * Alert thresholds. Kept as named constants (one source of truth) rather than a
 * sprawl of environment variables; tune here when the pilot's traffic profile is
 * known. Documented in docs/operations/observability.md.
 */
export const ALERT_THRESHOLDS = {
  queuePendingWarn: 50,
  queuePendingCrit: 500,
  /** Any dead-letter job is a persistent failure a human must drain. */
  deadLetterWarn: 1,
  deadLetterCrit: 5,
  /** Share of requests answered with a 5xx. */
  errorRatePctWarn: 2,
  errorRatePctCrit: 10,
  /** Share of upload attempts rejected by validation or the scanner. */
  uploadRejectPctWarn: 10,
  uploadRejectPctCrit: 30,
  /** Share of webhook deliveries rejected (bad signature / missing reference). */
  webhookRejectPctWarn: 5,
  webhookRejectPctCrit: 20,
  latencyP95WarnMs: 1000,
  latencyP95CritMs: 3000,
} as const;

export type SignalSeverity = "ok" | "warning" | "critical";

export interface Signal {
  key: string;
  label: string;
  severity: SignalSeverity;
  /** Current value, already formatted for display. */
  value: string;
  detail: string;
  href: string | null;
}

export interface ObservabilityBoard {
  generatedAt: string;
  /** Build identity so the board names the exact deploy under observation. */
  build: { service: string; appEnv: string; version: string; commit: string; builtAt: string | null };
  summary: Record<SignalSeverity, number>;
  signals: Signal[];
  queue: Record<string, number>;
}

/** Score a value against a warn/crit band (higher is worse). */
function severityAbove(value: number, warn: number, crit: number): SignalSeverity {
  if (value >= crit) return "critical";
  if (value >= warn) return "warning";
  return "ok";
}

/** Sample the job table into the queue-depth gauges. Returns the per-status counts. */
export async function refreshQueueGauges(app: FastifyInstance): Promise<Record<string, number>> {
  const grouped = await app.prisma.backgroundJob.groupBy({ by: ["status"], _count: { _all: true } });
  const counts: Record<string, number> = {};
  for (const status of JOB_STATUSES) counts[status] = 0;
  for (const row of grouped) counts[row.status] = row._count._all;
  for (const status of JOB_STATUSES) app.metrics.queueDepth.set({ status }, counts[status] ?? 0);
  return counts;
}

function sumSeries(metric: AppMetrics["httpRequests"], predicate: (labels: Record<string, unknown>) => boolean): number {
  let total = 0;
  for (const row of metric.rows()) if (predicate(row.labels as Record<string, unknown>)) total += row.value;
  return total;
}

/** Aggregate a histogram across every label combination into one distribution. */
function aggregateHistogram(metric: AppMetrics["httpDuration"]): { counts: number[]; total: number } {
  const counts = new Array(metric.buckets.length).fill(0);
  let total = 0;
  for (const row of metric.rows()) {
    total += row.count;
    for (let i = 0; i < metric.buckets.length; i++) counts[i] += row.counts[i];
  }
  return { counts, total };
}

const SEVERITY_RANK: Record<SignalSeverity, number> = { ok: 0, warning: 1, critical: 2 };

/** Build the severity-scored operational board from live metrics and tables. */
export async function observabilitySignals(app: FastifyInstance): Promise<ObservabilityBoard> {
  const [queue, reconciliation] = await Promise.all([
    refreshQueueGauges(app),
    reconciliationFindings(app),
  ]);

  const metrics = app.metrics;
  const totalRequests = metrics.httpRequests.total();
  const serverErrors = sumSeries(metrics.httpRequests, (l) => String(l.status ?? "").startsWith("5"));
  const errorRate = ratePct(serverErrors, totalRequests);

  const uploadTotal = metrics.uploadAttempts.total();
  const uploadRejected = metrics.uploadAttempts.rows().filter((r) => r.labels.result === "rejected").reduce((a, r) => a + r.value, 0);
  const uploadRejectRate = ratePct(uploadRejected, uploadTotal);

  const webhookTotal = metrics.webhookEvents.total();
  const webhookRejected = metrics.webhookEvents
    .rows()
    .filter((r) => r.labels.result === "signature_rejected" || r.labels.result === "no_reference")
    .reduce((a, r) => a + r.value, 0);
  const webhookRejectRate = ratePct(webhookRejected, webhookTotal);

  const { counts, total: latencyCount } = aggregateHistogram(metrics.httpDuration);
  const p95 = histogramQuantile(metrics.httpDuration.buckets, counts, latencyCount, 0.95);
  const p95Ms = p95 === null ? null : Math.round(p95 * 1000);

  const pending = queue.PENDING ?? 0;
  const deadLettered = queue.DEAD_LETTER ?? 0;

  const signals: Signal[] = [
    {
      key: "queue_pending",
      label: "Pending background jobs",
      severity: severityAbove(pending, ALERT_THRESHOLDS.queuePendingWarn, ALERT_THRESHOLDS.queuePendingCrit),
      value: String(pending),
      detail: "Due or scheduled jobs waiting for a worker tick",
      href: "/ops/jobs",
    },
    {
      key: "queue_dead_letter",
      label: "Dead-lettered jobs",
      severity: severityAbove(deadLettered, ALERT_THRESHOLDS.deadLetterWarn, ALERT_THRESHOLDS.deadLetterCrit),
      value: String(deadLettered),
      detail: "Jobs that exhausted their retries and need a human to inspect",
      href: "/ops/jobs",
    },
    {
      key: "http_error_rate",
      label: "Server error rate",
      severity: errorRate === null ? "ok" : severityAbove(errorRate, ALERT_THRESHOLDS.errorRatePctWarn, ALERT_THRESHOLDS.errorRatePctCrit),
      value: errorRate === null ? "no traffic" : `${errorRate}%`,
      detail: `${serverErrors} of ${totalRequests} requests returned a 5xx`,
      href: "/ops",
    },
    {
      key: "http_latency_p95",
      label: "Request latency p95",
      severity: p95Ms === null ? "ok" : severityAbove(p95Ms, ALERT_THRESHOLDS.latencyP95WarnMs, ALERT_THRESHOLDS.latencyP95CritMs),
      value: p95Ms === null ? "no traffic" : `${p95Ms} ms`,
      detail: "Approximate 95th percentile over the process lifetime",
      href: "/ops",
    },
    {
      key: "upload_reject_rate",
      label: "Upload rejection rate",
      severity: uploadRejectRate === null ? "ok" : severityAbove(uploadRejectRate, ALERT_THRESHOLDS.uploadRejectPctWarn, ALERT_THRESHOLDS.uploadRejectPctCrit),
      value: uploadRejectRate === null ? "no uploads" : `${uploadRejectRate}%`,
      detail: `${uploadRejected} of ${uploadTotal} uploads rejected (size, MIME, kind or scan)`,
      href: "/ops/compliance",
    },
    {
      key: "webhook_reject_rate",
      label: "Webhook rejection rate",
      severity: webhookRejectRate === null ? "ok" : severityAbove(webhookRejectRate, ALERT_THRESHOLDS.webhookRejectPctWarn, ALERT_THRESHOLDS.webhookRejectPctCrit),
      value: webhookRejectRate === null ? "no webhooks" : `${webhookRejectRate}%`,
      detail: `${webhookRejected} of ${webhookTotal} deliveries rejected (signature or reference)`,
      href: "/ops/finance",
    },
    {
      key: "reconciliation_findings",
      label: "Ledger reconciliation findings",
      severity: reconciliation.findings.length > 0 ? "critical" : "ok",
      value: String(reconciliation.findings.length),
      detail: "Settlements with no matching ledger posting (or vice-versa)",
      href: "/ops/finance",
    },
  ];

  const summary: Record<SignalSeverity, number> = { ok: 0, warning: 0, critical: 0 };
  for (const s of signals) summary[s.severity]++;

  const build = {
    service: env.SERVICE_NAME,
    appEnv: env.APP_ENV,
    version: env.APP_VERSION,
    commit: env.APP_COMMIT,
    builtAt: env.APP_BUILD_TIME ?? null,
  };

  return { generatedAt: new Date().toISOString(), build, summary, signals, queue };
}

/**
 * Evaluate the board and, when anything is critical, record a durable audit
 * event and (if configured) POST to the on-call alert webhook. Never throws into
 * the caller — a broken alert sink must not break its own job.
 */
export async function evaluateAndDispatchAlerts(app: FastifyInstance): Promise<{ critical: number; dispatched: boolean }> {
  const board = await observabilitySignals(app);
  const critical = board.signals.filter((s) => s.severity === "critical");
  if (critical.length === 0) return { critical: 0, dispatched: false };

  await app.audit.record({
    action: "observability.alert_fired",
    entityType: "ObservabilityBoard",
    entityId: "signals",
    after: { critical: critical.map((s) => ({ key: s.key, value: s.value })) },
    sourceChannel: "SYSTEM",
  });

  if (!env.ALERT_WEBHOOK_URL) return { critical: critical.length, dispatched: false };

  const body = JSON.stringify({
    source: env.SERVICE_NAME,
    appEnv: env.APP_ENV,
    severity: "critical",
    generatedAt: board.generatedAt,
    signals: critical,
  });
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (env.ALERT_WEBHOOK_SECRET) {
    headers["x-alert-signature"] = createHmac("sha256", env.ALERT_WEBHOOK_SECRET).update(body).digest("hex");
  }

  try {
    const res = await fetch(env.ALERT_WEBHOOK_URL, { method: "POST", headers, body });
    if (!res.ok) app.log.error({ status: res.status }, "alert webhook responded with an error");
  } catch (err) {
    app.log.error({ err }, "failed to deliver alert webhook");
  }
  return { critical: critical.length, dispatched: true };
}

export { SEVERITY_RANK };
