"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type ProfitabilityByDimensionView } from "@/lib/api";
import { ResponsiveLedgerTable, type LedgerColumn } from "@/components/ResponsiveLedgerTable";

/**
 * Profitability by dimension (audit-remediation §9).
 *
 * Rolls gross booking value, platform revenue, direct costs, contribution and
 * contribution margin up by a chosen dimension (vertical, equipment category,
 * customer organisation, city, currency, profitability status). Only
 * dimensions the server can group on are offered — no invented breakdowns.
 */

const DIMENSIONS: { value: string; label: string }[] = [
  { value: "vertical", label: "Business vertical" },
  { value: "equipmentCategory", label: "Equipment category" },
  { value: "customerOrganisation", label: "Customer organisation" },
  { value: "city", label: "City / region" },
  { value: "status", label: "Profitability status" },
  { value: "currency", label: "Currency" },
];

function money(minor: string | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

function pct(bp: number | null | undefined): string {
  if (bp === null || bp === undefined) return "—";
  return `${(bp / 100).toFixed(2)}%`;
}

type ReportRow = ProfitabilityByDimensionView["items"][number];

export default function FinanceReportsPage() {
  const router = useRouter();
  const [dimension, setDimension] = useState("vertical");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<ProfitabilityByDimensionView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setData(await api.financeReports({ dimension, from: from || undefined, to: to || undefined }));
  }, [dimension, from, to]);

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
          setError("You do not have access to finance reports — platform finance only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load reports");
      } finally {
        setLoading(false);
      }
    })();
  }, [router, load]);

  const columns: LedgerColumn<ReportRow>[] = [
    { key: "key", header: "Dimension value", render: (r) => r.key },
    { key: "bookings", header: "Bookings", render: (r) => r.bookingCount },
    { key: "gmv", header: "GMV", render: (r) => money(r.gmvMinor) },
    { key: "revenue", header: "Platform revenue", render: (r) => money(r.platformRevenueMinor) },
    { key: "cost", header: "Direct costs", render: (r) => money(r.directCostMinor) },
    { key: "contribution", header: "Contribution", render: (r) => money(r.contributionMinor) },
    { key: "margin", header: "Contribution margin", render: (r) => pct(r.contributionMarginBp) },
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
        <h1>Profitability reports</h1>
        <span>gross booking value · platform revenue · contribution by dimension</span>
      </div>
      <p className="muted">
        <Link href="/ops">← Command centre</Link>
        {" · "}
        <Link href="/ops/finance/control-centre">Control centre</Link>
        {" · "}
        <Link href="/ops/finance/profitability">Booking profitability</Link>
        {" · "}
        <Link href="/ops/finance/payables">Payables</Link>
      </p>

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
            Dimension
            <select value={dimension} onChange={(e) => setDimension(e.target.value)}>
              {DIMENSIONS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            To
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <span className="muted">
            {data ? `generated ${new Date(data.generatedAt).toLocaleString()}` : ""}
          </span>
        </div>
      </div>

      <div className="card">
        <h2>Results ({data?.items.length ?? 0})</h2>
        <p className="muted">
          Money owed to suppliers or held for customers is a direct cost, not platform revenue. An empty report means no
          profitability records exist for the selected range — nothing is invented.
        </p>
        <ResponsiveLedgerTable
          ariaLabel="Profitability by dimension"
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(r) => r.key}
          emptyMessage="No profitability records are available for the selected range."
        />
      </div>
    </div>
  );
}
