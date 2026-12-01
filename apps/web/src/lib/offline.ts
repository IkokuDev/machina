import { api, type CheckInItemInput } from "./api";

/**
 * Client-side offline queue for daily check-ins (Workstream J).
 *
 * A site with no coverage is the normal case in the field, not the exception.
 * This module keeps a durable queue of check-ins the device has captured but not
 * yet delivered, plus the draft the operator is currently typing, in
 * `localStorage`. On reconnect the queue is replayed through the idempotent sync
 * endpoint, so a flaky connection that delivers part of a batch twice can never
 * double-log a day.
 *
 * The queue is the client half of the contract; the server half is
 * `POST /v1/bookings/:id/check-ins/sync` (see `docs/operations/offline-and-sms.md`).
 */

const QUEUE_KEY = "abuja.checkin.queue";
const DRAFT_PREFIX = "abuja.checkin.draft.";

export interface QueuedCheckIn {
  /** Equals the payload's `clientGeneratedId`, so a re-enqueue replaces the item. */
  id: string;
  bookingId: string;
  payload: CheckInItemInput;
  enqueuedAt: string;
  attempts: number;
  lastError?: string;
}

export interface RejectedCheckIn {
  bookingId: string;
  occurredOn: string;
  reason?: string;
}

export interface FlushOutcome {
  attempted: number;
  synced: number;
  rejected: RejectedCheckIn[];
  failed: { bookingId: string; error: string }[];
}

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Storage disabled or full: the in-memory mirror still serves this session. */
  }
}

function newClientId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  return `ci_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

let memoryQueue: QueuedCheckIn[] = [];
let hydrated = false;

function hydrate(): void {
  if (hydrated) return;
  memoryQueue = read<QueuedCheckIn[]>(QUEUE_KEY, []);
  hydrated = true;
}

function persist(): void {
  write(QUEUE_KEY, memoryQueue);
}

export function loadQueue(): QueuedCheckIn[] {
  hydrate();
  return [...memoryQueue];
}

export function queueLength(): number {
  hydrate();
  return memoryQueue.length;
}

/** Add a check-in to the durable queue. Re-enqueuing the same id replaces it. */
export function enqueueCheckIn(bookingId: string, payload: CheckInItemInput): QueuedCheckIn {
  hydrate();
  const id = payload.clientGeneratedId ?? newClientId();
  const item: QueuedCheckIn = {
    id,
    bookingId,
    payload: { ...payload, clientGeneratedId: id },
    enqueuedAt: new Date().toISOString(),
    attempts: 0,
  };
  memoryQueue = memoryQueue.filter((q) => q.id !== id);
  memoryQueue.push(item);
  persist();
  return item;
}

/**
 * Replay the whole queue. Items the server gave a verdict on are dropped from the
 * queue; items that failed at the transport level stay and are retried later.
 */
export async function flushQueue(): Promise<FlushOutcome> {
  hydrate();
  const outcome: FlushOutcome = { attempted: memoryQueue.length, synced: 0, rejected: [], failed: [] };
  if (memoryQueue.length === 0) return outcome;

  const byBooking = new Map<string, QueuedCheckIn[]>();
  for (const item of memoryQueue) {
    const list = byBooking.get(item.bookingId) ?? [];
    list.push(item);
    byBooking.set(item.bookingId, list);
  }

  const settled = new Set<string>();

  for (const [bookingId, items] of byBooking) {
    try {
      const result = await api.syncCheckIns(bookingId, items.map((i) => i.payload), "SYNC");
      for (const row of result.results) {
        const item = items[row.index];
        if (item) settled.add(item.id);
        if (row.outcome === "rejected") {
          outcome.rejected.push({ bookingId, occurredOn: row.occurredOn, reason: row.reason });
        } else {
          outcome.synced += 1;
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      outcome.failed.push({ bookingId, error: message });
      for (const item of items) {
        item.attempts += 1;
        item.lastError = message;
      }
    }
  }

  if (settled.size > 0) {
    memoryQueue = memoryQueue.filter((i) => !settled.has(i.id));
  }
  persist();
  return outcome;
}

// --- Draft persistence ------------------------------------------------------

export interface CheckInDraft extends CheckInItemInput {
  savedAt: string;
}

export function saveDraft(bookingId: string, draft: CheckInItemInput): void {
  write(`${DRAFT_PREFIX}${bookingId}`, { ...draft, savedAt: new Date().toISOString() });
}

export function loadDraft(bookingId: string): CheckInDraft | null {
  return read<CheckInDraft | null>(`${DRAFT_PREFIX}${bookingId}`, null);
}

export function clearDraft(bookingId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(`${DRAFT_PREFIX}${bookingId}`);
  } catch {
    /* ignore */
  }
}

// --- Connectivity -----------------------------------------------------------

export function isOnline(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

/** Subscribe to browser online/offline transitions; returns an unsubscribe fn. */
export function onConnectivityChange(cb: (online: boolean) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const goOnline = () => cb(true);
  const goOffline = () => cb(false);
  window.addEventListener("online", goOnline);
  window.addEventListener("offline", goOffline);
  return () => {
    window.removeEventListener("online", goOnline);
    window.removeEventListener("offline", goOffline);
  };
}
