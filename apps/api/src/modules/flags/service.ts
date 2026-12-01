import type { FastifyInstance } from "fastify";
import { conflict, notFound } from "@abuja/shared";
import type { FlagScopeType } from "@abuja/db";
import { flagDeclaration } from "../../lib/flags/registry.js";
import type { CreateFlagInput, SetOverrideInput, UpdateFlagInput } from "./schemas.js";

/**
 * Feature-flag administration (Workstream I). Every mutation records an
 * append-only audit event, emits an analytics event and invalidates the
 * in-process flag cache so the change takes effect on the next request. Reads
 * always hit the database (never the cache) so an operator sees exactly what is
 * stored — including whether a key is declared in this build's registry.
 */

export interface FlagActor {
  userId: string;
  requestId: string;
  ip?: string;
  userAgent?: string;
}

interface FlagRowWithOverrides {
  id: string;
  key: string;
  description: string | null;
  enabled: boolean;
  killSwitch: boolean;
  rolloutPct: number;
  environments: string[];
  createdAt: Date;
  updatedAt: Date;
  overrides: {
    id: string;
    scopeType: FlagScopeType;
    scopeId: string;
    enabled: boolean;
    note: string | null;
    updatedAt: Date;
  }[];
}

export interface FlagView {
  id: string;
  key: string;
  description: string | null;
  enabled: boolean;
  killSwitch: boolean;
  rolloutPct: number;
  environments: string[];
  /** Whether this key is declared in the running build's code registry. */
  declared: boolean;
  /** The value used when no row exists (the registry default). */
  defaultEnabled: boolean;
  overrides: FlagRowWithOverrides["overrides"];
  createdAt: Date;
  updatedAt: Date;
}

function toView(flag: FlagRowWithOverrides): FlagView {
  const declaration = flagDeclaration(flag.key);
  return {
    id: flag.id,
    key: flag.key,
    description: flag.description,
    enabled: flag.enabled,
    killSwitch: flag.killSwitch,
    rolloutPct: flag.rolloutPct,
    environments: flag.environments,
    declared: declaration !== undefined,
    defaultEnabled: declaration?.defaultEnabled ?? false,
    overrides: flag.overrides,
    createdAt: flag.createdAt,
    updatedAt: flag.updatedAt,
  };
}

const withOverrides = { overrides: { orderBy: { scopeType: "asc" as const } } };

export async function listFlags(app: FastifyInstance, filter: { key?: string } = {}): Promise<FlagView[]> {
  const rows = await app.prisma.featureFlag.findMany({
    where: filter.key ? { key: filter.key } : undefined,
    include: withOverrides,
    orderBy: { key: "asc" },
  });
  return rows.map(toView);
}

async function record(
  app: FastifyInstance,
  actor: FlagActor,
  action: string,
  key: string,
  before: unknown,
  after: unknown,
  reason?: string,
) {
  await app.audit.record({
    actorUserId: actor.userId,
    action,
    entityType: "FeatureFlag",
    entityId: key,
    before: before ?? undefined,
    after: after ?? undefined,
    reason,
    requestId: actor.requestId,
    ip: actor.ip,
    userAgent: actor.userAgent,
  });
  await app.track.event({
    event: "feature_flag_changed",
    actorUserId: actor.userId,
    properties: { flag: key, action, after: after ?? null },
  });
}

export async function createFlag(app: FastifyInstance, input: CreateFlagInput, actor: FlagActor): Promise<FlagView> {
  const existing = await app.prisma.featureFlag.findUnique({ where: { key: input.key } });
  if (existing) throw conflict(`Feature flag "${input.key}" already exists`);
  const row = await app.prisma.featureFlag.create({
    data: {
      key: input.key,
      description: input.description,
      enabled: input.enabled,
      rolloutPct: input.rolloutPct,
      environments: input.environments,
      createdById: actor.userId,
      updatedById: actor.userId,
    },
    include: withOverrides,
  });
  app.flags.invalidate();
  await record(app, actor, "flag.created", row.key, null, toView(row));
  return toView(row);
}

export async function updateFlag(
  app: FastifyInstance,
  key: string,
  patch: UpdateFlagInput,
  actor: FlagActor,
): Promise<FlagView> {
  const before = await app.prisma.featureFlag.findUnique({ where: { key }, include: withOverrides });
  if (!before) throw notFound("Feature flag not found");
  const row = await app.prisma.featureFlag.update({
    where: { key },
    data: {
      description: patch.description,
      enabled: patch.enabled,
      killSwitch: patch.killSwitch,
      rolloutPct: patch.rolloutPct,
      environments: patch.environments,
      updatedById: actor.userId,
    },
    include: withOverrides,
  });
  app.flags.invalidate();
  await record(app, actor, "flag.updated", key, toView(before), toView(row), patch.reason);
  return toView(row);
}

export async function setOverride(
  app: FastifyInstance,
  key: string,
  input: SetOverrideInput,
  actor: FlagActor,
) {
  const flag = await app.prisma.featureFlag.findUnique({ where: { key } });
  if (!flag) throw notFound("Feature flag not found");
  const where = { flagKey_scopeType_scopeId: { flagKey: key, scopeType: input.scopeType, scopeId: input.scopeId } };
  const before = await app.prisma.featureFlagOverride.findUnique({ where });
  const row = await app.prisma.featureFlagOverride.upsert({
    where,
    update: { enabled: input.enabled, note: input.note },
    create: {
      flagKey: key,
      scopeType: input.scopeType,
      scopeId: input.scopeId,
      enabled: input.enabled,
      note: input.note,
    },
  });
  app.flags.invalidate();
  await record(app, actor, "flag.override_set", key, before, row, input.note);
  return row;
}

export async function deleteOverride(
  app: FastifyInstance,
  key: string,
  overrideId: string,
  actor: FlagActor,
) {
  const before = await app.prisma.featureFlagOverride.findUnique({ where: { id: overrideId } });
  if (!before || before.flagKey !== key) throw notFound("Override not found");
  await app.prisma.featureFlagOverride.delete({ where: { id: overrideId } });
  app.flags.invalidate();
  await record(app, actor, "flag.override_removed", key, before, null);
  return { id: overrideId, removed: true };
}
