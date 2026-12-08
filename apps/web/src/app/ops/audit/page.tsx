"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  api,
  ApiError,
  clearTokens,
  getAccessToken,
  type AuditEventView,
  type SuspiciousAlertView,
} from "@/lib/api";
import { ResponsiveLedgerTable, type LedgerColumn } from "@/components/ResponsiveLedgerTable";
import { isPresentationMode } from "@/lib/mode";

/**
 * Audit trail console (hardening §5).
 *
 * Append-only: there is no edit or delete — only search, an audited export and
 * the deterministic suspicious-action alerts. Every read is bounded and
 * paginated on the server.
 */

const OUTCOME_COLOR: Record<string, string> = {
  SUCCESS: "var(--color-success)",
  FAILURE: "var(--color-danger)",
  DENIED: "var(--color-danger)",
  PENDING: "var(--color-warning)",
};

interface Filters {
  actorUserId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: string;
  source: string;
  providerReference: string;
  correlationId: string;
  from: string;
  to: string;
}

const EMPTY_FILTERS: Filters = {
  actorUserId: "",
  action: "",
  resourceType: "",
  resourceId: "",
  outcome: "",
  source: "",
  providerReference: "",
  correlationId: "",
  from: "",
  to: "",
};

export default function AuditPage() {
  const router = useRouter();
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [events, setEvents] = useState<AuditEventView[]>([]);
  const [alerts, setAlerts] = useState<SuspiciousAlertView[]>([]);
  const [selected, setSelected] = useState<AuditEventView | null>(null);
  const [alertReason, setAlertReason] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [eventsRes, alertsRes] = await Promise.all([
      api.auditEvents({
        actorUserId: filters.actorUserId || undefined,
        action: filters.action || undefined,
        resourceType: filters.resourceType || undefined,
        resourceId: filters.resourceId || undefined,
        outcome: filters.outcome || undefined,
        source: filters.source || undefined,
        providerReference: filters.providerReference || undefined,
        correlationId: filters.correlationId || undefined,
        from: filters.from ? new Date(filters.from).toISOString() : undefined,
        to: filters.to ? new Date(filters.to).toISOString() : undefined,
        limit: 50,
      }),
      api.alerts({ limit: 25 }).catch(() => ({ items: [], nextCursor: null })),
    ]);
    setEvents(eventsRes.items);
    setAlerts(alertsRes.items);
  }, [filters]);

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
          setError("You do not have access to the audit console.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load the audit trail");
      } finally {
        setLoading(false);
      }
    })();
    // Initial load only; subsequent searches are explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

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

  const columns: LedgerColumn<AuditEventView>[] = [
    { key: "time", header: "Time", render: (r) => new Date(r.createdAt).toLocaleString() },
    { key: "action", header: "Action", render: (r) => r.action },
    {
      key: "outcome",
      header: "Outcome",
      render: (r) => <span style={{ color: OUTCOME_COLOR[r.outcome] ?? "inherit", fontWeight: 600 }}>{r.outcome}</span>,
    },
    { key: "actor", header: "Actor", render: (r) => r.actorUserId?.slice(0, 10) ?? "system" },
    { key: "resource", header: "Resource", render: (r) => `${r.resourceType ?? r.entityType} · ${(r.resourceId ?? r.entityId).slice(0, 10)}…` },
    { key: "source", header: "Source", render: (r) => r.source },
    {
      key: "actions",
      header: "",
      render: (r) => (
        <button className="ghost" style={{ width: "auto", margin: 0, padding: "4px 8px" }} onClick={() => setSelected(r)}>
          View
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
        <h1>Audit trail</h1>
        <span>append-only · searchable · exportable</span>
      </div>
      <p className="muted">
        <Link href="/ops">← Command centre</Link>
        {" · "}
        <Link href="/ops/approvals">Approvals</Link>
        {" · "}
        <Link href="/ops/finance/ledger">Ledger</Link>
      </p>

      {isPresentationMode ? (
        <div className="alert" role="note">
          <span className="alert-icon" aria-hidden>ℹ</span>
          <span>Presentation Mode — audit rows shown here are synthetic demonstration data.</span>
        </div>
      ) : null}

      {error ? <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div> : null}
      {notice ? <div className="alert" role="status"><span className="alert-icon" aria-hidden>✓</span><span>{notice}</span></div> : null}

      <div className="card">
        <h2>Search</h2>
        <p className="muted">Records are append-only and cannot be edited or deleted.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
          <label>Actor user ID<input value={filters.actorUserId} onChange={(e) => setFilters({ ...filters, actorUserId: e.target.value })} /></label>
          <label>Action<input value={filters.action} onChange={(e) => setFilters({ ...filters, action: e.target.value })} /></label>
          <label>Resource type<input value={filters.resourceType} onChange={(e) => setFilters({ ...filters, resourceType: e.target.value })} /></label>
          <label>Resource ID<input value={filters.resourceId} onChange={(e) => setFilters({ ...filters, resourceId: e.target.value })} /></label>
          <label>
            Outcome
            <select value={filters.outcome} onChange={(e) => setFilters({ ...filters, outcome: e.target.value })}>
              <option value="">Any</option>
              <option value="SUCCESS">SUCCESS</option>
              <option value="FAILURE">FAILURE</option>
              <option value="DENIED">DENIED</option>
              <option value="PENDING">PENDING</option>
            </select>
          </label>
          <label>
            Source
            <select value={filters.source} onChange={(e) => setFilters({ ...filters, source: e.target.value })}>
              <option value="">Any</option>
              <option value="ADMIN_UI">ADMIN_UI</option>
              <option value="API">API</option>
              <option value="JOB">JOB</option>
              <option value="WEBHOOK">WEBHOOK</option>
              <option value="SYSTEM">SYSTEM</option>
            </select>
          </label>
          <label>Provider reference<input value={filters.providerReference} onChange={(e) => setFilters({ ...filters, providerReference: e.target.value })} /></label>
          <label>Correlation ID<input value={filters.correlationId} onChange={(e) => setFilters({ ...filters, correlationId: e.target.value })} /></label>
          <label>From<input type="datetime-local" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} /></label>
          <label>To<input type="datetime-local" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></label>
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
          <button disabled={busy} onClick={() => run(load)}>Search</button>
          <button className="ghost" disabled={busy} onClick={() => run(async () => { setFilters(EMPTY_FILTERS); })}>Clear</button>
          <button
            className="ghost"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const result = await api.exportAuditEvents({ action: filters.action || undefined, limit: 500 });
                setNotice(`Exported ${result.count} audit events (this export was itself logged).`);
              })
            }
          >
            Export (audited)
          </button>
        </div>
      </div>

      <div className="card">
        <h2>Results</h2>
        <ResponsiveLedgerTable
          ariaLabel="Audit events"
          columns={columns}
          rows={events}
          rowKey={(r) => r.id}
          emptyMessage="No audit events match the current filters."
        />
      </div>

      {selected ? (
        <div className="card">
          <h2>{selected.action} · {selected.outcome}</h2>
          <div className="row"><span className="k">When</span><span>{new Date(selected.createdAt).toLocaleString()}</span></div>
          <div className="row"><span className="k">Actor</span><span>{selected.actorUserId ?? "system"}{selected.actorRole ? ` · ${selected.actorRole}` : ""}</span></div>
          <div className="row"><span className="k">Resource</span><span>{selected.resourceType ?? selected.entityType} · {selected.resourceId ?? selected.entityId}</span></div>
          <div className="row"><span className="k">Source</span><span>{selected.source}{selected.sourceChannel ? ` · ${selected.sourceChannel}` : ""}</span></div>
          {selected.reason ? <div className="row"><span className="k">Reason</span><span>{selected.reason}</span></div> : null}
          {selected.providerReference ? <div className="row"><span className="k">Provider reference</span><span>{selected.providerReference}</span></div> : null}
          {selected.correlationId ? <div className="row"><span className="k">Correlation ID</span><span>{selected.correlationId}</span></div> : null}

          <h3>Before / after</h3>
          <div className="row" style={{ alignItems: "flex-start" }}>
            <span className="k">Before</span>
            <span><pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>{JSON.stringify(selected.beforeJson ?? {}, null, 2)}</pre></span>
          </div>
          <div className="row" style={{ alignItems: "flex-start" }}>
            <span className="k">After</span>
            <span><pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>{JSON.stringify(selected.afterJson ?? {}, null, 2)}</pre></span>
          </div>
          <p className="muted">Sensitive values are redacted before they are stored.</p>
          <button className="ghost" style={{ width: "auto" }} onClick={() => setSelected(null)}>Close</button>
        </div>
      ) : null}

      <div className="card">
        <h2>Suspicious-action alerts ({alerts.length})</h2>
        <div className="row">
          <span className="k">Deterministic rules over the audit stream.</span>
          <span>
            <button
              className="ghost"
              style={{ width: "auto" }}
              disabled={busy}
              onClick={() => run(async () => {
                const result = await api.evaluateAlerts();
                setNotice(`Evaluated — ${result.created} new alert(s), ${result.findings.length} finding(s).`);
                await load();
              })}
            >
              Evaluate now
            </button>
          </span>
        </div>
        {alerts.length === 0 ? <p className="muted">No alerts.</p> : null}
        {alerts.map((a) => (
          <div className="row" key={a.id}>
            <span className="k">
              <span style={{ color: a.severity === "critical" ? "var(--color-danger)" : "var(--color-warning)", fontWeight: 600 }}>
                {a.severity}
              </span>
              {" · "}
              {a.rule}
              <span className="muted"> — {a.message} ({a.status})</span>
            </span>
            <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input
                placeholder="Resolution reason"
                value={alertReason[a.id] ?? ""}
                onChange={(e) => setAlertReason({ ...alertReason, [a.id]: e.target.value })}
              />
              <button
                className="ghost"
                style={{ width: "auto" }}
                disabled={busy || (alertReason[a.id] ?? "").trim().length < 3 || a.status !== "OPEN"}
                onClick={() =>
                  run(async () => {
                    await api.resolveAlert(a.id, (alertReason[a.id] ?? "").trim());
                    setAlertReason({ ...alertReason, [a.id]: "" });
                    await load();
                  }, "Alert resolved.")
                }
              >
                Resolve
              </button>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
