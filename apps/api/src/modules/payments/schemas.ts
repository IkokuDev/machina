import { z } from "zod";

/** Payments, escrow, payouts and refunds contracts (brief §5.5, §5.7). */

export const createPaymentIntentSchema = z.object({
  email: z.string().email().optional(),
  callbackUrl: z.string().url().optional(),
});

export const releasePayoutSchema = z.object({
  reason: z.string().min(3).max(500).optional(),
});

/** Second-approver sign-off for a payout release or refund (Workstream F). */
export const approveFinanceSchema = z.object({
  note: z.string().max(500).optional(),
});

export const createRefundSchema = z.object({
  amountMinor: z
    .union([z.string().regex(/^\d+$/), z.number().int().nonnegative()])
    .transform((v) => BigInt(v)),
  reason: z.string().min(3).max(500),
});
