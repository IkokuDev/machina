"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  api,
  ApiError,
  clearTokens,
  getAccessToken,
  type AdminControlsSummary,
  type ApprovalDetail,
  type ApprovalListItem,
} from "@/lib/api";
import { ResponsiveLedgerTable, type LedgerColumn } from "@/components/ResponsiveLedgerTable";
import { isPresentationMode } from "@/lib/mode";

/**
 * Maker-checker approval queue (hardening §4).
 *
 * A maker raises a sensitive action; a *different* authorised checker approves
 * or rejects it. The queue shows the initiator, ageing, risk and proposed
 * before/after values (masked by default). The server enforces the separation —
 * this screen only surfaces the buttons the caller may actually use.
 */

const RISK_COLOR: Record<string, string> = {
  high: "var(--color-danger)",
  medium: "var(--color-warning)",
  low: "var(--color-info)",
};

function ageLabel(iso: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / (60 * 24))}d`;
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    /* clipboard unavailable — the value is still visible on screen */
  }
}

export default function ApprovalsPage() {
  const router = useRouter();
  const [summary, setSummary] = useState<AdminControlsSummary | null>(null);
  const [rows, setRows] = useState<ApprovalListItem[]>([]);
  const [pendingOnly, setPendingOnly] = useState(true);
  const [selected, setSelected] = useState<ApprovalDetail | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [summaryRes, listRes] = await Promise.all([
      api.adminControls().catch(() => null),
      api.approvals({ status: pendingOnly ? "PENDING" : undefined, limit: 50 }),
    ]);
    setSummary(summaryRes);
    setRows(listRes.items);
  }, [pendingOnly]);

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
          setError("You do not have access to the approval queue — platform finance/admin only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load approvals");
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
      setError(
        e instanceof ApiError ? `${e.message}${e.code ? ` (${e.code})` : ""}` : "Action failed",
      );
    } finally {
      setBusy(false);
    }
  }

  const open = (id: string) => run(async () => setSelected(await api.approval(id)));

  const columns: LedgerColumn<ApprovalListItem>[] = [
    { key: "actionType", header: "Action", render: (r) => r.actionType },
    { key: "resource", header: "Resource", render: (r) => `${r.resourceType} · ${r.resourceId.slice(0, 10)}…` },
    { key: "initiator", header: "Initiator", render: (r) => r.requestedById?.slice(0, 10) ?? "—" },
    { key: "age", header: "Age", render: (r) => ageLabel(r.requestedAt) },
    {
      key: "risk",
      header: "Risk",
      render: (r) => <span style={{ color: RISK_COLOR[r.risk] ?? "inherit", fontWeight: 600 }}>{r.risk}</span>,
    },
    { key: "status", header: "Status", render: (r) => r.status },
    { key: "reason", header: "Reason", render: (r) => r.reason ?? "—" },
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

  const canDecide =
    selected?.status === "PENDING";

  if (loading) {
    return <div><p className="muted">Loading…</p></div>;
  }

  return (
    <div>
      <div className="brand">
        <h1>Approvals</h1>
        <span>maker-checker · dual authorisation</span>
      </div>
      <p className="muted">
        <Link href="/ops">← Command centre</Link>
        {" · "}
        <Link href="/ops/finance">Finance</Link>
        {" · "}
        <Link href="/ops/audit">Audit</Link>
      </p>

      {isPresentationMode ? (
        <div className="alert" role="note">
          <span className="alert-icon" aria-hidden>ℹ</span>
          <span>Presentation Mode — approval records here are synthetic demonstration data.</span>
        </div>
      ) : null}

      {error ? <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div> : null}
      {notice ? <div className="alert" role="status"><span className="alert-icon" aria-hidden>✓</span><span>{notice}</span></div> : null}

      <div className="card">
        <h2>Queue</h2>
        {summary?.cards.approvals ? (
          <div className="row">
            <span className="k">Pending</span>
            <span>
              {summary.cards.approvals.pending}
              {summary.cards.approvals.ageing > 0
                ? ` · ${summary.cards.approvals.ageing} ageing beyond ${summary.cards.approvals.ageingBeyondHours}h`
                : ""}
            </span>
          </div>
        ) : null}
        <div className="row">
          <span className="k">
            <label>
              <input type="checkbox" checked={pendingOnly} onChange={(e) => setPendingOnly(e.target.checked)} />{" "}
              Pending only
            </label>
          </span>
          <span>
            <button className="ghost" style={{ width: "auto" }} disabled={busy} onClick={() => run(load)}>
              Refresh
            </button>
          </span>
        </div>

        <ResponsiveLedgerTable
          ariaLabel="Approval requests"
          columns={columns}
          rows={rows}
          rowKey={(r) => r.id}
          emptyMessage="No approval requests."
        />
      </div>

      {selected ? (
        <div className="card">
          <h2>
            {selected.actionType} · {selected.status}
            {selected.risk ? <span className="muted"> · risk {selected.risk}</span> : null}
          </h2>
          <div className="row"><span className="k">Target</span><span>{selected.resourceType} · {selected.resourceId}</span></div>
          <div className="row"><span className="k">Initiated by</span><span>{selected.requestedById ?? "—"}</span></div>
          <div className="row"><span className="k">Reason</span><span>{selected.reason ?? "—"}</span></div>
          {selected.decisionReason ? (
            <div className="row"><span className="k">Decision reason</span><span>{selected.decisionReason}</span></div>
          ) : null}
          {selected.providerReference ? (
            <div className="row"><span className="k">Provider reference</span><span>{selected.providerReference}</span></div>
          ) : null}

          <h3>Proposed change (before → after)</h3>
          <div className="row" style={{ alignItems: "flex-start" }}>
            <span className="k">Before</span>
            <span>
              <pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>
                {JSON.stringify(selected.beforeSnapshotJson ?? {}, null, 2)}
              </pre>
            </span>
          </div>
          <div className="row" style={{ alignItems: "flex-start" }}>
            <span className="k">After</span>
            <span>
              <pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>
                {JSON.stringify(selected.afterSnapshotJson ?? {}, null, 2)}
              </pre>
            </span>
          </div>
          <p className="muted">Sensitive values are masked unless you hold the reveal permission.</p>

          <h3>History</h3>
          {selected.events.length === 0 ? <p className="muted">No history.</p> : null}
          {selected.events.map((ev) => (
            <div className="row" key={ev.id}>
              <span className="k">
                {ev.eventType}
                {ev.actorRole ? <span className="muted"> · {ev.actorRole}</span> : null}
                {ev.reason ? <span className="muted"> — {ev.reason}</span> : null}
              </span>
              <span className="muted">{new Date(ev.occurredAt).toLocaleString()}</span>
            </div>
          ))}

          {canDecide ? (
            <>
              <h3>Decision</h3>
              <p className="muted">
                You cannot decide a request you raised — the server rejects self-approval. A rejection needs a reason.
              </p>
              <textarea
                rows={2}
                placeholder="Reason (required to reject)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                style={{ width: "100%" }}
              />
              <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const updated = await api.approveApproval(selected.id, reason || undefined);
                      setSelected(updated);
                      setReason("");
                      await load();
                    }, "Request approved.")
                  }
                >
                  Approve
                </button>
                <button
                  className="ghost"
                  disabled={busy || reason.trim().length < 3}
                  onClick={() =>
                    run(async () => {
                      const updated = await api.rejectApproval(selected.id, reason.trim());
                      setSelected(updated);
                      setReason("");
                      await load();
                    }, "Request rejected.")
                  }
                >
                  Reject
                </button>
                <button
                  className="ghost"
                  disabled={busy || reason.trim().length < 3}
                  onClick={() =>
                    run(async () => {
                      const updated = await api.cancelApproval(selected.id, reason.trim());
                      setSelected(updated);
                      setReason("");
                      await load();
                    }, "Request cancelled.")
                  }
                >
                  Cancel
                </button>
                <button
                  className="ghost"
                  disabled={busy}
                  onClick={() => void copyText(selected.id)}
                >
                  Copy request ID
                </button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
