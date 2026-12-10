"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type PayablesView } from "@/lib/api";
import { ResponsiveLedgerTable, type LedgerColumn } from "@/components/ResponsiveLedgerTable";

/**
 * Payables & liabilities (audit-remediation §9).
 *
 * Separates the money Groundline owes to each provider type (machine suppliers,
 * operators, lowbed providers, PDI technicians), refund liabilities, chargeback
 * reserves and tax liabilities. Nothing here releases money: a payable appearing
 * in this table does not authorise a payout — the existing payout approval and
 * dual-control flow remains authoritative. Money held for others is never shown
 * as platform revenue.
 */

interface PayeeRow {
  payeeType: string;
  status: string;
  count: number;
  amountMinor: string;
}

function money(minor: string | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

export default function PayablesPage() {
  const router = useRouter();
  const [data, setData] = useState<PayablesView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setData(await api.financePayables());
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
          setError("You do not have access to payables — platform finance only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load payables");
      } finally {
        setLoading(false);
      }
    })();
  }, [router, load]);

  const columns: LedgerColumn<PayeeRow>[] = [
    { key: "payee", header: "Payee", render: (r) => r.payeeType },
    { key: "status", header: "Status", render: (r) => r.status },
    { key: "count", header: "Count", render: (r) => r.count },
    { key: "amount", header: "Amount", render: (r) => money(r.amountMinor) },
  ];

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
        <h1>Payables &amp; liabilities</h1>
        <span>money owed to suppliers, operators, lowbed providers &amp; technicians</span>
      </div>
      <p className="muted">
        <Link href="/ops">← Command centre</Link>
        {" · "}
        <Link href="/ops/finance/control-centre">Control centre</Link>
        {" · "}
        <Link href="/ops/finance/profitability">Booking profitability</Link>
        {" · "}
        <Link href="/ops/finance/reports">Reports</Link>
      </p>

      {error ? (
        <div className="alert alert-danger">
          <span className="alert-icon" aria-hidden>⚠</span>
          <span>{error}</span>
        </div>
      ) : null}

      {data ? (
        <>
          <div className="card">
            <h2>Outstanding liabilities</h2>
            <p className="muted">
              {data.note} Totals are in {data.currencyCode}, as at{" "}
              {new Date(data.generatedAt).toLocaleString()}.
            </p>
            <div className="row">
              <span className="k">Outstanding total</span>
              <span>{money(data.outstandingTotalMinor)}</span>
            </div>
            <ResponsiveLedgerTable
              ariaLabel="Outstanding liabilities"
              columns={columns}
              rows={data.outstandingLiabilities}
              rowKey={(r) => `${r.payeeType}-${r.status}`}
              emptyMessage="No outstanding provider liabilities."
            />
          </div>

          <div className="card">
            <h2>All payables by payee &amp; status</h2>
            <ResponsiveLedgerTable
              ariaLabel="Payables by payee"
              columns={columns}
              rows={data.byPayee}
              rowKey={(r) => `${r.payeeType}-${r.status}`}
              emptyMessage="No payables recorded."
            />
          </div>

          <div className="card">
            <h2>Refund liabilities</h2>
            <ResponsiveLedgerTable
              ariaLabel="Refund liabilities"
              columns={[
                { key: "status", header: "Status", render: (r) => r.status },
                { key: "count", header: "Count", render: (r) => r.count },
                { key: "amount", header: "Amount", render: (r) => money(r.amountMinor) },
              ]}
              rows={data.refundLiabilities}
              rowKey={(r) => r.status}
              emptyMessage="No refund liabilities."
            />
          </div>

          <div className="card">
            <h2>Tax liabilities (configured assumptions)</h2>
            <p className="muted">
              Tax rates are configured assumptions, effective-dated and auditable — not legal or tax advice. Professional
              review is required before live use.
            </p>
            <ResponsiveLedgerTable
              ariaLabel="Tax liabilities"
              columns={[
                { key: "name", header: "Tax", render: (r) => r.name },
                { key: "type", header: "Type", render: (r) => r.taxType },
                { key: "rate", header: "Rate", render: (r) => `${(r.rateBp / 100).toFixed(2)}%` },
                { key: "nature", header: "Nature", render: (r) => r.nature },
              ]}
              rows={data.taxLiabilities}
              rowKey={(r) => r.taxType}
              emptyMessage="No tax configuration is active."
            />
          </div>
        </>
      ) : null}
    </div>
  );
}
