import { createHmac, randomUUID } from "node:crypto";

/**
 * Error tracking (Workstream H / §7).
 *
 * Errors already produce a stable JSON envelope and a counter. This adds the
 * *shipping* half: a config-gated, fire-and-forget sink that POSTs each server
 * error (5xx) to a Sentry-class collector. It mirrors the alert-webhook
 * contract — the collector verifies an `x-error-signature` HMAC-SHA256 over the
 * raw body when a secret is configured, so a spoofed report cannot be injected.
 *
 * Design constraints:
 *  - Never throws and never awaits into the request path: a broken collector
 *    must not turn a 500 into a hang.
 *  - Bounded in volume: a per-minute cap stops an outage loop from flooding the
 *    sink.
 *  - Bounded in payload: only the fields below — no request bodies, no secrets.
 */

export interface ErrorEventInput {
  /** Stable error code the client received (e.g. `INTERNAL`, `VALIDATION_ERROR`). */
  code: string;
  /** HTTP status the client received. */
  status: number;
  message: string;
  stack?: string;
  method?: string;
  /** Route *pattern* (`/v1/bookings/:id`), never the resolved path. */
  route?: string;
  url?: string;
  requestId?: string;
  traceId?: string;
  spanId?: string;
  userId?: string | null;
  context?: Record<string, unknown>;
}

export interface ErrorEvent {
  eventId: string;
  timestamp: string;
  source: string;
  appEnv: string;
  version: string;
  commit: string;
  code: string;
  status: number;
  message: string;
  stack?: string;
  method?: string;
  route?: string;
  url?: string;
  requestId?: string;
  traceId?: string;
  spanId?: string;
  userId?: string | null;
  context?: Record<string, unknown>;
}

export interface ErrorReporterConfig {
  /** Collector endpoint; an empty value disables the reporter entirely. */
  url: string;
  /** HMAC-SHA256 secret; when set, deliveries carry `x-error-signature`. */
  secret?: string;
  /** Build identity stamped onto every event. */
  identity: { source: string; appEnv: string; version: string; commit: string };
  /** Max events dispatched per rolling minute, per process. Default 60. */
  maxPerMinute?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  onDelivered?: (ok: boolean) => void;
  onError?: (message: string, err: unknown) => void;
  onDrop?: () => void;
}

export interface ErrorReporter {
  readonly enabled: boolean;
  /** Dispatch one event. Fire-and-forget: returns immediately, never throws. */
  report(input: ErrorEventInput): void;
}

export function createErrorReporter(config: ErrorReporterConfig): ErrorReporter {
  const url = config.url?.trim();
  const enabled = Boolean(url);
  const maxPerMinute = config.maxPerMinute ?? 60;
  const fetchImpl = config.fetchImpl ?? fetch;
  const now = config.now ?? (() => Date.now());
  const window: number[] = [];

  /** Sliding one-minute window; records the attempt and reports if over cap. */
  function throttled(): boolean {
    const cutoff = now() - 60_000;
    while (window.length > 0 && window[0]! < cutoff) window.shift();
    if (window.length >= maxPerMinute) return true;
    window.push(now());
    return false;
  }

  return {
    enabled,
    report(input) {
      if (!enabled) return;
      if (throttled()) {
        config.onDrop?.();
        return;
      }

      const event: ErrorEvent = {
        eventId: randomUUID(),
        timestamp: new Date(now()).toISOString(),
        source: config.identity.source,
        appEnv: config.identity.appEnv,
        version: config.identity.version,
        commit: config.identity.commit,
        code: input.code,
        status: input.status,
        message: input.message,
        ...(input.stack ? { stack: input.stack } : {}),
        ...(input.method ? { method: input.method } : {}),
        ...(input.route ? { route: input.route } : {}),
        ...(input.url ? { url: input.url } : {}),
        ...(input.requestId ? { requestId: input.requestId } : {}),
        ...(input.traceId ? { traceId: input.traceId } : {}),
        ...(input.spanId ? { spanId: input.spanId } : {}),
        ...(input.userId !== undefined ? { userId: input.userId } : {}),
        ...(input.context ? { context: input.context } : {}),
      };

      const body = JSON.stringify(event);
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (config.secret) {
        headers["x-error-signature"] = createHmac("sha256", config.secret).update(body).digest("hex");
      }

      // Fire-and-forget: a slow or dead collector must never delay a response.
      Promise.resolve()
        .then(() => fetchImpl(url!, { method: "POST", headers, body, signal: AbortSignal.timeout(5000) }))
        .then((res) => config.onDelivered?.(res.ok))
        .catch((err) => config.onError?.("failed to deliver error report", err));
    },
  };
}
