"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type AdminFinance } from "@/lib/api";

/**
 * Finance workstation (Workstream D / groundwork for F). Money awaiting a human
 * decision — payouts to release, refunds to process — plus the escrow position
 * and any booking whose escrow balance is negative.
 */

function naira(minor: string | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

export default function FinancePage() {
  const router = useRouter();
  const [data, setData] = useState<AdminFinance | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setData(await api.adminFinance());
  }, []);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void (async () => {
      try {
        await load();
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          clearTokens();
          router.replace("/login");
          return;
        }
        if (e instanceof ApiError && e.status === 403) {
          setError("You do not have access to the finance workstation — platform staff only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load the finance workstation");
      } finally {
        setLoading(false);
      }
    })();
  }, [router, load]);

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

  if (loading) {
    return <div><p className="muted">Loading…</p></div>;
  }

  return (
    <div>
      <div className="brand">
        <h1>Finance</h1>
        <span>escrow · payouts · refunds · reconciliation</span>
      </div>
      <p className="muted">
        <Link href="/ops">← Command centre</Link>
      </p>

      {error ? <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div> : null}

      {data ? (
        <>
          <div className="card">
            <h2>Escrow position</h2>
            <div className="row"><span className="k">Credited</span><span>{naira(data.escrow.creditedMinor)}</span></div>
            <div className="row"><span className="k">Released</span><span>{naira(data.escrow.releasedMinor)}</span></div>
            <div className="row"><span className="k">Held</span><span>{naira(data.escrow.heldMinor)}</span></div>
          </div>

          <div className="card">
            <h2>Payouts awaiting release ({data.payouts.awaitingRelease.count})</h2>
            <div className="row"><span className="k">Total</span><span>{naira(data.payouts.awaitingRelease.totalMinor)}</span></div>
            {data.payouts.awaitingRelease.items.length === 0 ? <p className="muted">Nothing awaiting release.</p> : null}
            {data.payouts.awaitingRelease.items.map((p) => (
              <div className="row" key={p.id}>
                <span className="k">
                  {p.payeeType} · {p.reference} · {naira(p.amountMinor)}
                  {!p.releasable ? (
                    <>
                      <br />
                      <span className="error">{p.releaseBlockReason ?? "Not releasable"}</span>
                    </>
                  ) : null}
                </span>
                <span>
                  {p.status}
                  <button
                    className="ghost"
                    style={{ width: "auto", margin: "0 0 0 8px", padding: "4px 8px" }}
                    disabled={busy}
                    onClick={() => run(async () => { await api.approvePayout(p.id); await load(); })}
                  >
                    Approve
                  </button>
                  <button
                    className="ghost"
                    style={{ width: "auto", margin: "0 0 0 8px", padding: "4px 8px" }}
                    disabled={busy || !p.releasable}
                    title={p.releasable ? undefined : p.releaseBlockReason ?? "Not releasable"}
                    onClick={() => run(async () => { await api.releasePayout(p.id, "released via finance workstation"); await load(); })}
                  >
                    Release
                  </button>
                </span>
              </div>
            ))}
          </div>

          <div className="card">
            <h2>Refunds awaiting processing ({data.refunds.pending.count})</h2>
            <div className="row"><span className="k">Total</span><span>{naira(data.refunds.pending.totalMinor)}</span></div>
            {data.refunds.pending.items.length === 0 ? <p className="muted">Nothing awaiting processing.</p> : null}
            {data.refunds.pending.items.map((r) => (
              <div className="row" key={r.id}>
                <span className="k">{r.reference} · {naira(r.amountMinor)} · {r.reason ?? ""}</span>
                <span>
                  {r.status}
                  <button
                    className="ghost"
                    style={{ width: "auto", margin: "0 0 0 8px", padding: "4px 8px" }}
                    disabled={busy}
                    onClick={() => run(async () => { await api.approveRefund(r.id); await load(); })}
                  >
                    Approve
                  </button>
                  <button
                    className="ghost"
                    style={{ width: "auto", margin: "0 0 0 8px", padding: "4px 8px" }}
                    disabled={busy}
                    onClick={() => run(async () => { await api.processRefund(r.id); await load(); })}
                  >
                    Process
                  </button>
                </span>
              </div>
            ))}
          </div>

          <div className="card">
            <h2>Reconciliation</h2>
            <div className="row"><span className="k">Escrow balance</span><span>{naira(data.reconciliation.escrowBalanceMinor)}</span></div>
            <div className="row"><span className="k">Flagged bookings</span><span>{data.reconciliation.flaggedBookings}</span></div>
            {data.reconciliation.discrepancies.map((d) => (
              <div className="row" key={d.bookingId}>
                <span className="k error">{d.reference ?? d.bookingId}</span>
                <span className="error">{naira(d.escrowBalanceMinor)}</span>
              </div>
            ))}
            <h2 style={{ marginTop: 16 }}>Ledger discrepancies ({data.reconciliation.findings.length})</h2>
            {data.reconciliation.findings.length === 0 ? <p className="muted">The ledger reconciles with settlements.</p> : null}
            {data.reconciliation.findings.map((f) => (
              <div className="row" key={`${f.kind}:${f.bookingId ?? ""}:${f.detail}`}>
                <span className="k error">{f.kind}{f.reference ? ` · ${f.reference}` : ""}</span>
                <span className="muted">{f.detail}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
