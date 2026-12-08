"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  api,
  ApiError,
  clearTokens,
  getAccessToken,
  type AdminControlsSummary,
  type AdminExceptionRow,
  type AdminOverview,
  type BookingSummary,
  type BookingView,
} from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";

/**
 * Admin command centre — home (Workstream D).
 *
 * Exception-first: the top of the page is "what needs a human right now?" with
 * a permission-scoped exception queue, followed by the booking workspace for
 * acting on it. Every exception links straight to the booking or workstation
 * that resolves it.
 */

function naira(minor: string | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

function age(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / (60 * 24))}d`;
}

const SEVERITY_COLOR: Record<string, string> = {
  critical: "var(--color-danger)",
  warning: "var(--color-warning)",
  info: "var(--color-info)",
};

type Ops = Awaited<ReturnType<typeof api.bookingOperations>>;
type Payouts = Awaited<ReturnType<typeof api.bookingPayouts>>["items"];

export default function OpsPage() {
  const router = useRouter();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [controls, setControls] = useState<AdminControlsSummary | null>(null);
  const [exceptions, setExceptions] = useState<AdminExceptionRow[]>([]);
  const [bookings, setBookings] = useState<BookingSummary[]>([]);
  const [selected, setSelected] = useState<BookingView | null>(null);
  const [ops, setOps] = useState<Ops | null>(null);
  const [payouts, setPayouts] = useState<Payouts>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const refreshList = useCallback(async () => {
    const [ov, ex, list, controlsRes] = await Promise.all([
      api.adminOverview(),
      api.adminExceptions({ limit: 25 }),
      api.bookings(),
      api.adminControls().catch(() => null),
    ]);
    setOverview(ov);
    setExceptions(ex.items);
    setBookings(list.items);
    setControls(controlsRes);
  }, []);

  const loadBooking = useCallback(async (id: string) => {
    const [booking, operations, payoutRes] = await Promise.all([
      api.getBooking(id),
      api.bookingOperations(id),
      api.bookingPayouts(id),
    ]);
    setSelected(booking);
    setOps(operations);
    setPayouts(payoutRes.items);
  }, []);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void (async () => {
      try {
        await refreshList();
        // Deep link from an exception row: /ops?booking=<id>.
        const target = new URLSearchParams(window.location.search).get("booking");
        if (target) await loadBooking(target);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          clearTokens();
          router.replace("/login");
          return;
        }
        if (e instanceof ApiError && e.status === 403) {
          setError("You do not have access to the command centre — platform staff only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load the command centre");
      } finally {
        setLoading(false);
      }
    })();
  }, [router, refreshList, loadBooking]);

  async function run(fn: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? `${e.message}${e.code ? ` (${e.code})` : ""}` : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  function openException(row: AdminExceptionRow) {
    if (row.bookingId) {
      void run(() => loadBooking(row.bookingId!));
    } else {
      router.push(row.href);
    }
  }

  const nextPending = ops?.milestones.find((m) => m.status === "PENDING") ?? null;

  if (loading) {
    return <div><p className="muted">Loading…</p></div>;
  }

  return (
    <div>
      <div className="brand">
        <h1>Command centre</h1>
        <span>exceptions · fulfilment · finance · compliance</span>
      </div>
      <p className="muted">
        <Link href="/dashboard">← Dashboard</Link>
        {" · "}
        <Link href="/ops/finance">Finance</Link>
        {" · "}
        <Link href="/ops/compliance">Compliance</Link>
        {" · "}
        <Link href="/ops/technicians">PDI technicians</Link>
        {" · "}
        <Link href="/ops/config">Configuration</Link>
        {" · "}
        <Link href="/ops/jobs">Background jobs</Link>
        {" · "}
        <Link href="/ops/observability">Observability</Link>
        {" · "}
        <Link href="/ops/flags">Feature flags</Link>
        {" · "}
        <Link href="/ops/pilot">Pilot</Link>
        {" · "}
        <Link href="/ops/approvals">Approvals</Link>
        {" · "}
        <Link href="/ops/audit">Audit</Link>
        {" · "}
        <Link href="/ops/finance/ledger">Ledger</Link>
        {" · "}
        <Link href="/ops/finance/reconciliation">Reconciliation</Link>
        {" · "}
        <Link href="/ops/finance/exceptions">Exceptions</Link>
      </p>

      {error ? <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div> : null}

      {controls ? (
        <div className="card">
          <h2>Admin controls</h2>
          {controls.cards.approvals ? (
            <div className="row">
              <span className="k">Pending approvals</span>
              <span>
                {controls.cards.approvals.pending}
                {controls.cards.approvals.ageing > 0
                  ? ` · ${controls.cards.approvals.ageing} ageing beyond ${controls.cards.approvals.ageingBeyondHours}h`
                  : ""}
              </span>
            </div>
          ) : null}
          {controls.cards.payoutsAwaitingApproval !== undefined ? (
            <div className="row"><span className="k">Payouts awaiting approval</span><span>{controls.cards.payoutsAwaitingApproval}</span></div>
          ) : null}
          {controls.cards.refundsAwaitingApproval !== undefined ? (
            <div className="row"><span className="k">Refunds awaiting approval</span><span>{controls.cards.refundsAwaitingApproval}</span></div>
          ) : null}
          {controls.cards.piiAccessEvents ? (
            <div className="row">
              <span className="k">PII access events ({controls.cards.piiAccessEvents.periodDays}d)</span>
              <span>{controls.cards.piiAccessEvents.count}</span>
            </div>
          ) : null}
          {controls.cards.reconciliation ? (
            <>
              <div className="row"><span className="k">Unmatched reconciliation items</span><span>{controls.cards.reconciliation.unmatched}</span></div>
              <div className="row"><span className="k">High-value exceptions</span><span>{controls.cards.reconciliation.highValueExceptions}</span></div>
            </>
          ) : null}
          {controls.cards.suspiciousAlerts ? (
            <div className="row"><span className="k">Suspicious-action alerts (open)</span><span>{controls.cards.suspiciousAlerts.open}</span></div>
          ) : null}
          {controls.cards.suspenseBalanceMinor !== undefined ? (
            <div className="row"><span className="k">Suspense balance</span><span>{naira(controls.cards.suspenseBalanceMinor)}</span></div>
          ) : null}
          {controls.cards.failedProviderEvents ? (
            <div className="row">
              <span className="k">Failed provider events ({controls.cards.failedProviderEvents.periodDays}d)</span>
              <span>{controls.cards.failedProviderEvents.count}</span>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="card">
        <h2>Needs attention{overview ? ` (${overview.total})` : ""}</h2>
        {overview ? (
          <div className="row">
            <span className="pill" style={{ color: SEVERITY_COLOR.critical }}>
              critical: {overview.bySeverity.critical ?? 0}
            </span>
            <span className="pill" style={{ color: SEVERITY_COLOR.warning }}>
              warning: {overview.bySeverity.warning ?? 0}
            </span>
            <span className="pill" style={{ color: SEVERITY_COLOR.info }}>
              info: {overview.bySeverity.info ?? 0}
            </span>
          </div>
        ) : null}

        <h2 style={{ marginTop: 16 }}>Exception queue</h2>
        {exceptions.length === 0 ? <p className="muted">Nothing is waiting — the board is clear.</p> : null}
        {exceptions.map((row) => (
          <div className="row" key={`${row.kind}:${row.entityId}`}>
            <span className="k">
              <span style={{ color: SEVERITY_COLOR[row.severity], fontWeight: 600 }}>{row.severity}</span>
              {" · "}
              {row.title}
              {row.detail ? <span className="muted"> — {row.detail}</span> : null}
            </span>
            <span>
              <span className="muted">{age(row.ageMinutes)} · </span>
              <button
                className="ghost"
                style={{ width: "auto", margin: 0, padding: "4px 8px" }}
                disabled={busy}
                onClick={() => openException(row)}
              >
                Open
              </button>
            </span>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>Bookings</h2>
        {bookings.length === 0 ? <p className="muted">No bookings yet.</p> : null}
        {bookings.map((b) => (
          <div className="row" key={b.id}>
            <button
              className="ghost"
              style={{ width: "auto", margin: 0, padding: "6px 10px" }}
              onClick={() => run(() => loadBooking(b.id))}
              disabled={busy}
            >
              {b.reference}
            </button>
            <span className="k"><StatusBadge status={b.status} category="booking" /> · {naira(b.customerTotalMinor)}</span>
          </div>
        ))}
      </div>

      {selected && ops ? (
        <div className="card">
          <h2>{selected.reference} · <StatusBadge status={selected.status} category="booking" /></h2>
          <div className="row"><span className="k">Machine</span><span>{selected.machine.title}</span></div>
          <div className="row"><span className="k">Supplier</span><span>{selected.machine.supplier}</span></div>
          <div className="row"><span className="k">Total</span><span>{naira(selected.totals.customerTotalMinor)}</span></div>

          <h2 style={{ marginTop: 16 }}>Confirmations</h2>
          {selected.participants.map((p) => (
            <div className="row" key={p.id}>
              <span className="k">{p.partyType} · {p.displayName}</span>
              <span>
                <StatusBadge status={p.status} category="participant" />
                {p.status !== "CONFIRMED" && p.status !== "DECLINED" ? (
                  <button
                    className="ghost"
                    style={{ width: "auto", margin: "0 0 0 8px", padding: "4px 8px" }}
                    disabled={busy}
                    onClick={() => run(async () => { await api.confirmParticipant(selected.id, p.id); await loadBooking(selected.id); })}
                  >
                    Confirm
                  </button>
                ) : null}
              </span>
            </div>
          ))}

          <h2 style={{ marginTop: 16 }}>Dispatch chain</h2>
          {ops.milestones.map((m) => (
            <div className="row" key={m.id}>
              <span className="k">{m.step}</span>
              <span><StatusBadge status={m.status} category="milestone" /></span>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button
              disabled={busy || !nextPending}
              onClick={() => run(async () => { if (nextPending) await api.completeMilestone(selected.id, nextPending.step); await loadBooking(selected.id); })}
            >
              {nextPending ? `Complete ${nextPending.step}` : "All milestones complete"}
            </button>
            <button
              className="ghost"
              disabled={busy}
              onClick={() => run(async () => { await api.schedulePdi(selected.id); await loadBooking(selected.id); })}
            >
              Schedule PDI
            </button>
          </div>

          <h2 style={{ marginTop: 16 }}>Payouts</h2>
          {payouts.length === 0 ? <p className="muted">No payouts raised yet.</p> : null}
          {payouts.map((p) => (
            <div className="row" key={p.id}>
              <span className="k">{p.payeeType} · {naira(p.amountMinor)}</span>
              <span>
                <StatusBadge status={p.status} category="payout" />
                {p.status !== "PAID" ? (
                  <button
                    className="ghost"
                    style={{ width: "auto", margin: "0 0 0 8px", padding: "4px 8px" }}
                    disabled={busy}
                    onClick={() => run(async () => { await api.releasePayout(p.id, "released via ops board"); await loadBooking(selected.id); })}
                  >
                    Release
                  </button>
                ) : null}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
