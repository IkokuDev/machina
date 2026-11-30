import { randomUUID, randomInt } from "node:crypto";

/** Opaque, URL-safe identifier used for app-level keys (idempotency, holds, etc.). */
export function newId(prefix?: string): string {
  const id = randomUUID();
  return prefix ? `${prefix}_${id.replace(/-/g, "")}` : id;
}

/** Cryptographically-random numeric OTP of a given length (defaults to 6 digits). */
export function newOtp(length = 6): string {
  let out = "";
  for (let i = 0; i < length; i += 1) out += String(randomInt(0, 10));
  return out;
}
