"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type BackgroundJobView } from "@/lib/api";

/**
 * Background-jobs console (Workstream B). Lets operations see the durable queue,
 * clear a dead-letter and re-drive work without engineering help.
 */

const STATUS_FILTERS = ["ALL", "DEAD_LETTER", "FAILED", "RUNNING", "PENDING", "SUCCEEDED"] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

function fmt(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-NG", { dateStyle: "short", timeStyle: "short" });
}

function statusClass(status: string): string {
  if (status === "DEAD_LETTER" || status === "FAILED") return "error";
  return "";
}

export default function JobsPage() {
  const router = useRouter();
  const [items, setItems] = useState<BackgroundJobView[]>([]);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState<StatusFilter>("ALL");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (status: StatusFilter) => {
    const res = await api.jobs(status === "ALL" ? { limit: 100 } : { status, limit: 100 });
    setItems(res.items);
    setStats(res.stats);
  }, []);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void (async () => {
      try {
        await load("ALL");
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          clearTokens();
          router.replace("/login");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load the job queue");
      } finally {
        setLoading(false);
      }
    })();
  }, [router, load]);

  async function run(fn: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? `${e.message}${e.code ? ` (${e.code})` : ""}` : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  function applyFilter(next: StatusFilter) {
    setFilter(next);
    void run(() => load(next));
  }

  if (loading) {
    return <div><p className="muted">Loading…</p></div>;
  }

  return (
    <div>
      <div className="brand">
        <h1>Background jobs</h1>
        <span>queue · retries · dead-letters</span>
      </div>
      <p className="muted"><Link href="/ops">← Back to operations board</Link></p>

      {error ? <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div> : null}

      <div className="card">
        <h2>Queue health</h2>
        <div className="row">
          {Object.keys(stats).length === 0 ? <span className="muted">No jobs recorded yet.</span> : null}
          {Object.entries(stats).map(([status, count]) => (
            <span className="pill" key={status}>{status}: {count}</span>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button
            disabled={busy}
            onClick={() => run(async () => { const r = await api.runJobs(); await load(filter); if (r.processed === 0) setError(null); })}
          >
            Run now
          </button>
          <button className="ghost" disabled={busy} onClick={() => run(() => load(filter))}>Refresh</button>
        </div>
      </div>

      <div className="card">
        <h2>Jobs</h2>
        <div className="tabs" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          {STATUS_FILTERS.map((s) => (
            <button
              key={s}
              className={s === filter ? "btn sm" : "ghost"}
              style={{ width: "auto", margin: 0, padding: "4px 10px" }}
              disabled={busy}
              onClick={() => applyFilter(s)}
            >
              {s}
            </button>
          ))}
        </div>

        {items.length === 0 ? <p className="muted">No jobs match this filter.</p> : null}

        {items.map((job) => (
          <div className="card" key={job.id} style={{ marginTop: 8 }}>
            <div className="row">
              <span className="k">{job.type}</span>
              <span className={statusClass(job.status)}>{job.status}</span>
            </div>
            <div className="row">
              <span className="k">Attempts</span>
              <span>{job.attempts}/{job.maxAttempts}</span>
            </div>
            <div className="row"><span className="k">Run at</span><span>{fmt(job.runAt)}</span></div>
            <div className="row"><span className="k">Created</span><span>{fmt(job.createdAt)}</span></div>
            {job.lastError ? <div className="row"><span className="k">Last error</span><span className="error">{job.lastError}</span></div> : null}
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button
                className="ghost"
                style={{ width: "auto", margin: 0, padding: "4px 10px" }}
                disabled={busy || job.status === "RUNNING"}
                onClick={() => run(async () => { await api.retryJob(job.id); await load(filter); })}
              >
                Retry
              </button>
              {job.status !== "RUNNING" ? (
                <button
                  className="ghost"
                  style={{ width: "auto", margin: 0, padding: "4px 10px" }}
                  disabled={busy}
                  onClick={() => run(async () => { await api.cancelJob(job.id); await load(filter); })}
                >
                  Cancel
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
