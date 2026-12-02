/**
 * Minimal in-process TTL cache for low-churn reference reads (Workstream L).
 *
 * Deliberately tiny: a `Map<key, {value, expiresAt}>` guarded by a monotonic
 * expiry and a max-entries ceiling so a cache can never grow unbounded. It is
 * only appropriate for data that is (a) read far more often than written and
 * (b) safe to serve a few seconds stale — catalogue, city reference data and
 * pricing-policy snapshots. It is NOT for per-user or transactional reads.
 *
 * Invalidation model: short TTL is the default; an admin mutation path may call
 * `invalidate(key)` (or `invalidate()` for everything) to force a refetch on the
 * next request — the same contract the feature-flag plugin uses.
 */
export interface TtlCache<T> {
  /** Return the cached value for `key`, loading it on miss/expiry. */
  get(key: string): Promise<T>;
  /** Drop one key, or the whole cache when called with no argument. */
  invalidate(key?: string): void;
  /** Current number of live entries (test/diagnostic use). */
  readonly size: number;
}

export function createTtlCache<T>(
  loader: (key: string) => Promise<T>,
  ttlMs: number,
  maxEntries = 500,
): TtlCache<T> {
  const store = new Map<string, { value: T; expiresAt: number }>();

  return {
    async get(key) {
      const now = Date.now();
      const hit = store.get(key);
      if (hit && hit.expiresAt > now) return hit.value;

      const value = await loader(key);
      // Evict the oldest key when at capacity (Map preserves insertion order),
      // so a surge of distinct keys cannot grow the cache without bound.
      if (store.size >= maxEntries && !store.has(key)) {
        const oldest = store.keys().next().value;
        if (oldest !== undefined) store.delete(oldest);
      }
      store.set(key, { value, expiresAt: now + ttlMs });
      return value;
    },
    invalidate(key) {
      if (key === undefined) store.clear();
      else store.delete(key);
    },
    get size() {
      return store.size;
    },
  };
}
