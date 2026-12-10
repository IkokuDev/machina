"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  api,
  ApiError,
  clearTokens,
  getAccessToken,
  type CashflowForecastView,
  type FinanceMetricDefinition,
  type FinanceOverview,
} from "@/lib/api";
import { isPresentationMode } from "@/lib/mode";

/**
 * Financial control centre — overview (audit-remediation §9).
 *
 * Shows gross booking value, platform revenue, held provider liabilities,
 * direct costs, contribution, refunds, disputes, suspense and cash-flow — but
 * every number is labelled with its definition, its date range, its currency,
 * its freshness and whether it is actual, an estimate, a liability or held
 * funds. A payout owed to a supplier is never presented as platform revenue,
 * and an estimate is never presented as settled cash.
 */

function money(minor: string | number | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

function pct(bp: number | null | undefined): string {
  if (bp === null || bp === undefined) return "—";
  return `${(bp / 100).toFixed(2)}%`;
}

const CUSTODY_LABELS: Record<string, string> = {
  PAYMENT_PENDING: "Payment pending",
  GATEWAY_HELD: "Held by payment gateway",
  SAFEGUARDED_BY_PARTNER: "Safeguarded by an authorised partner",
  ELIGIBLE_FOR_SETTLEMENT: "Eligible for settlement",
  DISPUTE_HOLD: "Subject to dispute hold",
  SETTLED: "Settled",
};

const NATURE_LABELS: Record<string, string> = {
  ACTUAL: "actual",
  ESTIMATE: "estimate",
  LIABILITY: "liability",
  HELD: "held",
};

export default function FinanceControlCentrePage() {
  const router = useRouter();
  const [overview, setOverview] = useState<FinanceOverview | null>(null);
  const [cashflow, setCashflow] = useState<CashflowForecastView | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [currencyCode, setCurrencyCode] = useState("NGN");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const params = { from: from || undefined, to: to || undefined, currencyCode };
    const [o, c] = await Promise.all([api.financeOverview(params), api.financeCashflow(params)]);
    setOverview(o);
    setCashflow(c);
  }, [from, to, currencyCode]);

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
          setError("You do not have access to the financial control centre — platform finance only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load the financial control centre");
      } finally {
        setLoading(false);
      }
    })();
  }, [router, load]);

  const definitions: FinanceMetricDefinition[] = overview?.definitions ?? [];

  if (loading) {
    return (
      <div>
        <p className="muted">Loading…</p>
      </div>
    );
  }

  return (
    <div>
      <div className="brand">
        <h1>Financial control centre</h1>
        <span>revenue · costs · liabilities · cash position</span>
      </div>
      <p className="muted">
        <Link href="/ops">← Command centre</Link>
        {" · "}
        <Link href="/ops/finance">Finance workstation</Link>
        {" · "}
        <Link href="/ops/finance/profitability">Booking profitability</Link>
        {" · "}
        <Link href="/ops/finance/pricing-rules">Pricing rules</Link>
        {" · "}
        <Link href="/ops/finance/payables">Payables</Link>
        {" · "}
        <Link href="/ops/finance/reports">Reports</Link>
      </p>

      {isPresentationMode ? (
        <div className="alert" role="note">
          <span className="alert-icon" aria-hidden>ℹ</span>
          <span>Presentation Mode — figures are derived from synthetic demonstration data.</span>
        </div>
      ) : null}

      {error ? (
        <div className="alert alert-danger">
          <span className="alert-icon" aria-hidden>⚠</span>
          <span>{error}</span>
        </div>
      ) : null}

      <div className="card">
        <h2>Filters</h2>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
          <label>
            From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            To
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label>
            Currency
            <select value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)}>
              <option value="NGN">NGN</option>
            </select>
          </label>
          <span className="muted">
            {overview?.currencyCode ?? currencyCode} · {overview?.bookingCount ?? 0} booking(s) · last recalculated{" "}
            {overview ? new Date(overview.generatedAt).toLocaleString() : "—"}
          </span>
        </div>
      </div>

      {overview ? (
        <>
          <div className="card">
            <h2>Overview</h2>
            <p className="muted">
              Every figure below carries its definition and whether it is an actual, an estimate, a liability (money
              held for a supplier/provider) or held customer funds.
            </p>
            {definitions.length === 0 ? (
              <p className="muted">No financial records are available for the selected range.</p>
            ) : (
              definitions.map((d) => (
                <div className="row" key={d.key}>
                  <span className="k">
                    {d.label}
                    <br />
                    <span className="muted">
                      {d.definition} · <em>{NATURE_LABELS[d.nature] ?? d.nature}</em>
                    </span>
                  </span>
                  <span>
                    {d.key === "contributionMarginBp"
                      ? pct(Number(overview.metrics[d.key] ?? 0))
                      : money(overview.metrics[d.key])}
                  </span>
                </div>
              ))
            )}
            <div className="row">
              <span className="k">Contribution margin</span>
              <span>{pct(Number(overview.metrics.contributionMarginBp ?? 0))}</span>
            </div>
            {overview.notes.map((n) => (
              <p className="muted" key={n}>
                {n}
              </p>
            ))}
          </div>

          <div className="card">
            <h2>Funds custody status</h2>
            <div className="row">
              <span className="k">{CUSTODY_LABELS[overview.custody.status] ?? overview.custody.status}</span>
              <span className="muted">{overview.custody.partnerName ?? overview.custody.provider ?? "not configured"}</span>
            </div>
            <p className="muted">
              This is the declared custody arrangement. Groundline&apos;s internal ledger does not constitute a regulated
              escrow or safeguarded client-money account.
            </p>
          </div>
        </>
      ) : null}

      {cashflow ? (
        <div className="card">
          <h2>Cash-flow forecast ({cashflow.nature}, confidence {cashflow.confidence})</h2>
          <p className="muted">{cashflow.note}</p>
          {Object.entries(cashflow.buckets).map(([k, v]) => (
            <div className="row" key={k}>
              <span className="k">
                {k.replace(/Minor$/, "").replace(/([A-Z])/g, " $1").trim()}
                <br />
                <span className="muted">labelled: forecast bucket</span>
              </span>
              <span>{money(v)}</span>
            </div>
          ))}
          <h3>Forecast movement</h3>
          {Object.entries(cashflow.forecast).map(([k, v]) => (
            <div className="row" key={k}>
              <span className="k">{k.replace(/Minor$/, "").replace(/([A-Z])/g, " $1").trim()}</span>
              <span>{money(v)}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
