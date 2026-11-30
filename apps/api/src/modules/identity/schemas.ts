import { z } from "zod";

export const requestOtpSchema = z.object({
  phone: z.string().min(7).max(20),
});

export const verifyOtpSchema = z.object({
  phone: z.string().min(7).max(20),
  code: z.string().min(4).max(8),
  fullName: z.string().min(2).max(120).optional(),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

export type RequestOtpInput = z.infer<typeof requestOtpSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
