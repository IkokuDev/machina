"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  api,
  ApiError,
  clearTokens,
  getAccessToken,
  type BookingProfitabilityDetail,
  type BookingProfitabilityView,
  type PricingSnapshotView,
} from "@/lib/api";
import { ResponsiveLedgerTable, type LedgerColumn } from "@/components/ResponsiveLedgerTable";

/**
 * Booking profitability (audit-remediation §7, §9).
 *
 * A filterable table of every booking's contribution (platform revenue − direct
 * costs) and a detail view that shows the immutable pricing snapshot and each
 * revenue / cost line that produced the number. Money held for a supplier is
 * shown as a cost, never as revenue, and an incomplete result names the missing
 * input rather than treating it as zero.
 */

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

const STATUS_OPTIONS = ["", "CALCULATED", "INCOMPLETE_INPUTS", "BELOW_THRESHOLD", "APPROVED_EXCEPTION", "RECALCULATED"];
const VERTICAL_OPTIONS = ["", "CONSTRUCTION", "MINING"];

export default function BookingProfitabilityPage() {
  const router = useRouter();
  const [rows, setRows] = useState<BookingProfitabilityView[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [verticalFilter, setVerticalFilter] = useState("");
  const [detail, setDetail] = useState<BookingProfitabilityDetail | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const res = await api.financeBookings({
      status: statusFilter || undefined,
      vertical: verticalFilter || undefined,
      limit: 200,
    });
    setRows(res.items);
  }, [statusFilter, verticalFilter]);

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
          setError("You do not have access to booking profitability — platform finance only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load booking profitability");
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

  const open = (bookingId: string) => run(async () => setDetail(await api.financeBookingProfitability(bookingId)));

  const columns: LedgerColumn<BookingProfitabilityView>[] = [
    { key: "ref", header: "Booking", render: (r) => r.booking?.reference ?? r.bookingId.slice(0, 10) },
    { key: "vertical", header: "Vertical", render: (r) => r.vertical },
    { key: "gmv", header: "GMV", render: (r) => money(r.grossBookingValueMinor) },
    { key: "revenue", header: "Platform revenue", render: (r) => money(r.platformRevenueMinor) },
    { key: "cost", header: "Direct costs", render: (r) => money(r.directCostMinor) },
    { key: "contribution", header: "Contribution", render: (r) => money(r.contributionMinor) },
    { key: "margin", header: "Margin", render: (r) => pct(r.contributionMarginBp) },
    { key: "status", header: "Profitability", render: (r) => r.status },
    {
      key: "actions",
      header: "",
      render: (r) => (
        <button className="ghost" style={{ width: "auto", margin: 0, padding: "4px 8px" }} onClick={() => open(r.bookingId)}>
          Open
        </button>
      ),
    },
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
        <h1>Booking profitability</h1>
        <span>contribution = platform revenue − direct costs</span>
      </div>
      <p className="muted">
        <Link href="/ops">← Command centre</Link>
        {" · "}
        <Link href="/ops/finance/control-centre">Control centre</Link>
        {" · "}
        <Link href="/ops/finance/payables">Payables</Link>
        {" · "}
        <Link href="/ops/finance/reports">Reports</Link>
      </p>

      {error ? (
        <div className="alert alert-danger">
          <span className="alert-icon" aria-hidden>⚠</span>
          <span>{error}</span>
        </div>
      ) : null}
      {notice ? (
        <div className="alert" role="status">
          <span className="alert-icon" aria-hidden>✓</span>
          <span>{notice}</span>
        </div>
      ) : null}

      <div className="card">
        <h2>Filters</h2>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
          <label>
            Profitability status
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s || "Any"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Vertical
            <select value={verticalFilter} onChange={(e) => setVerticalFilter(e.target.value)}>
              {VERTICAL_OPTIONS.map((v) => (
                <option key={v} value={v}>
                  {v || "Any"}
                </option>
              ))}
            </select>
          </label>
          <button className="ghost" style={{ width: "auto" }} disabled={busy} onClick={() => run(load)}>
            Refresh
          </button>
        </div>
      </div>

      <div className="card">
        <h2>Bookings ({rows.length})</h2>
        <ResponsiveLedgerTable
          ariaLabel="Booking profitability"
          columns={columns}
          rows={rows}
          rowKey={(r) => r.id}
          emptyMessage="No profitability records for the current filter."
        />
      </div>

      {detail ? <ProfitabilityDetail detail={detail} busy={busy} reason={reason} setReason={setReason} onApprove={async () => {
        await run(async () => {
          await api.financeApproveProfitabilityException(detail.profitability.bookingId, reason.trim());
          setDetail(await api.financeBookingProfitability(detail.profitability.bookingId));
          setReason("");
        }, "Exception approved.");
      }} onClose={() => setDetail(null)} /> : null}
    </div>
  );
}

function ProfitabilityDetail({
  detail,
  busy,
  reason,
  setReason,
  onApprove,
  onClose,
}: {
  detail: BookingProfitabilityDetail;
  busy: boolean;
  reason: string;
  setReason: (v: string) => void;
  onApprove: () => void;
  onClose: () => void;
}) {
  const p = detail.profitability;
  const snapshot: PricingSnapshotView | null = detail.pricingSnapshot;
  return (
    <div className="card">
      <h2>
        {p.booking?.reference ?? p.bookingId} · {p.status}
      </h2>
      <div className="row">
        <span className="k">Gross booking value</span>
        <span>{money(p.grossBookingValueMinor)}</span>
      </div>
      <div className="row">
        <span className="k">Platform revenue</span>
        <span>{money(p.platformRevenueMinor)}</span>
      </div>
      <div className="row">
        <span className="k">Direct costs</span>
        <span>{money(p.directCostMinor)}</span>
      </div>
      <div className="row">
        <span className="k">Contribution</span>
        <span>
          {money(p.contributionMinor)} ({pct(p.contributionMarginBp)})
        </span>
      </div>
      <div className="row">
        <span className="k">Threshold</span>
        <span>{pct(p.thresholdBp)}</span>
      </div>

      {p.missingInputsJson && p.missingInputsJson.length > 0 ? (
        <div className="alert" role="note">
          <span className="alert-icon" aria-hidden>ℹ</span>
          <span>Incomplete inputs (not treated as zero): {p.missingInputsJson.join(", ")}</span>
        </div>
      ) : null}

      <h3>Revenue components</h3>
      {(
        [
          ["Customer fees", p.customerFeeMinor],
          ["Supplier commissions", p.supplierCommissionMinor],
          ["Operator service fees", p.operatorServiceFeeMinor],
          ["PDI revenue", p.pdiRevenueMinor],
          ["Mobilisation revenue", p.mobilisationRevenueMinor],
          ["Mining premium", p.miningPremiumMinor],
        ] as const
      ).map(([label, value]) => (
        <div className="row" key={label}>
          <span className="k">{label}</span>
          <span>{money(value)}</span>
        </div>
      ))}

      <h3>Direct costs (money held for others is a cost, never revenue)</h3>
      {(
        [
          ["Supplier payout", p.supplierPayoutMinor],
          ["Operator payout", p.operatorPayoutMinor],
          ["Lowbed payout", p.lowbedPayoutMinor],
          ["PDI technician cost", p.pdiTechnicianCostMinor],
          ["Payment gateway cost", p.paymentGatewayCostMinor],
          ["Insurance cost", p.insuranceCostMinor],
          ["Breakdown reserve", p.breakdownReserveMinor],
          ["Refund exposure", p.refundExposureMinor],
          ["Other direct cost", p.otherDirectCostMinor],
        ] as const
      ).map(([label, value]) => (
        <div className="row" key={label}>
          <span className="k">{label}</span>
          <span>{money(value)}</span>
        </div>
      ))}

      <h3>Immutable pricing snapshot {snapshot ? <span className="muted">({snapshot.source}, {snapshot.calculationVersion})</span> : null}</h3>
      {!snapshot ? (
        <p className="muted">No pricing snapshot is stored for this booking.</p>
      ) : (
        <>
          <div className="row">
            <span className="k">Subtotal</span>
            <span>{money(snapshot.subtotalMinor)}</span>
          </div>
          <div className="row">
            <span className="k">Customer total</span>
            <span>{money(snapshot.customerTotalMinor)}</span>
          </div>
          <ResponsiveLedgerTable
            ariaLabel="Pricing snapshot fee legs"
            columns={[
              { key: "component", header: "Fee", render: (f) => f.component },
              { key: "base", header: "Fee base", render: (f) => f.feeBase },
              { key: "baseAmount", header: "Base amount", render: (f) => money(f.baseAmountMinor) },
              { key: "value", header: "Rate", render: (f) => (f.valueType === "PERCENTAGE" ? `${f.percentage ?? 0}%` : money(f.fixedAmountMinor)) },
              { key: "amount", header: "Charged", render: (f) => money(f.amountMinor) },
              { key: "note", header: "Note", render: (f) => f.note ?? "—" },
            ]}
            rows={snapshot.fees}
            rowKey={(f) => f.id}
            emptyMessage="No fee legs recorded."
          />
        </>
      )}

      <h3>Cost allocations ({detail.costAllocations.length})</h3>
      {detail.costAllocations.length === 0 ? (
        <p className="muted">No cost allocations recorded.</p>
      ) : (
        detail.costAllocations.map((c) => (
          <div className="row" key={c.id}>
            <span className="k">
              {c.costCategory} · {money(c.amountMinor)} · {c.state}
            </span>
            <span className="muted">{c.providerReference ?? c.accountingPeriod ?? "—"}</span>
          </div>
        ))
      )}

      {p.status === "BELOW_THRESHOLD" ? (
        <div style={{ marginTop: 12 }}>
          <input
            placeholder="Exception reason (required)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            style={{ width: "100%" }}
          />
          <div style={{ marginTop: 8 }}>
            <button disabled={busy || reason.trim().length < 3} onClick={onApprove}>
              Approve below-threshold exception
            </button>
          </div>
        </div>
      ) : null}

      <div style={{ marginTop: 8 }}>
        <button className="ghost" style={{ width: "auto" }} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
