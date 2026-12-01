import { z } from "zod";

/**
 * Request schemas for the controlled-pilot surface (Workstream K). `null` on an
 * optional control means "clear/explicitly off" (e.g. cap null = unlimited);
 * omitting the field leaves the current value unchanged.
 */
export const updatePilotConfigSchema = z.object({
  concurrentBookingCap: z.number().int().nonnegative().max(1000).nullable().optional(),
  requireVerifiedSupplier: z.boolean().optional(),
  pdiRequiredAboveMinor: z.number().int().nonnegative().nullable().optional(),
  reason: z.string().max(500).optional(),
});
export type UpdatePilotConfigInput = z.infer<typeof updatePilotConfigSchema>;

export const recordDebriefSchema = z.object({
  bookingId: z.string().min(1),
  partyType: z.enum(["CUSTOMER", "SUPPLIER"]),
  rating: z.number().int().min(1).max(5),
  wouldRecommend: z.boolean().optional(),
  notes: z.string().max(2000).optional(),
});
export type RecordDebriefInput = z.infer<typeof recordDebriefSchema>;

export const recordInterventionSchema = z.object({
  bookingId: z.string().min(1).optional(),
  kind: z
    .string()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/, "kind must be lower-case words separated by underscores"),
  summary: z.string().min(3).max(500),
  detail: z.string().max(2000).optional(),
});
export type RecordInterventionInput = z.infer<typeof recordInterventionSchema>;
