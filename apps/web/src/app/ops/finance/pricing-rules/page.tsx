"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type PricingRuleView } from "@/lib/api";
import { ResponsiveLedgerTable, type LedgerColumn } from "@/components/ResponsiveLedgerTable";

/**
 * Revenue & fee configuration — pricing rules (audit-remediation §5, §9, §17).
 *
 * Authorised platform finance admins define the fee components (customer
 * convenience fee, supplier commission, operator service charge, PDI charge,
 * mobilisation charge, mining premium, min/max platform fee) as effective-dated
 * rules. Rules are created DRAFT, submitted for approval, then activated — the
 * server enforces maker-checker, so the submitter can never approve their own
 * rule. A rule is retired, never deleted, so historical snapshots still
 * resolve; a rule can never be changed retroactively from this screen.
 */

const RULE_STATUS_OPTIONS = ["", "DRAFT", "PENDING_APPROVAL", "ACTIVE", "RETIRED"];
const VERTICAL_OPTIONS = ["", "CONSTRUCTION", "MINING"];
const BASIS_OPTIONS = ["", "HOURLY", "DAILY", "PER_SHIFT", "WEEKLY", "PROJECT", "STANDBY", "OUTPUT_LINKED"];

function money(minor: string | null | undefined): string {
  if (minor === null || minor === undefined || minor === "") return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

function pctLabel(p: number | null): string {
  return p === null || p === undefined ? "—" : `${p}%`;
}

interface DraftRule {
  name: string;
  vertical: string;
  pricingBasis: string;
  customerConvenienceFeePct: string;
  supplierCommissionPct: string;
  operatorServiceChargePct: string;
  pdiChargeMinor: string;
  mobilisationChargePct: string;
  miningPremiumPct: string;
  minPlatformFeeMinor: string;
  maxPlatformFeeMinor: string;
  priority: string;
  effectiveFrom: string;
  effectiveTo: string;
  reason: string;
}

const EMPTY_DRAFT: DraftRule = {
  name: "",
  vertical: "",
  pricingBasis: "",
  customerConvenienceFeePct: "",
  supplierCommissionPct: "",
  operatorServiceChargePct: "",
  pdiChargeMinor: "",
  mobilisationChargePct: "",
  miningPremiumPct: "",
  minPlatformFeeMinor: "",
  maxPlatformFeeMinor: "",
  priority: "0",
  effectiveFrom: "",
  effectiveTo: "",
  reason: "",
};

function num(v: string): number | null {
  return v.trim() === "" ? null : Number(v);
}

function minor(v: string): string | null {
  return v.trim() === "" ? null : v.trim();
}

export default function PricingRulesPage() {
  const router = useRouter();
  const [rules, setRules] = useState<PricingRuleView[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [verticalFilter, setVerticalFilter] = useState("");
  const [draft, setDraft] = useState<DraftRule>(EMPTY_DRAFT);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const res = await api.pricingRules({ status: statusFilter || undefined, vertical: verticalFilter || undefined });
    setRules(res.items);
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
          setError("You do not have access to pricing rules — platform finance only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load pricing rules");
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

  const create = () =>
    run(async () => {
      // Server is authoritative: it validates currency, effective dates,
      // component ranges and effective-dated overlaps.
      await api.createPricingRule({
        name: draft.name.trim(),
        currencyCode: "NGN",
        vertical: draft.vertical || null,
        pricingBasis: draft.pricingBasis || null,
        customerConvenienceFeePct: num(draft.customerConvenienceFeePct),
        supplierCommissionPct: num(draft.supplierCommissionPct),
        operatorServiceChargePct: num(draft.operatorServiceChargePct),
        pdiChargeMinor: minor(draft.pdiChargeMinor),
        mobilisationChargePct: num(draft.mobilisationChargePct),
        miningPremiumPct: num(draft.miningPremiumPct),
        minPlatformFeeMinor: minor(draft.minPlatformFeeMinor),
        maxPlatformFeeMinor: minor(draft.maxPlatformFeeMinor),
        priority: draft.priority.trim() === "" ? 0 : Number(draft.priority),
        // Midnight local → ISO; effective dating is exclusive-free on the server.
        effectiveFrom: new Date(`${draft.effectiveFrom}T00:00:00`).toISOString(),
        effectiveTo: draft.effectiveTo ? new Date(`${draft.effectiveTo}T00:00:00`).toISOString() : null,
        reason: draft.reason.trim() || null,
      });
      setDraft(EMPTY_DRAFT);
      await load();
    }, "Pricing rule created as DRAFT.");

  const columns: LedgerColumn<PricingRuleView>[] = [
    { key: "name", header: "Rule", render: (r) => r.name },
    { key: "status", header: "Status", render: (r) => r.status },
    { key: "vertical", header: "Vertical", render: (r) => r.vertical ?? "All" },
    { key: "basis", header: "Basis", render: (r) => r.pricingBasis ?? "—" },
    { key: "cust", header: "Convenience", render: (r) => pctLabel(r.customerConvenienceFeePct) },
    { key: "supplier", header: "Supplier comm.", render: (r) => pctLabel(r.supplierCommissionPct) },
    { key: "operator", header: "Operator svc.", render: (r) => pctLabel(r.operatorServiceChargePct) },
    { key: "pdi", header: "PDI charge", render: (r) => money(r.pdiChargeMinor) },
    { key: "mobil", header: "Mobilisation", render: (r) => pctLabel(r.mobilisationChargePct) },
    { key: "mining", header: "Mining premium", render: (r) => pctLabel(r.miningPremiumPct) },
    { key: "min", header: "Min fee", render: (r) => money(r.minPlatformFeeMinor) },
    { key: "max", header: "Max fee", render: (r) => money(r.maxPlatformFeeMinor) },
    { key: "priority", header: "Priority", render: (r) => r.priority },
    { key: "from", header: "Effective from", render: (r) => new Date(r.effectiveFrom).toLocaleDateString() },
    { key: "to", header: "Effective to", render: (r) => (r.effectiveTo ? new Date(r.effectiveTo).toLocaleDateString() : "—") },
    {
      key: "actions",
      header: "",
      render: (r) => (
        <span style={{ display: "inline-flex", gap: 6 }}>
          {r.status === "DRAFT" ? (
            <button
              className="ghost"
              style={{ width: "auto", margin: 0, padding: "4px 8px" }}
              disabled={busy}
              onClick={() => run(async () => { await api.submitPricingRule(r.id); await load(); }, "Submitted for approval.")}
            >
              Submit
            </button>
          ) : null}
          {r.status === "PENDING_APPROVAL" ? (
            <button
              className="ghost"
              style={{ width: "auto", margin: 0, padding: "4px 8px" }}
              disabled={busy}
              onClick={() => run(async () => { await api.approvePricingRule(r.id, reason.trim() || undefined); await load(); }, "Rule activated.")}
            >
              Approve
            </button>
          ) : null}
          {r.status === "ACTIVE" ? (
            <button
              className="ghost"
              style={{ width: "auto", margin: 0, padding: "4px 8px" }}
              disabled={busy || reason.trim().length < 3}
              title="Enter a reason above to retire"
              onClick={() => run(async () => { await api.retirePricingRule(r.id, reason.trim()); await load(); }, "Rule retired (history preserved).")}
            >
              Retire
            </button>
          ) : null}
        </span>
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
        <h1>Pricing rules</h1>
        <span>effective-dated · maker-checker · never retroactive</span>
      </div>
      <p className="muted">
        <Link href="/ops">← Command centre</Link>
        {" · "}
        <Link href="/ops/finance/control-centre">Control centre</Link>
        {" · "}
        <Link href="/ops/finance/profitability">Booking profitability</Link>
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
            Status
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              {RULE_STATUS_OPTIONS.map((s) => (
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
          <label>
            Approval / retirement reason
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="required for retire (≥ 3 chars)" />
          </label>
          <button className="ghost" style={{ width: "auto" }} disabled={busy} onClick={() => run(load)}>
            Refresh
          </button>
        </div>
      </div>

      <div className="card">
        <h2>Create a future-dated rule</h2>
        <p className="muted">
          A rule change affects only <em>new</em> calculations. Stored quotes, bookings, payouts and reports keep the
          pricing snapshot captured when they were priced.
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
          <label>
            Name
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <label>
            Vertical
            <select value={draft.vertical} onChange={(e) => setDraft({ ...draft, vertical: e.target.value })}>
              <option value="">All</option>
              <option value="CONSTRUCTION">CONSTRUCTION</option>
              <option value="MINING">MINING</option>
            </select>
          </label>
          <label>
            Pricing basis
            <select value={draft.pricingBasis} onChange={(e) => setDraft({ ...draft, pricingBasis: e.target.value })}>
              {BASIS_OPTIONS.map((b) => (
                <option key={b} value={b}>
                  {b || "Any"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Customer convenience fee %
            <input type="number" step="0.01" value={draft.customerConvenienceFeePct} onChange={(e) => setDraft({ ...draft, customerConvenienceFeePct: e.target.value })} />
          </label>
          <label>
            Supplier commission %
            <input type="number" step="0.01" value={draft.supplierCommissionPct} onChange={(e) => setDraft({ ...draft, supplierCommissionPct: e.target.value })} />
          </label>
          <label>
            Operator service charge %
            <input type="number" step="0.01" value={draft.operatorServiceChargePct} onChange={(e) => setDraft({ ...draft, operatorServiceChargePct: e.target.value })} />
          </label>
          <label>
            PDI charge (kobo)
            <input value={draft.pdiChargeMinor} onChange={(e) => setDraft({ ...draft, pdiChargeMinor: e.target.value })} />
          </label>
          <label>
            Mobilisation charge %
            <input type="number" step="0.01" value={draft.mobilisationChargePct} onChange={(e) => setDraft({ ...draft, mobilisationChargePct: e.target.value })} />
          </label>
          <label>
            Mining premium %
            <input type="number" step="0.01" value={draft.miningPremiumPct} onChange={(e) => setDraft({ ...draft, miningPremiumPct: e.target.value })} />
          </label>
          <label>
            Min platform fee (kobo)
            <input value={draft.minPlatformFeeMinor} onChange={(e) => setDraft({ ...draft, minPlatformFeeMinor: e.target.value })} />
          </label>
          <label>
            Max platform fee (kobo)
            <input value={draft.maxPlatformFeeMinor} onChange={(e) => setDraft({ ...draft, maxPlatformFeeMinor: e.target.value })} />
          </label>
          <label>
            Priority
            <input type="number" value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value })} />
          </label>
          <label>
            Effective from
            <input type="date" value={draft.effectiveFrom} onChange={(e) => setDraft({ ...draft, effectiveFrom: e.target.value })} />
          </label>
          <label>
            Effective to (optional)
            <input type="date" value={draft.effectiveTo} onChange={(e) => setDraft({ ...draft, effectiveTo: e.target.value })} />
          </label>
          <label>
            Reason
            <input value={draft.reason} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} />
          </label>
        </div>
        <div style={{ marginTop: 12 }}>
          <button disabled={busy || draft.name.trim().length < 2 || !draft.effectiveFrom} onClick={create}>
            Create DRAFT rule
          </button>
        </div>
      </div>

      <div className="card">
        <h2>Rules ({rules.length})</h2>
        <ResponsiveLedgerTable
          ariaLabel="Pricing rules"
          columns={columns}
          rows={rules}
          rowKey={(r) => r.id}
          emptyMessage="No pricing rules match the current filter."
        />
      </div>
    </div>
  );
}
