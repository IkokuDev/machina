"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  api,
  ApiError,
  clearTokens,
  getAccessToken,
  LEDGER_DISCLAIMER,
  type ReconciliationItemView,
} from "@/lib/api";
import { ResponsiveLedgerTable, type LedgerColumn } from "@/components/ResponsiveLedgerTable";
import { isPresentationMode } from "@/lib/mode";

/**
 * Finance exceptions (hardening §9).
 *
 * A focused view of the reconciliation items that need a human: ambiguous
 * matches (EXCEPTION) and unmatched lines, ordered by value. Resolution and
 * waiver happen on the reconciliation console so the controls stay in one place.
 */

function naira(minor: string | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

export default function FinanceExceptionsPage() {
  const router = useRouter();
  const [exceptions, setExceptions] = useState<ReconciliationItemView[]>([]);
  const [unmatched, setUnmatched] = useState<ReconciliationItemView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [exceptionsRes, unmatchedRes] = await Promise.all([
      api.reconciliationItems({ status: "EXCEPTION", limit: 50 }),
      api.reconciliationItems({ status: "UNMATCHED", limit: 50 }),
    ]);
    setExceptions(exceptionsRes.items);
    setUnmatched(unmatchedRes.items);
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
          setError("You do not have access to finance exceptions — platform finance only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load exceptions");
      } finally {
        setLoading(false);
      }
    })();
  }, [router, load]);

  const columns: LedgerColumn<ReconciliationItemView>[] = [
    { key: "source", header: "Source", render: (r) => r.sourceType },
    { key: "external", header: "External ref", render: (r) => r.externalReference ?? "—" },
    { key: "amount", header: "Amount", render: (r) => naira(r.amountMinor) },
    { key: "exception", header: "Exception", render: (r) => r.exceptionType ?? "—" },
    { key: "ageing", header: "Ageing", render: (r) => r.ageingBucket ?? "—" },
  ];

  if (loading) {
    return <div><p className="muted">Loading…</p></div>;
  }

  return (
    <div>
      <div className="brand">
        <h1>Finance exceptions</h1>
        <span>ambiguous matches · unmatched lines</span>
      </div>
      <p className="muted">
        <Link href="/ops">← Command centre</Link>
        {" · "}
        <Link href="/ops/finance/reconciliation">Reconciliation console</Link>
        {" · "}
        <Link href="/ops/finance/ledger">Ledger</Link>
      </p>

      <div className="alert" role="note">
        <span className="alert-icon" aria-hidden>ℹ</span>
        <span>{LEDGER_DISCLAIMER}</span>
      </div>
      {isPresentationMode ? (
        <div className="alert" role="note">
          <span className="alert-icon" aria-hidden>ℹ</span>
          <span>Presentation Mode — exceptions shown here are synthetic demonstration data.</span>
        </div>
      ) : null}

      {error ? <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div> : null}

      <div className="card">
        <h2>Ambiguous matches ({exceptions.length})</h2>
        <p className="muted">More than one plausible match — a human must choose. Resolve on the reconciliation console.</p>
        <ResponsiveLedgerTable
          ariaLabel="Reconciliation exceptions"
          columns={columns}
          rows={exceptions}
          rowKey={(r) => r.id}
          emptyMessage="No ambiguous matches."
        />
        <div style={{ marginTop: 8 }}>
          <Link href="/ops/finance/reconciliation"><button className="ghost" style={{ width: "auto" }}>Open reconciliation console</button></Link>
        </div>
      </div>

      <div className="card">
        <h2>Unmatched lines ({unmatched.length})</h2>
        <p className="muted">No internal record matched these lines. Review and resolve or waive.</p>
        <ResponsiveLedgerTable
          ariaLabel="Unmatched reconciliation items"
          columns={columns}
          rows={unmatched}
          rowKey={(r) => r.id}
          emptyMessage="No unmatched items."
        />
        <div style={{ marginTop: 8 }}>
          <button className="ghost" style={{ width: "auto" }} disabled={busy} onClick={() => void (async () => { setBusy(true); try { await load(); } finally { setBusy(false); } })()}>
            Refresh
          </button>
        </div>
      </div>
    </div>
  );
}
