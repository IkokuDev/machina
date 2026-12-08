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
  type ReconciliationDashboardView,
  type ReconciliationItemDetail,
  type ReconciliationItemView,
} from "@/lib/api";
import { ResponsiveLedgerTable, type LedgerColumn } from "@/components/ResponsiveLedgerTable";
import { isPresentationMode } from "@/lib/mode";

/**
 * Reconciliation console (hardening §8).
 *
 * Ingests external/internal statement lines (synthetic fixtures in Presentation
 * Mode) and matches them deterministically against the platform's own records.
 * Ambiguous matches become exceptions. A resolved item keeps its full history.
 */

function naira(minor: string | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

const STATUS_OPTIONS = ["UNMATCHED", "MATCHED", "PARTIAL", "EXCEPTION", "RESOLVED", "WAIVED"];
const SOURCE_OPTIONS = [
  "INTERNAL_LEDGER",
  "PAYMENT_PROVIDER",
  "BANK_STATEMENT",
  "PAYOUT_PROVIDER",
  "REFUND_PROVIDER",
  "TAX_RECORD",
];

export default function ReconciliationPage() {
  const router = useRouter();
  const [dashboard, setDashboard] = useState<ReconciliationDashboardView | null>(null);
  const [items, setItems] = useState<ReconciliationItemView[]>([]);
  const [statusFilter, setStatusFilter] = useState("EXCEPTION");
  const [importSource, setImportSource] = useState("PAYMENT_PROVIDER");

  const [selected, setSelected] = useState<ReconciliationItemDetail | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [assignee, setAssignee] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [dashRes, itemsRes] = await Promise.all([
      api.reconciliation(),
      api.reconciliationItems({ status: statusFilter || undefined, limit: 50 }),
    ]);
    setDashboard(dashRes);
    setItems(itemsRes.items);
  }, [statusFilter]);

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
          setError("You do not have access to reconciliation — platform finance only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load reconciliation");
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

  const open = (id: string) => run(async () => setSelected(await api.reconciliationItem(id)));

  const reloadSelected = async (id: string) => {
    setSelected(await api.reconciliationItem(id));
    await load();
  };

  const columns: LedgerColumn<ReconciliationItemView>[] = [
    { key: "source", header: "Source", render: (r) => r.sourceType },
    { key: "external", header: "External ref", render: (r) => r.externalReference ?? "—" },
    { key: "amount", header: "Amount", render: (r) => naira(r.amountMinor) },
    { key: "status", header: "Status", render: (r) => r.status },
    { key: "ageing", header: "Ageing", render: (r) => r.ageingBucket ?? "—" },
    { key: "assigned", header: "Assigned", render: (r) => r.assignedToUserId?.slice(0, 10) ?? "—" },
    {
      key: "actions",
      header: "",
      render: (r) => (
        <button className="ghost" style={{ width: "auto", margin: 0, padding: "4px 8px" }} onClick={() => open(r.id)}>
          Open
        </button>
      ),
    },
  ];

  if (loading) {
    return <div><p className="muted">Loading…</p></div>;
  }

  return (
    <div>
      <div className="brand">
        <h1>Reconciliation</h1>
        <span>matching · exceptions · suspense</span>
      </div>
      <p className="muted">
        <Link href="/ops">← Command centre</Link>
        {" · "}
        <Link href="/ops/finance">Finance</Link>
        {" · "}
        <Link href="/ops/finance/ledger">Ledger</Link>
        {" · "}
        <Link href="/ops/finance/exceptions">Exceptions</Link>
      </p>

      <div className="alert" role="note">
        <span className="alert-icon" aria-hidden>ℹ</span>
        <span>{LEDGER_DISCLAIMER}</span>
      </div>
      {isPresentationMode ? (
        <div className="alert" role="note">
          <span className="alert-icon" aria-hidden>ℹ</span>
          <span>Presentation Mode — imported reconciliation records are synthetic demonstration data.</span>
        </div>
      ) : null}

      {error ? <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div> : null}
      {notice ? <div className="alert" role="status"><span className="alert-icon" aria-hidden>✓</span><span>{notice}</span></div> : null}

      {dashboard ? (
        <div className="card">
          <h2>Dashboard</h2>
          <div className="row"><span className="k">Total records</span><span>{dashboard.totals.total}</span></div>
          {dashboard.totals.byStatus.map((s) => (
            <div className="row" key={s.status}><span className="k">{s.status}</span><span>{s.count}</span></div>
          ))}
          <div className="row"><span className="k">Assigned to me</span><span>{dashboard.assignedToMe}</span></div>
          <div className="row"><span className="k">High-value exceptions</span><span>{dashboard.highValueExceptions}</span></div>
          <div className="row"><span className="k">Suspense balance</span><span>{naira(dashboard.suspenseBalanceMinor)}</span></div>
          <div className="row"><span className="k">Last import</span><span>{dashboard.lastImportAt ? new Date(dashboard.lastImportAt).toLocaleString() : "—"}</span></div>
          <h3>Unmatched by currency</h3>
          {dashboard.unmatchedByCurrency.length === 0 ? <p className="muted">None.</p> : null}
          {dashboard.unmatchedByCurrency.map((u) => (
            <div className="row" key={u.currency}><span className="k">{u.currency} · {u.count} item(s)</span><span>{naira(u.amountMinor)}</span></div>
          ))}
          <h3>Ageing</h3>
          {dashboard.ageing.length === 0 ? <p className="muted">None.</p> : null}
          {dashboard.ageing.map((a) => (
            <div className="row" key={a.bucket}><span className="k">{a.bucket}</span><span>{a.count}</span></div>
          ))}
          <h3>Recent resolutions</h3>
          {dashboard.recentResolutions.length === 0 ? <p className="muted">None.</p> : null}
          {dashboard.recentResolutions.map((r) => (
            <div className="row" key={r.id}>
              <span className="k">{r.status}{r.resolutionReason ? <span className="muted"> — {r.resolutionReason}</span> : null}</span>
              <span className="muted">{r.resolvedAt ? new Date(r.resolvedAt).toLocaleString() : "—"}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="card">
        <h2>Import records</h2>
        <p className="muted">
          Load a batch of statement lines for matching. In Presentation Mode, synthetic fixtures are labelled and contain
          no realistic credentials.
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <label>
            Source
            <select value={importSource} onChange={(e) => setImportSource(e.target.value)}>
              {SOURCE_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                const result = await api.importReconciliation({ sourceType: importSource, mode: "synthetic" });
                setNotice(`Imported ${result.imported}: ${result.matched} matched, ${result.exceptions} exception(s), ${result.unmatched} unmatched.`);
                await load();
              })
            }
          >
            Import synthetic batch
          </button>
        </div>
      </div>

      <div className="card">
        <h2>Items</h2>
        <div className="row">
          <span className="k">
            <label>
              Status{" "}
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">Any</option>
                {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </span>
          <span>
            <button className="ghost" style={{ width: "auto" }} disabled={busy} onClick={() => run(load)}>Refresh</button>
          </span>
        </div>
        <ResponsiveLedgerTable
          ariaLabel="Reconciliation items"
          columns={columns}
          rows={items}
          rowKey={(r) => r.id}
          emptyMessage="No reconciliation items for the current filter."
        />
      </div>

      {selected ? (
        <div className="card">
          <h2>{selected.status} · {selected.sourceType}</h2>
          <div className="row"><span className="k">External ref</span><span>{selected.externalReference ?? "—"}</span></div>
          <div className="row"><span className="k">Internal ref</span><span>{selected.internalReference ?? "—"}</span></div>
          <div className="row"><span className="k">Amount</span><span>{naira(selected.amountMinor)} {selected.currencyCode ?? ""}</span></div>
          <div className="row"><span className="k">Assigned to</span><span>{selected.assignedToUserId ?? "—"}</span></div>
          {selected.exceptionType ? <div className="row"><span className="k">Exception</span><span>{selected.exceptionType}</span></div> : null}
          {selected.resolutionReason ? <div className="row"><span className="k">Resolution</span><span>{selected.resolutionReason}</span></div> : null}
          {selected.synthetic ? <div className="row"><span className="k">Data</span><span className="muted">Synthetic/demo</span></div> : null}

          <h3>Match explanation</h3>
          <pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>{JSON.stringify(selected.rawMetadataJson ?? {}, null, 2)}</pre>

          <h3>History</h3>
          {selected.events.map((ev) => (
            <div className="row" key={ev.id}>
              <span className="k">
                {ev.eventType}
                {ev.fromStatus ? ` (${ev.fromStatus} → ${ev.toStatus})` : ""}
                {ev.reason ? <span className="muted"> — {ev.reason}</span> : null}
              </span>
              <span className="muted">{new Date(ev.occurredAt).toLocaleString()}</span>
            </div>
          ))}

          <h3>Actions</h3>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input placeholder="Assign to user ID" value={assignee} onChange={(e) => setAssignee(e.target.value)} />
            <button
              className="ghost"
              disabled={busy || assignee.trim().length === 0}
              onClick={() => run(async () => { await api.assignReconciliationItem(selected.id, assignee.trim()); await reloadSelected(selected.id); }, "Assigned.")}
            >
              Assign
            </button>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 8 }}>
            <input placeholder="Internal note" value={note} onChange={(e) => setNote(e.target.value)} />
            <button
              className="ghost"
              disabled={busy || note.trim().length < 2}
              onClick={() => run(async () => { await api.noteReconciliationItem(selected.id, note.trim()); setNote(""); await reloadSelected(selected.id); }, "Note added.")}
            >
              Add note
            </button>
          </div>
          <div style={{ marginTop: 8 }}>
            <input placeholder="Resolution / waiver reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} style={{ width: "100%" }} />
            <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
              <button
                disabled={busy || reason.trim().length < 3 || selected.status === "RESOLVED" || selected.status === "WAIVED"}
                onClick={() => run(async () => { await api.resolveReconciliationItem(selected.id, reason.trim()); setReason(""); await reloadSelected(selected.id); }, "Item resolved.")}
              >
                Resolve
              </button>
              <button
                className="ghost"
                disabled={busy || reason.trim().length < 3 || selected.status === "WAIVED"}
                onClick={() => run(async () => { await api.waiveReconciliationItem(selected.id, reason.trim()); setReason(""); await reloadSelected(selected.id); }, "Item waived.")}
              >
                Waive
              </button>
              <button className="ghost" onClick={() => setSelected(null)}>Close</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
