/**
 * SMS fallback grammar for a daily check-in (Workstream J).
 *
 * When a site has no data connectivity at all, an operator can still text a
 * check-in in from a feature phone. The grammar is deliberately tiny and
 * position-fixed so it survives predictive text and short codes:
 *
 *   CI <REF> <YYYY-MM-DD> <ACTIVE|STANDBY|BREAKDOWN> [HOURS] [METER] [note…]
 *
 * Examples:
 *   CI ABJ-8F3K2Q 2026-12-01 ACTIVE 8 1234.5
 *   CI ABJ-8F3K2Q 2026-12-01 STANDBY 0
 *   CI ABJ-8F3K2Q 2026-12-01 BREAKDOWN - hydraulic leak on the boom
 *
 * Anything after the optional numeric fields is kept as the breakdown/standby
 * note. Pure and I/O-free so it is exhaustively unit-testable.
 */

import { utcDay, type CheckInStatus } from "./index.js";

const STATUS_TOKENS: Record<string, CheckInStatus> = {
  ACTIVE: "ACTIVE_WORK",
  WORK: "ACTIVE_WORK",
  STANDBY: "CLIENT_STANDBY",
  BREAKDOWN: "MACHINE_BREAKDOWN",
};

export interface ParsedCheckInSms {
  bookingReference: string;
  occurredOn: Date;
  status: CheckInStatus;
  hoursWorked: number;
  hourMeterReading: number | null;
  note: string | null;
}

export type SmsParseResult = { ok: true; value: ParsedCheckInSms } | { ok: false; reason: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NUMBER_RE = /^\d+(?:\.\d+)?$/;

function isNumeric(token: string | undefined): boolean {
  return token !== undefined && NUMBER_RE.test(token);
}

export function parseCheckInSms(body: string): SmsParseResult {
  const tokens = body.trim().split(/\s+/).filter((t) => t.length > 0);
  if (tokens.length < 4) {
    return { ok: false, reason: "expected: CI <reference> <YYYY-MM-DD> <ACTIVE|STANDBY|BREAKDOWN> [hours] [meter]" };
  }

  const [keyword, reference, dateToken, statusToken, ...rest] = tokens;
  if (keyword!.toUpperCase() !== "CI") return { ok: false, reason: "message must start with 'CI'" };
  if (!/^[A-Z]{2,4}-[A-Z0-9]{3,10}$/i.test(reference!)) {
    return { ok: false, reason: `'${reference}' is not a valid booking reference` };
  }
  if (!DATE_RE.test(dateToken!) || Number.isNaN(new Date(dateToken!).getTime())) {
    return { ok: false, reason: `'${dateToken}' is not a valid YYYY-MM-DD date` };
  }

  const status = STATUS_TOKENS[statusToken!.toUpperCase()];
  if (!status) return { ok: false, reason: `unknown status '${statusToken}' (use ACTIVE, STANDBY or BREAKDOWN)` };

  // Two optional leading numbers, then free text.
  const numbers: number[] = [];
  const words: string[] = [];
  let numericPhase = true;
  for (const token of rest) {
    if (numericPhase && isNumeric(token)) {
      numbers.push(Number(token));
    } else {
      numericPhase = false;
      words.push(token);
    }
  }

  const hoursWorked = numbers[0] ?? 0;
  if (hoursWorked < 0 || hoursWorked > 24) return { ok: false, reason: "hours must be between 0 and 24" };
  const hourMeterReading = numbers[1] ?? null;
  const note = words.length > 0 ? words.join(" ") : null;

  if (status === "MACHINE_BREAKDOWN" && !note) {
    return { ok: false, reason: "a BREAKDOWN report needs a short description" };
  }

  return {
    ok: true,
    value: {
      bookingReference: reference!.toUpperCase(),
      occurredOn: utcDay(dateToken!),
      status,
      hoursWorked,
      hourMeterReading,
      note,
    },
  };
}
