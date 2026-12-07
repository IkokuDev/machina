"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type CheckInItemInput } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";
import { RoleCommandShell } from "@/components/RoleCommandShell";
import {
  clearDraft,
  enqueueCheckIn,
  flushQueue,
  isOnline,
  loadDraft,
  loadQueue,
  onConnectivityChange,
  saveDraft,
  type FlushOutcome,
  type QueuedCheckIn,
} from "@/lib/offline";

/**
 * Low-bandwidth daily check-in (Workstream J). The operator opens this from a
 * link (`/checkin?booking=<id>`) — the deep-link pattern the ops board and the
 * SMS/WhatsApp pings already use — captures the day, and the record is queued
 * locally first. When the device is offline the queue simply waits; on
 * reconnect it is replayed through the idempotent sync endpoint.
 */

type Status = "ACTIVE_WORK" | "CLIENT_STANDBY" | "MACHINE_BREAKDOWN";

const STATUS_LABELS: Record<Status, string> = {
  ACTIVE_WORK: "Active work",
  CLIENT_STANDBY: "Client standby",
  MACHINE_BREAKDOWN: "Machine breakdown",
};

interface FormState {
  occurredOn: string;
  status: Status;
  hoursWorked: string;
  hourMeterReading: string;
  note: string;
  notes: string;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function emptyForm(): FormState {
  return { occurredOn: todayIso(), status: "ACTIVE_WORK", hoursWorked: "8", hourMeterReading: "", note: "", notes: "" };
}

function formToPayload(form: FormState): CheckInItemInput {
  const note = form.note.trim() || null;
  return {
    occurredOn: form.occurredOn,
    status: form.status,
    hoursWorked: form.hoursWorked === "" ? null : Number(form.hoursWorked),
    hourMeterReading: form.hourMeterReading === "" ? null : Number(form.hourMeterReading),
    standbyReason: form.status === "CLIENT_STANDBY" ? note : null,
    breakdownNote: form.status === "MACHINE_BREAKDOWN" ? note : null,
    notes: form.notes.trim() || null,
    clientSubmittedAt: new Date().toISOString(),
  };
}

export default function CheckInPage() {
  const router = useRouter();
  const [bookingId, setBookingId] = useState("");
  const [manualId, setManualId] = useState("");
  const [bookingRef, setBookingRef] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [online, setOnline] = useState(true);
  const [queue, setQueue] = useState<QueuedCheckIn[]>([]);
  const [outcome, setOutcome] = useState<FlushOutcome | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<{ occurredOn: string; status: string }[]>([]);
  const touched = useRef(false);

  const refreshQueue = useCallback(() => setQueue(loadQueue()), []);

  const flush = useCallback(async () => {
    const result = await flushQueue();
    setOutcome(result);
    refreshQueue();
    return result;
  }, [refreshQueue]);

  // Any edit is user intent: mark the draft dirty so it is persisted.
  function patch(next: Partial<FormState>) {
    touched.current = true;
    setForm((prev) => ({ ...prev, ...next }));
  }

  const reloadRecent = useCallback(
    async (id: string) => {
      const view = await api.getBooking(id).catch(() => null);
      if (view) setRecent(view.checkIns.map((c) => ({ occurredOn: c.occurredOn, status: c.status })));
    },
    [],
  );

  // Initial load: resolve the booking from the URL, restore any local draft, and
  // start listening for connectivity changes.
  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    const id = new URLSearchParams(window.location.search).get("booking") ?? "";
    setBookingId(id);
    setManualId(id);
    setOnline(isOnline());
    refreshQueue();

    const draft = id ? loadDraft(id) : null;
    if (draft) {
      setForm({
        occurredOn: draft.occurredOn,
        status: (draft.status as Status) ?? "ACTIVE_WORK",
        hoursWorked: draft.hoursWorked === null || draft.hoursWorked === undefined ? "" : String(draft.hoursWorked),
        hourMeterReading:
          draft.hourMeterReading === null || draft.hourMeterReading === undefined ? "" : String(draft.hourMeterReading),
        note: draft.breakdownNote ?? draft.standbyReason ?? "",
        notes: draft.notes ?? "",
      });
    }

    const unsubscribe = onConnectivityChange((isUp) => {
      setOnline(isUp);
      if (isUp) void flush();
    });
    return unsubscribe;
  }, [router, flush, refreshQueue]);

  // Load the booking header once an id is chosen.
  useEffect(() => {
    if (!bookingId) return;
    void (async () => {
      try {
        const view = await api.getBooking(bookingId);
        setBookingRef(view.reference);
        setRecent(view.checkIns.map((c) => ({ occurredOn: c.occurredOn, status: c.status })));
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          clearTokens();
          router.replace("/login");
          return;
        }
        setBookingRef(null);
      }
    })();
  }, [bookingId, router]);

  // Persist the draft on every edit so a flat battery or a crash loses nothing.
  useEffect(() => {
    if (!touched.current || !bookingId) return;
    saveDraft(bookingId, formToPayload(form));
  }, [form, bookingId]);

  const noteRequired = form.status !== "ACTIVE_WORK";
  const noteLabel =
    form.status === "MACHINE_BREAKDOWN"
      ? "Breakdown description"
      : form.status === "CLIENT_STANDBY"
        ? "Standby reason"
        : "Note";
  const noteMissing = noteRequired && form.note.trim().length === 0;
  const queuedForBooking = queue.filter((q) => q.bookingId === bookingId).length;

  async function submit() {
    setMessage(null);
    setError(null);
    if (!bookingId) {
      setError("Open this page from a booking link (…/checkin?booking=<id>).");
      return;
    }
    if (noteMissing) {
      setError(form.status === "MACHINE_BREAKDOWN" ? "Describe the breakdown." : "Add a standby reason.");
      return;
    }

    setBusy(true);
    try {
      enqueueCheckIn(bookingId, formToPayload(form));
      refreshQueue();

      const result = await flush();
      if (result.failed.length > 0) {
        setMessage("Saved on this device — it will sync automatically when you are back online.");
      } else if (result.rejected.length > 0) {
        setError(`The server rejected the check-in: ${result.rejected[0]?.reason ?? "invalid data"}`);
      } else {
        setMessage("Check-in synced.");
        touched.current = false;
        clearDraft(bookingId);
        setForm(emptyForm());
        await reloadRecent(bookingId);
      }
    } catch (e) {
      // A thrown error here is a transport problem; the record is safely queued.
      setMessage("Saved on this device — it will sync automatically when you are back online.");
      if (!(e instanceof ApiError)) setError(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <RoleCommandShell>
      <div className="brand">
        <h1>Daily check-in</h1>
        <span>works offline · syncs on reconnect</span>
      </div>
      <p className="muted">
        <Link href="/dashboard">← Dashboard</Link>
      </p>

      <div className="card">
        <div className="row">
          <span className="k">Connection</span>
          <span className={online ? "" : "error"}>{online ? "Online" : "Offline — records are queued"}</span>
        </div>
        <div className="row">
          <span className="k">Queued on this device</span>
          <span>
            {queue.length}
            {queuedForBooking > 0 ? ` (${queuedForBooking} for this booking)` : ""}
          </span>
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button disabled={busy || queue.length === 0} onClick={() => void flush()}>
            Sync now
          </button>
        </div>
        {outcome && (outcome.synced > 0 || outcome.failed.length > 0) ? (
          <p className="muted" style={{ marginTop: 8 }}>
            Last sync: {outcome.synced} sent
            {outcome.failed.length > 0 ? `, ${outcome.failed.length} booking(s) still failing` : ""}
            {outcome.rejected.length > 0 ? `, ${outcome.rejected.length} rejected` : ""}
          </p>
        ) : null}
        <div className="row" style={{ marginTop: 8 }}>
          <span className="k">Booking</span>
          <input placeholder="Booking id" value={manualId} onChange={(e) => setManualId(e.target.value.trim())} />
          <button
            className="ghost"
            style={{ width: "auto", margin: 0, padding: "4px 10px" }}
            disabled={!manualId || manualId === bookingId}
            onClick={() => {
              touched.current = false;
              setBookingId(manualId);
              setBookingRef(null);
              setRecent([]);
              setMessage(null);
              setError(null);
              setForm(emptyForm());
            }}
          >
            Open
          </button>
        </div>
      </div>

      {error ? (
        <div className="card">
          <div className="error">{error}</div>
        </div>
      ) : null}
      {message ? (
        <div className="card">
          <div className="muted">{message}</div>
        </div>
      ) : null}

      {bookingId ? (
        <div className="card">
          <h2>Check-in{bookingRef ? ` · ${bookingRef}` : ""}</h2>

          <div className="row">
            <span className="k">Date</span>
            <input type="date" value={form.occurredOn} onChange={(e) => patch({ occurredOn: e.target.value })} />
          </div>

          <div className="row">
            <span className="k">Status</span>
            <select value={form.status} onChange={(e) => patch({ status: e.target.value as Status })}>
              {(Object.keys(STATUS_LABELS) as Status[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>

          <div className="row">
            <span className="k">Hours worked</span>
            <input
              type="number"
              min="0"
              max="24"
              step="0.5"
              value={form.hoursWorked}
              onChange={(e) => patch({ hoursWorked: e.target.value })}
            />
          </div>

          <div className="row">
            <span className="k">Hour meter</span>
            <input
              type="number"
              min="0"
              step="0.1"
              placeholder="optional"
              value={form.hourMeterReading}
              onChange={(e) => patch({ hourMeterReading: e.target.value })}
            />
          </div>

          <div className="row">
            <span className="k">{noteLabel}</span>
            <input
              placeholder={noteRequired ? "required" : "optional"}
              value={form.note}
              onChange={(e) => patch({ note: e.target.value })}
            />
          </div>

          <div className="row">
            <span className="k">Notes</span>
            <input value={form.notes} onChange={(e) => patch({ notes: e.target.value })} />
          </div>

          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <button disabled={busy} onClick={() => void submit()}>
              {busy ? "Saving…" : "Save check-in"}
            </button>
            <button
              className="ghost"
              disabled={busy}
              onClick={() => {
                touched.current = false;
                clearDraft(bookingId);
                setForm(emptyForm());
                setMessage(null);
                setError(null);
              }}
            >
              Clear
            </button>
          </div>
          <p className="muted" style={{ marginTop: 8 }}>
            The draft is saved on this device as you type, so nothing is lost if you lose signal or battery.
          </p>
        </div>
      ) : (
        <div className="card">
          <h2>No booking selected</h2>
          <p className="muted">
            Open this page from a booking link, e.g. <code>/checkin?booking=&lt;booking-id&gt;</code>, or paste a booking id
            above.
          </p>
        </div>
      )}

      {recent.length > 0 ? (
        <div className="card">
          <h2>Logged check-ins</h2>
          {recent.map((c, i) => (
            <div className="row" key={`${c.occurredOn}-${i}`}>
              <span className="k">{String(c.occurredOn).slice(0, 10)}</span>
              <StatusBadge status={c.status} category="checkin" />
            </div>
          ))}
        </div>
      ) : null}
    </RoleCommandShell>
  );
}
