"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  api,
  ApiError,
  clearTokens,
  getAccessToken,
  type BookingSummary,
  type BookingView,
} from "@/lib/api";

function naira(minor: string | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

type Ops = Awaited<ReturnType<typeof api.bookingOperations>>;
type Payouts = Awaited<ReturnType<typeof api.bookingPayouts>>["items"];

export default function OpsPage() {
  const router = useRouter();
  const [dashboard, setDashboard] = useState<Awaited<ReturnType<typeof api.adminDashboard>> | null>(null);
  const [bookings, setBookings] = useState<BookingSummary[]>([]);
  const [selected, setSelected] = useState<BookingView | null>(null);
  const [ops, setOps] = useState<Ops | null>(null);
  const [payouts, setPayouts] = useState<Payouts>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const refreshList = useCallback(async () => {
    const [dash, list] = await Promise.all([api.adminDashboard(), api.bookings()]);
    setDashboard(dash);
    setBookings(list.items);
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
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          clearTokens();
          router.replace("/login");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load the ops board");
      } finally {
        setLoading(false);
      }
    })();
  }, [router, refreshList]);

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

  const nextPending = ops?.milestones.find((m) => m.status === "PENDING") ?? null;

  if (loading) {
    return <main className="shell"><p className="muted">Loading…</p></main>;
  }

  return (
    <main className="shell">
      <div className="brand">
        <h1>Operations board</h1>
        <span>fulfilment · finance · risk</span>
      </div>
      <p className="muted"><Link href="/dashboard">← Back to dashboard</Link></p>

      {error ? <div className="card"><div className="error">{error}</div></div> : null}

      {dashboard ? (
        <div className="card">
          <h2>Dashboard</h2>
          <div className="row"><span className="k">Bookings</span><span>{dashboard.fulfilment.totalBookings}</span></div>
          <div className="row"><span className="k">Completion rate</span><span>{dashboard.fulfilment.completionRatePct}%</span></div>
          <div className="row"><span className="k">GMV</span><span>{naira(dashboard.finance.gmvMinor)}</span></div>
          <div className="row"><span className="k">Platform take</span><span>{naira(dashboard.finance.platformTakeMinor)} ({dashboard.finance.netTakeRatePct}%)</span></div>
          <div className="row"><span className="k">Escrow held</span><span>{naira(dashboard.finance.escrow.heldMinor)}</span></div>
          <div className="row"><span className="k">PDI pending</span><span>{dashboard.operations.pdiPending}</span></div>
        </div>
      ) : null}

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
            <span className="k">{b.status} · {naira(b.customerTotalMinor)}</span>
          </div>
        ))}
      </div>

      {selected && ops ? (
        <div className="card">
          <h2>{selected.reference} · {selected.status}</h2>
          <div className="row"><span className="k">Machine</span><span>{selected.machine.title}</span></div>
          <div className="row"><span className="k">Supplier</span><span>{selected.machine.supplier}</span></div>
          <div className="row"><span className="k">Total</span><span>{naira(selected.totals.customerTotalMinor)}</span></div>

          <h2 style={{ marginTop: 16 }}>Confirmations</h2>
          {selected.participants.map((p) => (
            <div className="row" key={p.id}>
              <span className="k">{p.partyType} · {p.displayName}</span>
              <span>
                {p.status}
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
              <span>{m.status}</span>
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
                {p.status}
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
    </main>
  );
}
