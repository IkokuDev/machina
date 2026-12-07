"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type ObservabilityBoard, type SignalSeverity } from "@/lib/api";

/**
 * Observability board (Workstream H). The operational counterpart of the
 * exception queue: every signal is scored ok / warning / critical from live
 * metrics and the transactional tables, so an operator can see what is unhealthy
 * without reading a dashboard query.
 */

const SEVERITY_COLOR: Record<SignalSeverity, string> = {
  critical: "var(--color-danger)",
  warning: "var(--color-warning)",
  ok: "var(--color-success)",
};

const REFRESH_MS = 30_000;

function fmt(iso: string): string {
  return new Date(iso).toLocaleString("en-NG", { dateStyle: "short", timeStyle: "medium" });
}

export default function ObservabilityPage() {
  const router = useRouter();
  const [board, setBoard] = useState<ObservabilityBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setBoard(await api.observability());
  }, []);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    let active = true;
    void (async () => {
      try {
        await load();
      } catch (e) {
        if (!active) return;
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          clearTokens();
          router.replace("/login");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load the observability board");
      } finally {
        if (active) setLoading(false);
      }
    })();
    const timer = setInterval(() => {
      void load().catch(() => undefined);
    }, REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [router, load]);

  async function refresh() {
    setError(null);
    try {
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Refresh failed");
    }
  }

  if (loading) {
    return <div><p className="muted">Loading…</p></div>;
  }

  return (
    <div>
      <div className="brand">
        <h1>Observability</h1>
        <span>health · metrics · alerting</span>
      </div>
      <p className="muted">
        <Link href="/ops">← Back to command centre</Link>
        {" · "}
        <Link href="/ops/jobs">Background jobs</Link>
        {board ? <span> · refreshed {fmt(board.generatedAt)}</span> : null}
      </p>

      {error ? <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div> : null}

      {board ? (
        <>
          <div className="card">
            <h2>Signals</h2>
            <div className="row">
              <span className="pill" style={{ color: SEVERITY_COLOR.critical }}>critical: {board.summary.critical}</span>
              <span className="pill" style={{ color: SEVERITY_COLOR.warning }}>warning: {board.summary.warning}</span>
              <span className="pill" style={{ color: SEVERITY_COLOR.ok }}>ok: {board.summary.ok}</span>
            </div>
            <div style={{ marginTop: 8 }}>
              <button className="ghost" onClick={() => void refresh()}>Refresh</button>
            </div>
          </div>

          <div className="card">
            <h2>Health signals</h2>
            {board.signals.map((s) => (
              <div className="row" key={s.key}>
                <span className="k">
                  <span style={{ color: SEVERITY_COLOR[s.severity], fontWeight: 600 }}>{s.severity}</span>
                  {" · "}
                  {s.label}
                  <span className="muted"> — {s.detail}</span>
                </span>
                <span>
                  <span className="k">{s.value}</span>
                  {s.href ? (
                    <Link
                      href={s.href}
                      className="ghost"
                      style={{ margin: "0 0 0 8px", padding: "4px 8px" }}
                    >
                      Open
                    </Link>
                  ) : null}
                </span>
              </div>
            ))}
          </div>

          <div className="card">
            <h2>Queue depth</h2>
            <div className="row">
              {Object.entries(board.queue).map(([status, count]) => (
                <span className="pill" key={status}>{status}: {count}</span>
              ))}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
