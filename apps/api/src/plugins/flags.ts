import fp from "fastify-plugin";
import { defaultFlagValue, evaluateFlag, type FlagContext, type FlagRow } from "../lib/flags/index.js";
import { flagDeclaration } from "../lib/flags/registry.js";
import { env } from "../env.js";

/**
 * Feature-flag evaluation plugin (Workstream I). Decorates the app with
 * `app.flags.isEnabled(key, context)`, backed by a short-lived in-process cache
 * of the `feature_flag` rows so hot paths (quote pricing, geocoding) never read
 * the database on every call. Admin mutations call `invalidate()` so a toggle
 * takes effect on the next request.
 */
export interface FlagsService {
  /** Evaluate a flag for the caller context. */
  isEnabled(key: string, ctx?: FlagContext): Promise<boolean>;
  /** Drop the in-process cache (called after an admin change). */
  invalidate(): void;
  /** Whether the key is declared in this build's registry. */
  isDeclared(key: string): boolean;
}

declare module "fastify" {
  interface FastifyInstance {
    flags: FlagsService;
  }
}

/** How long a loaded flag snapshot is trusted before it is re-read. */
const CACHE_TTL_MS = 10_000;

export const flagsPlugin = fp(async (app) => {
  let rows: FlagRow[] | null = null;
  let loadedAt = 0;

  async function load(): Promise<FlagRow[]> {
    const now = Date.now();
    if (rows && now - loadedAt < CACHE_TTL_MS) return rows;
    const found = await app.prisma.featureFlag.findMany({ include: { overrides: true } });
    rows = found.map((f) => ({
      key: f.key,
      enabled: f.enabled,
      killSwitch: f.killSwitch,
      rolloutPct: f.rolloutPct,
      environments: f.environments,
      overrides: f.overrides.map((o) => ({
        scopeType: o.scopeType,
        scopeId: o.scopeId,
        enabled: o.enabled,
      })),
    }));
    loadedAt = now;
    return rows;
  }

  app.decorate("flags", {
    async isEnabled(key, ctx = {}) {
      const flag = (await load()).find((f) => f.key === key);
      if (!flag) {
        if (!flagDeclaration(key)) {
          app.log.warn({ key }, "unknown feature flag evaluated; defaulting to off");
        }
        return defaultFlagValue(key);
      }
      return evaluateFlag(flag, ctx, env.APP_ENV);
    },
    invalidate() {
      rows = null;
      loadedAt = 0;
    },
    isDeclared(key) {
      return flagDeclaration(key) !== undefined;
    },
  } satisfies FlagsService);
});
