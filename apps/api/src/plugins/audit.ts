import fp from "fastify-plugin";
import { Prisma, type AuditOutcome, type AuditSource, type AuditSourceChannel } from "@abuja/db";
import type { AnalyticsEvent } from "@abuja/shared";
import { env } from "../env.js";

export interface AuditRecordInput {
  actorUserId?: string | null;
  organisationId?: string | null;
  /** Denormalised role label for the console (e.g. "FINANCE_ADMIN"). */
  actorRole?: string | null;
  action: string;
  /** Canonical resource pair. `resourceType`/`resourceId` are accepted as
   * aliases of `entityType`/`entityId` so new admin-controls code can speak the
   * resource vocabulary while older callers keep working unchanged. */
  entityType?: string;
  entityId?: string;
  resourceType?: string;
  resourceId?: string;
  outcome?: AuditOutcome;
  source?: AuditSource;
  before?: unknown;
  after?: unknown;
  metadata?: unknown;
  reason?: string;
  providerReference?: string | null;
  correlationId?: string | null;
  sourceChannel?: AuditSourceChannel;
  requestId?: string;
  ip?: string;
  userAgent?: string;
}

export interface TrackInput {
  event: AnalyticsEvent;
  actorUserId?: string | null;
  organisationId?: string | null;
  cityId?: string | null;
  properties?: Record<string, unknown>;
}

export interface AuditService {
  /** Append-only write. Never throws into the request path. */
  record(input: AuditRecordInput): Promise<void>;
}

export interface TrackService {
  event(input: TrackInput): Promise<void>;
}

declare module "fastify" {
  interface FastifyInstance {
    audit: AuditService;
    track: TrackService;
  }
}

/**
 * Keys whose values must never be persisted in an audit snapshot, even when a
 * caller passes them by mistake. Case-insensitive substring match on the key.
 */
const SENSITIVE_KEY_PATTERNS = [
  "password",
  "secret",
  "token",
  "authorization",
  "cookie",
  "apikey",
  "api_key",
  "cardnumber",
  "cardno",
  "pan",
  "cvv",
  "cvc",
  "database64",
  "clientsecret",
  "privatekey",
  "refreshtoken",
  "accesstoken",
];

const REDACTED = "[REDACTED]";
const MAX_REDACT_DEPTH = 8;

function isSensitiveKey(key: string): boolean {
  const k = key.toLowerCase();
  return SENSITIVE_KEY_PATTERNS.some((p) => k.includes(p));
}

/**
 * Recursively redact secret-bearing keys before a snapshot is written to the
 * append-only audit trail. Bounded depth so a pathological payload cannot blow
 * the stack. Only plain objects/arrays are walked; Dates and primitives pass
 * through.
 */
export function redactSnapshot(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth >= MAX_REDACT_DEPTH) return value;
  if (Array.isArray(value)) return value.map((v) => redactSnapshot(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = isSensitiveKey(k) ? REDACTED : redactSnapshot(v, depth + 1);
    }
    return out;
  }
  return value;
}

const toJson = (value: unknown): Prisma.InputJsonValue | undefined => {
  if (value === undefined || value === null) return undefined;
  return redactSnapshot(value) as Prisma.InputJsonValue;
};

/**
 * Append-only audit trail. Never throws into the request path — a failed audit
 * write must not roll back the business action, but it is logged loudly.
 * Snapshots are redacted before they are stored (no secrets, tokens, cards).
 */
export const auditPlugin = fp(async (app) => {
  app.decorate("audit", {
    async record(input: AuditRecordInput) {
      try {
        const entityType = input.entityType ?? input.resourceType ?? "Unknown";
        const entityId = input.entityId ?? input.resourceId ?? "unknown";
        await app.prisma.auditEvent.create({
          data: {
            actorUserId: input.actorUserId ?? null,
            organisationId: input.organisationId ?? null,
            actorRole: input.actorRole ?? null,
            action: input.action,
            entityType,
            entityId,
            resourceType: input.resourceType ?? entityType,
            resourceId: input.resourceId ?? entityId,
            outcome: input.outcome ?? "SUCCESS",
            source: input.source ?? "API",
            beforeJson: toJson(input.before),
            afterJson: toJson(input.after),
            metadataJson: toJson(input.metadata),
            reason: input.reason,
            providerReference: input.providerReference ?? null,
            correlationId: input.correlationId ?? input.requestId ?? null,
            sourceChannel: input.sourceChannel ?? "API",
            requestId: input.requestId,
            ip: input.ip,
            userAgent: input.userAgent,
          },
        });
      } catch (err) {
        app.log.error({ err, action: input.action }, "failed to write audit event");
      }
    },
  } satisfies AuditService);

  app.decorate("track", {
    async event(input: TrackInput) {
      if (!env.ANALYTICS_ENABLED) return;
      try {
        await app.prisma.analyticsEvent.create({
          data: {
            event: input.event,
            actorUserId: input.actorUserId ?? null,
            organisationId: input.organisationId ?? null,
            cityId: input.cityId ?? null,
            propertiesJson: toJson(input.properties),
          },
        });
      } catch (err) {
        app.log.error({ err, event: input.event }, "failed to write analytics event");
      }
    },
  } satisfies TrackService);
});
