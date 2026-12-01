import { createHash } from "node:crypto";
import type { FlagScopeType } from "@abuja/db";
import { flagDeclaration } from "./registry.js";

/**
 * Feature-flag evaluation (Workstream I). Pure functions over a flag row + a
 * caller context so the decision is deterministic, unit-testable and identical
 * on every replica. The plugin (`plugins/flags.ts`) supplies the rows; this
 * module holds only the rules.
 */

/** The caller / resource context used to scope a flag decision. */
export interface FlagContext {
  userId?: string | null;
  organisationId?: string | null;
  organisationIds?: readonly string[];
  cityId?: string | null;
  corridorId?: string | null;
}

export interface FlagOverrideRow {
  scopeType: FlagScopeType;
  scopeId: string;
  enabled: boolean;
}

export interface FlagRow {
  key: string;
  enabled: boolean;
  killSwitch: boolean;
  rolloutPct: number;
  environments: string[];
  overrides: FlagOverrideRow[];
}

/**
 * Deterministic 0-99 bucket for a subject. Stable hashing means a caller keeps
 * the same flag experience across requests, deploys and replicas — no sticky
 * session or shared state required.
 */
export function bucket(key: string, scopeKey: string): number {
  const digest = createHash("sha256").update(`${key}:${scopeKey}`).digest();
  return digest.readUInt32BE(0) % 100;
}

/** The most specific identity available is the bucketing subject. */
function bucketSubject(ctx: FlagContext): string {
  return ctx.userId ?? ctx.organisationId ?? ctx.cityId ?? ctx.corridorId ?? "anonymous";
}

/** The override that applies to this context, if any — most specific scope first. */
export function matchingOverride(flag: FlagRow, ctx: FlagContext): FlagOverrideRow | null {
  const byScope = (type: FlagScopeType, ids: (string | null | undefined)[]): FlagOverrideRow | null => {
    const wanted = new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0));
    if (wanted.size === 0) return null;
    return flag.overrides.find((o) => o.scopeType === type && wanted.has(o.scopeId)) ?? null;
  };

  return (
    byScope("USER", [ctx.userId]) ??
    byScope("ORGANISATION", [ctx.organisationId, ...(ctx.organisationIds ?? [])]) ??
    byScope("CITY", [ctx.cityId]) ??
    byScope("CORRIDOR", [ctx.corridorId]) ??
    null
  );
}

/**
 * Evaluate a flag. Short-circuits in this order:
 *  1. kill switch   — off for everyone, no exceptions;
 *  2. environment   — outside its declared profiles the flag does not apply;
 *  3. override      — an explicit per-scope decision wins over the master switch;
 *  4. master switch — off unless enabled;
 *  5. rollout       — deterministic percentage bucketing of the caller.
 */
export function evaluateFlag(flag: FlagRow, ctx: FlagContext, environment: string): boolean {
  if (flag.killSwitch) return false;
  if (flag.environments.length > 0 && !flag.environments.includes(environment)) return false;

  const override = matchingOverride(flag, ctx);
  if (override) return override.enabled;

  if (!flag.enabled) return false;
  if (flag.rolloutPct >= 100) return true;
  if (flag.rolloutPct <= 0) return false;
  return bucket(flag.key, bucketSubject(ctx)) < flag.rolloutPct;
}

/** The code-declared default for a flag with no database row. */
export function defaultFlagValue(key: string): boolean {
  return flagDeclaration(key)?.defaultEnabled ?? false;
}
