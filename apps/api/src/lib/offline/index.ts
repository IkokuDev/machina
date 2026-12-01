/**
 * Offline / low-bandwidth check-in support (Workstream J).
 *
 * A device that has been out of coverage holds a queue of check-ins and flushes
 * them when it reconnects. The whole job here is to reason, deterministically
 * and with no I/O, about that batch before a single row is written:
 *
 *   - normalise what the device sent (catch junk before it becomes a row),
 *   - collapse duplicates *within* the batch (an exact client-id replay, or two
 *     edits of the same day),
 *   - decide whether a late-arriving record needs a human glance.
 *
 * Keeping this pure is what lets the sync service stay a thin, idempotent loop
 * and what makes the hard part — replay safety — unit-testable on its own.
 */

export const CHECK_IN_STATUSES = ["ACTIVE_WORK", "CLIENT_STANDBY", "MACHINE_BREAKDOWN"] as const;
export type CheckInStatus = (typeof CHECK_IN_STATUSES)[number];

/** A check-in as it arrives from the device: everything is a maybe-typed wire value. */
export interface RawCheckInItem {
  clientGeneratedId?: string | null;
  occurredOn?: string | Date | null;
  status?: string | null;
  hoursWorked?: number | string | null;
  hourMeterReading?: number | string | null;
  standbyReason?: string | null;
  breakdownNote?: string | null;
  notes?: string | null;
  photoAssetId?: string | null;
  clientSubmittedAt?: string | Date | null;
}

/** A check-in after validation: types are settled and strings are trimmed. */
export interface NormalizedCheckIn {
  clientGeneratedId: string | null;
  /** UTC midnight of the day the record belongs to. */
  occurredOn: Date;
  status: CheckInStatus;
  hoursWorked: number;
  hourMeterReading: number | null;
  standbyReason: string | null;
  breakdownNote: string | null;
  notes: string | null;
  photoAssetId: string | null;
  clientSubmittedAt: Date | null;
}

export type NormalizeResult =
  | { ok: true; value: NormalizedCheckIn }
  | { ok: false; reason: string };

export interface BatchPlan {
  /** Items to apply, one per day, in no particular order. `index` is the origin. */
  accepted: { index: number; item: NormalizedCheckIn }[];
  /** Indices dropped because an identical `clientGeneratedId` appeared earlier. */
  duplicates: number[];
  /** Indices dropped because a later item in the same batch covered the same day. */
  merged: number[];
}

/** Truncate any date to UTC midnight so `(booking, day)` stays a stable key. */
export function utcDay(value: string | Date): Date {
  const d = value instanceof Date ? value : new Date(value);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function toDate(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function trimmed(value: string | null | undefined): string | null {
  const t = (value ?? "").trim();
  return t.length > 0 ? t : null;
}

/**
 * Validate and coerce one wire item. Mirrors the online check-in contract so a
 * replayed sync and a live submit accept exactly the same records.
 */
export function normalizeCheckIn(raw: RawCheckInItem): NormalizeResult {
  const occurredOn = toDate(raw.occurredOn);
  if (!occurredOn) return { ok: false, reason: "occurredOn is not a valid date" };

  if (!CHECK_IN_STATUSES.includes(raw.status as CheckInStatus)) {
    return { ok: false, reason: `unknown status: ${raw.status}` };
  }
  const status = raw.status as CheckInStatus;

  const hours = raw.hoursWorked === null || raw.hoursWorked === undefined ? 0 : Number(raw.hoursWorked);
  if (!Number.isFinite(hours) || hours < 0 || hours > 24) {
    return { ok: false, reason: "hoursWorked must be a number between 0 and 24" };
  }

  const meter =
    raw.hourMeterReading === null || raw.hourMeterReading === undefined ? null : Number(raw.hourMeterReading);
  if (meter !== null && (!Number.isFinite(meter) || meter < 0)) {
    return { ok: false, reason: "hourMeterReading must be a non-negative number" };
  }

  if (status === "MACHINE_BREAKDOWN" && !trimmed(raw.breakdownNote)) {
    return { ok: false, reason: "a breakdown check-in requires a breakdownNote" };
  }

  return {
    ok: true,
    value: {
      clientGeneratedId: trimmed(raw.clientGeneratedId),
      occurredOn: utcDay(occurredOn),
      status,
      hoursWorked: hours,
      hourMeterReading: meter,
      standbyReason: trimmed(raw.standbyReason),
      breakdownNote: trimmed(raw.breakdownNote),
      notes: trimmed(raw.notes),
      photoAssetId: trimmed(raw.photoAssetId),
      clientSubmittedAt: toDate(raw.clientSubmittedAt),
    },
  };
}

/**
 * Collapse a batch of already-normalised items.
 *
 * Two rules, applied in order:
 *   1. an exact `clientGeneratedId` replay inside the batch is dropped;
 *   2. two items for the same day conflict — the later device capture wins,
 *      ties broken by batch order (last one wins, matching the server upsert).
 */
export function planBatch(items: NormalizedCheckIn[]): BatchPlan {
  const accepted: { index: number; item: NormalizedCheckIn }[] = [];
  const byDay = new Map<number, number>(); // day -> position in `accepted`
  const seenClientIds = new Set<string>();
  const duplicates: number[] = [];
  const merged: number[] = [];

  items.forEach((item, index) => {
    if (item.clientGeneratedId) {
      if (seenClientIds.has(item.clientGeneratedId)) {
        duplicates.push(index);
        return;
      }
      seenClientIds.add(item.clientGeneratedId);
    }

    const day = item.occurredOn.getTime();
    const existingPos = byDay.get(day);
    if (existingPos === undefined) {
      byDay.set(day, accepted.length);
      accepted.push({ index, item });
      return;
    }

    const existing = accepted[existingPos]!;
    const existingAt = existing.item.clientSubmittedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
    const incomingAt = item.clientSubmittedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
    if (incomingAt >= existingAt) {
      merged.push(existing.index);
      accepted[existingPos] = { index, item };
    } else {
      merged.push(index);
    }
  });

  return { accepted, duplicates, merged };
}

/**
 * A synced record is "late" when it reached the server well after the device
 * captured it — a sign the site lost coverage, which the pilot wants reviewed.
 * Records captured online (no `clientSubmittedAt`) are never late.
 */
export function isLateSync(
  clientSubmittedAt: Date | null,
  receivedAt: Date,
  thresholdMs: number,
): boolean {
  if (!clientSubmittedAt) return false;
  return receivedAt.getTime() - clientSubmittedAt.getTime() > thresholdMs;
}
