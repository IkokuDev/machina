import { Counter, Gauge, Histogram, MetricsRegistry } from "./registry.js";

/**
 * The platform's metric set (Workstream H). Names are prefixed `abuja_` and
 * follow Prometheus conventions (unit suffixes, `_total` for counters). One
 * instance is created per app in the metrics plugin.
 */

export type { LabelValues } from "./registry.js";
export { Counter, Gauge, Histogram, MetricsRegistry } from "./registry.js";

/** Latency buckets in seconds: 5ms → 10s. Tuned for an API, not a batch job. */
const LATENCY_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

export interface AppMetrics {
  registry: MetricsRegistry;
  httpRequests: Counter;
  httpDuration: Histogram;
  httpErrors: Counter;
  webhookEvents: Counter;
  uploadAttempts: Counter;
  jobsProcessed: Counter;
  queueDepth: Gauge;
  /** Server errors shipped to the error-tracking sink (Workstream H / §7). */
  errorReports: Counter;
  /** Render the Prometheus text exposition of every instrument. */
  render(): string;
}

export function createMetrics(): AppMetrics {
  const registry = new MetricsRegistry();
  const httpRequests = registry.counter(
    "abuja_http_requests_total",
    "Total HTTP requests handled, by method, route pattern and status code.",
  );
  const httpDuration = registry.histogram(
    "abuja_http_request_duration_seconds",
    "HTTP request latency in seconds, by method and route pattern.",
    LATENCY_BUCKETS,
  );
  const httpErrors = registry.counter(
    "abuja_http_errors_total",
    "HTTP requests that produced an error envelope, by stable error code.",
  );
  const webhookEvents = registry.counter(
    "abuja_webhook_events_total",
    "Inbound provider webhook events, by provider, event and outcome.",
  );
  const uploadAttempts = registry.counter(
    "abuja_upload_attempts_total",
    "Upload attempts through the object-storage pipeline, by asset kind and outcome.",
  );
  const jobsProcessed = registry.counter(
    "abuja_jobs_processed_total",
    "Background jobs that finished, by job type and outcome.",
  );
  const queueDepth = registry.gauge(
    "abuja_queue_depth",
    "Background jobs currently in the queue, by status.",
  );
  const errorReports = registry.counter(
    "abuja_error_reports_total",
    "Server errors dispatched to the error-tracking sink, by result.",
  );

  return {
    registry,
    httpRequests,
    httpDuration,
    httpErrors,
    webhookEvents,
    uploadAttempts,
    jobsProcessed,
    queueDepth,
    errorReports,
    render: () => registry.render(),
  };
}

/**
 * A ratio helper: returns `numerator / denominator` as a percentage, or `null`
 * when there is no traffic yet (so a board can distinguish "0% errors" from
 * "no requests observed").
 */
export function ratePct(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

/**
 * Approximate a latency quantile from a histogram's cumulative buckets using
 * linear interpolation within the matching bucket. Good enough for an alert
 * threshold; precise percentiles are the scraper's job.
 */
export function histogramQuantile(
  buckets: number[],
  counts: number[],
  total: number,
  quantile: number,
): number | null {
  if (total <= 0) return null;
  const target = quantile * total;
  let prevBound = 0;
  let prevCount = 0;
  for (let i = 0; i < buckets.length; i++) {
    const upperBound = buckets[i]!;
    const cumulative = counts[i] ?? 0;
    if (cumulative >= target) {
      const bucketCount = cumulative - prevCount;
      if (bucketCount <= 0) return upperBound;
      const fraction = (target - prevCount) / bucketCount;
      return prevBound + (upperBound - prevBound) * fraction;
    }
    prevBound = upperBound;
    prevCount = cumulative;
  }
  return buckets[buckets.length - 1] ?? null;
}
