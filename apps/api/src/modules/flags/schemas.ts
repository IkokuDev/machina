import { z } from "zod";

/** Create a flag. `key` is a stable identifier and is never reused. */
export const createFlagSchema = z.object({
  key: z
    .string()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9]+(?:[._][a-z0-9]+)*$/, "key must be lower-case letters, digits, dots or underscores"),
  description: z.string().max(500).optional(),
  enabled: z.boolean().default(false),
  rolloutPct: z.number().int().min(0).max(100).default(100),
  environments: z.array(z.enum(["local", "staging", "production"])).default([]),
});
export type CreateFlagInput = z.infer<typeof createFlagSchema>;

/** Update a flag's master switch, kill switch, rollout or environments. */
export const updateFlagSchema = z.object({
  description: z.string().max(500).nullable().optional(),
  enabled: z.boolean().optional(),
  killSwitch: z.boolean().optional(),
  rolloutPct: z.number().int().min(0).max(100).optional(),
  environments: z.array(z.enum(["local", "staging", "production"])).optional(),
  reason: z.string().max(500).optional(),
});
export type UpdateFlagInput = z.infer<typeof updateFlagSchema>;

/** Set (upsert) a per-scope override. */
export const setOverrideSchema = z.object({
  scopeType: z.enum(["USER", "ORGANISATION", "CITY", "CORRIDOR"]),
  scopeId: z.string().min(1).max(120),
  enabled: z.boolean(),
  note: z.string().max(500).optional(),
});
export type SetOverrideInput = z.infer<typeof setOverrideSchema>;

export const listFlagsQuerySchema = z.object({
  key: z.string().optional(),
});
