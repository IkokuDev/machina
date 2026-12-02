import type { FastifyInstance } from "fastify";
import { createTtlCache, type TtlCache } from "./cache.js";

/**
 * A frozen view of the pricing/policy rules a quote or booking was priced under.
 * Every quote and booking stamps `policySetId` + `version` so the number can be
 * explained long after the rules change (brief §6).
 */
export interface PolicySnapshot {
  policySetId: string | null;
  version: string | null;
  currencyCode: string;
  values: Record<string, unknown>;
}

async function buildSnapshot(
  rules: { key: string; valueJson: unknown }[],
  meta: { policySetId: string | null; version: string | null; currencyCode: string },
): Promise<PolicySnapshot> {
  const values: Record<string, unknown> = {};
  for (const r of rules) values[r.key] = r.valueJson;
  return { ...meta, values };
}

async function loadPolicy(app: FastifyInstance, cityId: string): Promise<PolicySnapshot> {
  const set = await app.prisma.policySet.findFirst({
    where: { cityId, status: "ACTIVE" },
    orderBy: { version: "desc" },
    include: { rules: true },
  });

  if (set) {
    return buildSnapshot(set.rules, {
      policySetId: set.id,
      version: `${set.name}@${set.version}`,
      currencyCode: set.currencyCode,
    });
  }

  const keys = await app.prisma.policyKey.findMany({ where: { isActive: true } });
  return buildSnapshot(
    keys.map((k) => ({ key: k.key, valueJson: k.defaultValueJson })),
    { policySetId: null, version: null, currencyCode: "NGN" },
  );
}

/**
 * Policy snapshots are re-read on every quote/booking recompute. They are
 * low-churn (a published pricing rule change is rare), so they are cached per
 * app instance for a short window (Workstream L). The cache is keyed by the
 * Fastify app so tests that build several isolated instances never share state,
 * and the short TTL bounds how long a stale rule can influence a price.
 */
const POLICY_TTL_MS = 15_000;
const policyCaches = new WeakMap<FastifyInstance, TtlCache<PolicySnapshot>>();

function policyCacheFor(app: FastifyInstance): TtlCache<PolicySnapshot> {
  let cache = policyCaches.get(app);
  if (!cache) {
    cache = createTtlCache((cityId) => loadPolicy(app, cityId), POLICY_TTL_MS);
    policyCaches.set(app, cache);
  }
  return cache;
}

/**
 * Resolve the active policy set for a city. Falls back to the platform-wide
 * PolicyKey defaults if no active set exists, so a freshly configured city is
 * still quotable.
 */
export async function resolvePolicy(app: FastifyInstance, cityId: string): Promise<PolicySnapshot> {
  return policyCacheFor(app).get(cityId);
}

export function num(p: PolicySnapshot, key: string, fallback: number): number {
  const v = p.values[key];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return fallback;
}

export function bool(p: PolicySnapshot, key: string, fallback: boolean): boolean {
  const v = p.values[key];
  if (typeof v === "boolean") return v;
  if (v === "true") return true;
  if (v === "false") return false;
  return fallback;
}

export function str(p: PolicySnapshot, key: string, fallback: string): string {
  const v = p.values[key];
  return typeof v === "string" ? v : fallback;
}
