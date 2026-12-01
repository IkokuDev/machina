/**
 * Retry backoff for background jobs (Workstream B).
 *
 * Exponential with a hard ceiling so a persistently-failing job cannot retry in
 * a tight loop or drift into "run in 3 days". Jitter spreads retries out so a
 * batch of jobs that failed together does not re-fire together.
 */

export interface BackoffOptions {
  /** Delay for the first retry. */
  baseMs?: number;
  /** Ceiling for any single retry delay. */
  maxMs?: number;
  /** Fractional jitter, e.g. 0.2 => ±20%. Set to 0 for deterministic delays. */
  jitter?: number;
}

const DEFAULTS: Required<BackoffOptions> = {
  baseMs: 5_000,
  maxMs: 6 * 60 * 60 * 1000,
  jitter: 0.2,
};

/**
 * Compute the delay before the next attempt. `attempt` is the number of the
 * attempt that just failed (1 for the first failure).
 */
export function computeBackoffMs(attempt: number, options: BackoffOptions = {}): number {
  const { baseMs, maxMs, jitter } = { ...DEFAULTS, ...options };
  const exponent = Math.max(0, attempt - 1);
  const base = Math.min(baseMs * 2 ** exponent, maxMs);
  const factor = jitter > 0 ? 1 + (Math.random() * 2 - 1) * jitter : 1;
  return Math.max(0, Math.round(base * factor));
}
