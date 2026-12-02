import { z } from "zod";

/** Booking orchestration contracts (brief §5.3, §5.4, §5.6). */

export const createBookingSchema = z.object({
  quoteId: z.string().min(1),
  idempotencyKey: z.string().min(4).max(120).optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export const participantDecisionSchema = z.object({
  decision: z.enum(["CONFIRM", "DECLINE", "CALLBACK"]),
  reason: z.string().max(500).optional(),
});

export const cancelBookingSchema = z.object({
  reason: z.string().min(3).max(500),
});

export const overrideBookingSchema = z.object({
  toStatus: z.enum([
    "PENDING_CONFIRMATION",
    "AWAITING_PAYMENT",
    "PAID",
    "PDI_PENDING",
    "DISPATCH_READY",
    "IN_TRANSIT",
    "DELIVERED",
    "ACTIVE",
    "COMPLETION_PENDING",
    "COMPLETED",
    "CANCELLED",
    "REFUNDED",
  ]),
  reason: z.string().min(3).max(500),
});

export const createPaymentIntentSchema = z.object({
  email: z.string().email().optional(),
  callbackUrl: z.string().url().optional(),
});

export const pdiRequestSchema = z.object({
  technicianProfileId: z.string().min(1).optional(),
  scheduledAt: z.coerce.date().optional(),
});

export const pdiSubmitSchema = z.object({
  summary: z.string().max(2000).optional(),
  items: z
    .array(
      z.object({
        code: z.string().min(1).max(80),
        label: z.string().min(1).max(200),
        passed: z.boolean(),
        note: z.string().max(500).optional(),
        assetId: z.string().optional(),
      }),
    )
    .min(1),
});

export const pdiWaiveSchema = z.object({
  reason: z.string().min(5).max(1000),
});

export const milestoneCompleteSchema = z.object({
  notes: z.string().max(1000).optional(),
  evidence: z.record(z.string(), z.unknown()).optional(),
  occurredAt: z.coerce.date().optional(),
});

export const dailyCheckInSchema = z.object({
  occurredOn: z.coerce.date(),
  status: z.enum(["ACTIVE_WORK", "CLIENT_STANDBY", "MACHINE_BREAKDOWN"]),
  hoursWorked: z.union([z.string(), z.number()]).transform((v) => Number(v)).optional(),
  hourMeterReading: z.union([z.string(), z.number()]).transform((v) => Number(v)).nullable().optional(),
  standbyReason: z.string().max(500).optional(),
  breakdownNote: z.string().max(500).optional(),
  notes: z.string().max(1000).optional(),
  photoAssetId: z.string().optional(),
  clientGeneratedId: z.string().max(120).optional(),
});

/**
 * Offline sync batch (Workstream J). Deliberately loose: a single bad item must
 * be reported back per-item, never fail the whole batch with a 422. The strict
 * per-item rules live in `lib/offline` so the online and offline paths agree.
 */
export const checkInSyncItemSchema = z
  .object({
    clientGeneratedId: z.string().max(120).nullish(),
    occurredOn: z.union([z.string(), z.date()]).nullish(),
    status: z.string().max(40).nullish(),
    hoursWorked: z.union([z.string(), z.number()]).nullish(),
    hourMeterReading: z.union([z.string(), z.number()]).nullish(),
    standbyReason: z.string().max(500).nullish(),
    breakdownNote: z.string().max(500).nullish(),
    notes: z.string().max(1000).nullish(),
    photoAssetId: z.string().nullish(),
    clientSubmittedAt: z.union([z.string(), z.date()]).nullish(),
  })
  .passthrough();

export const syncCheckInsSchema = z.object({
  items: z.array(checkInSyncItemSchema).min(1).max(60),
  sourceChannel: z.string().max(40).optional(),
});

export const breakdownSchema = z.object({
  occurredAt: z.coerce.date(),
  category: z.string().max(80).optional(),
  description: z.string().min(3).max(2000),
  evidence: z.record(z.string(), z.unknown()).optional(),
});

export const resolveBreakdownSchema = z.object({
  resolution: z.string().min(3).max(2000),
  downtimeHours: z.union([z.string(), z.number()]).transform((v) => Number(v)).optional(),
});

export const disputeSchema = z.object({
  category: z.string().min(1).max(80),
  description: z.string().min(3).max(2000),
});

export const resolveDisputeSchema = z.object({
  status: z.enum(["UNDER_REVIEW", "RESOLVED", "REJECTED", "ESCALATED"]),
  resolution: z.string().max(2000).optional(),
});

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
