"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type AdminCompliance } from "@/lib/api";

/**
 * Compliance workstation (Workstream D): the supplier verification queue and the
 * document review queue, actioned in place.
 */

export default function CompliancePage() {
  const router = useRouter();
  const [data, setData] = useState<AdminCompliance | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setData(await api.adminCompliance());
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
          setError("You do not have access to the compliance workstation — platform staff only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load the compliance workstation");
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

  if (loading) {
    return <div><p className="muted">Loading…</p></div>;
  }

  return (
    <div>
      <div className="brand">
        <h1>Compliance</h1>
        <span>supplier verification · document review</span>
      </div>
      <p className="muted"><Link href="/ops">← Command centre</Link></p>

      {error ? <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div> : null}

      {data ? (
        <>
          <div className="card">
            <h2>Suppliers awaiting verification ({data.suppliers.count})</h2>
            {data.suppliers.items.length === 0 ? <p className="muted">No suppliers waiting.</p> : null}
            {data.suppliers.items.map((s) => (
              <div className="card" key={s.id} style={{ marginTop: 8 }}>
                <div className="row">
                  <span className="k">{s.displayName} · {s.type}</span>
                  <span className="muted">{s.organisationName}</span>
                </div>
                <div className="row">
                  <span className="k">Assets</span>
                  <span className="muted">
                    {s.machines} machine(s) · {s.operators} operator(s) · {s.lowbeds} lowbed(s) · {s.documents} document(s)
                  </span>
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <button
                    disabled={busy}
                    onClick={() => run(async () => { await api.verifySupplier(s.id, "VERIFIED"); await load(); })}
                  >
                    Verify
                  </button>
                  <button
                    className="ghost"
                    disabled={busy}
                    onClick={() => run(async () => { await api.verifySupplier(s.id, "REJECTED", "Rejected via compliance workstation"); await load(); })}
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="card">
            <h2>Documents awaiting review ({data.documents.count})</h2>
            {data.documents.items.length === 0 ? <p className="muted">No documents waiting.</p> : null}
            {data.documents.items.map((d) => (
              <div className="row" key={d.id}>
                <span className="k">
                  {d.docCode}
                  {d.number ? ` · ${d.number}` : ""} · <span className="muted">{d.supplierName}</span>
                </span>
                <span style={{ display: "flex", gap: 8 }}>
                  <button
                    className="ghost"
                    style={{ width: "auto", margin: 0, padding: "4px 8px" }}
                    disabled={busy}
                    onClick={() => run(async () => { await api.reviewDocument(d.id, "APPROVED"); await load(); })}
                  >
                    Approve
                  </button>
                  <button
                    className="ghost"
                    style={{ width: "auto", margin: 0, padding: "4px 8px" }}
                    disabled={busy}
                    onClick={() => run(async () => { await api.reviewDocument(d.id, "REJECTED", "Rejected via compliance workstation"); await load(); })}
                  >
                    Reject
                  </button>
                </span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
