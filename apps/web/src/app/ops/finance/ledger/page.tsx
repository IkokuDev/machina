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
  type LedgerAccountBalanceView,
  type LedgerTransactionView,
  type PostingRuleView,
} from "@/lib/api";
import { ResponsiveLedgerTable, type LedgerColumn } from "@/components/ResponsiveLedgerTable";
import { isPresentationMode } from "@/lib/mode";

/**
 * Internal financial ledger console (hardening §7).
 *
 * An internal operational ledger — balanced, append-only, integer minor units.
 * It is not a bank ledger, regulated escrow or safeguarded client-money account.
 * Read-only views for `ledger:read`; manual adjustments need `ledger:adjust`.
 */

function naira(minor: string | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

export default function LedgerPage() {
  const router = useRouter();
  const [accounts, setAccounts] = useState<LedgerAccountBalanceView[]>([]);
  const [transactions, setTransactions] = useState<LedgerTransactionView[]>([]);
  const [rules, setRules] = useState<Record<string, PostingRuleView>>({});
  const [disclaimer, setDisclaimer] = useState(LEDGER_DISCLAIMER);

  const [adjust, setAdjust] = useState({ debitAccountCode: "9000", creditAccountCode: "4000", amountMinor: "", description: "" });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [accountsRes, txRes, rulesRes] = await Promise.all([
      api.ledgerAccounts(),
      api.ledgerTransactions({ limit: 25 }),
      api.ledgerPostingRules(),
    ]);
    setAccounts(accountsRes.items);
    setDisclaimer(accountsRes.disclaimer || LEDGER_DISCLAIMER);
    setTransactions(txRes.items);
    setRules(rulesRes.rules);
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
          setError("You do not have access to the ledger console — platform finance only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load the ledger");
      } finally {
        setLoading(false);
      }
    })();
  }, [router, load]);

  async function run(fn: () => Promise<void>, successMessage?: string) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await fn();
      if (successMessage) setNotice(successMessage);
    } catch (e) {
      setError(e instanceof ApiError ? `${e.message}${e.code ? ` (${e.code})` : ""}` : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  const accountColumns: LedgerColumn<LedgerAccountBalanceView>[] = [
    { key: "code", header: "Code", render: (r) => r.code },
    { key: "name", header: "Account", render: (r) => r.name },
    { key: "category", header: "Category", render: (r) => r.category },
    { key: "debit", header: "Debit", render: (r) => naira(r.debitMinor) },
    { key: "credit", header: "Credit", render: (r) => naira(r.creditMinor) },
    { key: "balance", header: "Balance", render: (r) => naira(r.balanceMinor) },
  ];

  const txColumns: LedgerColumn<LedgerTransactionView>[] = [
    { key: "time", header: "Time", render: (r) => new Date(r.occurredAt).toLocaleString() },
    { key: "type", header: "Type", render: (r) => r.transactionType },
    { key: "status", header: "Status", render: (r) => r.status },
    { key: "description", header: "Description", render: (r) => r.description },
    {
      key: "legs",
      header: "Legs",
      render: (r) => r.entries.map((e) => `${e.direction} ${e.accountCode} ${naira(e.amountMinor)}`).join(" · ") || "—",
    },
  ];

  if (loading) {
    return <div><p className="muted">Loading…</p></div>;
  }

  return (
    <div>
      <div className="brand">
        <h1>Internal ledger</h1>
        <span>accounts · transactions · posting rules</span>
      </div>
      <p className="muted">
        <Link href="/ops">← Command centre</Link>
        {" · "}
        <Link href="/ops/finance">Finance</Link>
        {" · "}
        <Link href="/ops/finance/reconciliation">Reconciliation</Link>
      </p>

      <div className="alert" role="note">
        <span className="alert-icon" aria-hidden>ℹ</span>
        <span>{disclaimer}</span>
      </div>
      {isPresentationMode ? (
        <div className="alert" role="note">
          <span className="alert-icon" aria-hidden>ℹ</span>
          <span>Presentation Mode — ledger figures here are synthetic demonstration data.</span>
        </div>
      ) : null}

      {error ? <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div> : null}
      {notice ? <div className="alert" role="status"><span className="alert-icon" aria-hidden>✓</span><span>{notice}</span></div> : null}

      <div className="card">
        <h2>Chart of accounts ({accounts.length})</h2>
        <ResponsiveLedgerTable
          ariaLabel="Ledger accounts"
          columns={accountColumns}
          rows={accounts}
          rowKey={(r) => r.code}
          emptyMessage="No ledger accounts materialised yet."
        />
      </div>

      <div className="card">
        <h2>Recent transactions</h2>
        <ResponsiveLedgerTable
          ariaLabel="Ledger transactions"
          columns={txColumns}
          rows={transactions}
          rowKey={(r) => r.id}
          emptyMessage="No ledger transactions posted yet."
        />
      </div>

      <div className="card">
        <h2>Manual adjustment</h2>
        <p className="muted">
          A balanced correction between two accounts. Requires the adjust permission and is recorded in the audit trail.
          Manual adjustments are not a substitute for maker-checker approval of material postings.
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 8 }}>
          <label>Debit account<input value={adjust.debitAccountCode} onChange={(e) => setAdjust({ ...adjust, debitAccountCode: e.target.value })} /></label>
          <label>Credit account<input value={adjust.creditAccountCode} onChange={(e) => setAdjust({ ...adjust, creditAccountCode: e.target.value })} /></label>
          <label>Amount (minor units)<input value={adjust.amountMinor} onChange={(e) => setAdjust({ ...adjust, amountMinor: e.target.value })} /></label>
          <label>Description<input value={adjust.description} onChange={(e) => setAdjust({ ...adjust, description: e.target.value })} /></label>
        </div>
        <div style={{ marginTop: 8 }}>
          <button
            disabled={busy || !adjust.amountMinor || adjust.description.trim().length < 3}
            onClick={() =>
              run(async () => {
                await api.ledgerAdjust({
                  debitAccountCode: adjust.debitAccountCode,
                  creditAccountCode: adjust.creditAccountCode,
                  amountMinor: adjust.amountMinor,
                  description: adjust.description.trim(),
                });
                setAdjust({ ...adjust, amountMinor: "", description: "" });
                await load();
              }, "Adjustment posted.")
            }
          >
            Post adjustment
          </button>
        </div>
      </div>

      <div className="card">
        <h2>Posting rules</h2>
        {Object.entries(rules).map(([type, rule]) => (
          <div className="row" key={type} style={{ alignItems: "flex-start" }}>
            <span className="k">{type}<br /><span className="muted">{rule.description}</span></span>
            <span>
              {rule.legs.map((leg, i) => (
                <div key={i} className="muted">
                  {leg.direction} · {leg.accountCode} · {leg.amountFrom} — {leg.description}
                </div>
              ))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
