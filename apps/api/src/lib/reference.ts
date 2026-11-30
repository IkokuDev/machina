import { randomBytes } from "node:crypto";

/** Human-quotable booking reference, e.g. ABJ-8F3K2Q. */
export function bookingReference(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  const bytes = randomBytes(6);
  for (let i = 0; i < 6; i += 1) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return `ABJ-${out}`;
}

/** Sequential-looking invoice number scoped by year, e.g. INV-2026-000123. */
export function invoiceNumber(sequence: number, year = new Date().getFullYear()): string {
  return `INV-${year}-${String(sequence).padStart(6, "0")}`;
}

/** Opaque token for secure, unguessable confirmation links. */
export function secureToken(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}
