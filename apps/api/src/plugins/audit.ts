import fp from "fastify-plugin";
import { Prisma, type AuditSourceChannel } from "@abuja/db";
import type { AnalyticsEvent } from "@abuja/shared";
import { env } from "../env.js";

export interface AuditRecordInput {
  actorUserId?: string | null;
  organisationId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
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

const toJson = (value: unknown): Prisma.InputJsonValue | undefined =>
  value === undefined || value === null ? undefined : (value as Prisma.InputJsonValue);

/**
 * Append-only audit trail. Never throws into the request path — a failed audit
 * write must not roll back the business action, but it is logged loudly.
 */
export const auditPlugin = fp(async (app) => {
  app.decorate("audit", {
    async record(input: AuditRecordInput) {
      try {
        await app.prisma.auditEvent.create({
          data: {
            actorUserId: input.actorUserId ?? null,
            organisationId: input.organisationId ?? null,
            action: input.action,
            entityType: input.entityType,
            entityId: input.entityId,
            beforeJson: toJson(input.before),
            afterJson: toJson(input.after),
            reason: input.reason,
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
