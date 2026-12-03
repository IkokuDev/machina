import { z } from "zod";

export const requestOtpSchema = z.object({
  phone: z.string().min(7).max(20),
});

/**
 * Registration intent, captured at account creation so a contractor, a machinery
 * owner, an operator and a PDI technician each land on the right path instead of
 * an ambiguous customer dashboard (UX correction §2; pilot hardening Part 2 §3).
 */
export const SIGNUP_INTENTS = ["CUSTOMER", "SUPPLIER", "OPERATOR", "PDI_TECHNICIAN"] as const;
export type SignupIntent = (typeof SIGNUP_INTENTS)[number];

export const verifyOtpSchema = z.object({
  phone: z.string().min(7).max(20),
  code: z.string().min(4).max(8),
  fullName: z.string().min(2).max(120).optional(),
  email: z.string().email().max(200).optional(),
  // Only used the first time a phone number verifies (i.e. on registration).
  intent: z.enum(SIGNUP_INTENTS).optional(),
  companyName: z.string().min(2).max(160).optional(),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

export type RequestOtpInput = z.infer<typeof requestOtpSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
