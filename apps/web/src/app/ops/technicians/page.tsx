"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type TechnicianProfileView } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";

/**
 * Operations technician review (pilot hardening, Part 3 §8).
 *
 * The operations-facing queue for reviewing self-onboarded PDI technicians:
 * see submitted applications and credentials, and approve, reject or suspend —
 * each with a recorded reason and an append-only audit event. Verifying is what
 * makes a technician selectable; suspend/reject removes them from inventory
 * without deleting their history.
 */

const FILTERS: { key: string; label: string }[] = [
  { key: "PENDING_VERIFICATION", label: "Awaiting review" },
  { key: "DRAFT", label: "Draft" },
  { key: "VERIFIED", label: "Verified" },
  { key: "REJECTED", label: "Rejected" },
  { key: "SUSPENDED", label: "Suspended" },
];

function naira(minor: string | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

export default function OpsTechniciansPage() {
  const router = useRouter();
  const [status, setStatus] = useState("PENDING_VERIFICATION");
  const [items, setItems] = useState<TechnicianProfileView[] | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (filter: string) => {
    const res = await api.supplyTechnicians(filter ? { status: filter } : {});
    setItems(res.items);
  }, []);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void (async () => {
      try {
        await load(status);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          clearTokens();
          router.replace("/login");
          return;
        }
        if (e instanceof ApiError && e.status === 403) {
          setError("You do not have access — platform staff only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load the technician queue");
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router, status]);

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

  function decide(id: string, decision: "VERIFIED" | "REJECTED" | "SUSPENDED") {
    return run(async () => {
      await api.verifyTechnician(id, decision, reasons[id] || undefined);
      await load(status);
    });
  }

  if (loading) {
    return <div><p className="muted">Loading…</p></div>;
  }

  return (
    <div>
      <div className="brand">
        <h1>PDI technicians</h1>
        <span>verification &amp; publication</span>
      </div>
      <p className="muted">
        <Link href="/ops">← Command centre</Link>
        {" · "}
        <Link href="/ops/compliance">Compliance</Link>
      </p>

      {error ? <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div> : null}

      <div className="card">
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {FILTERS.map((f) => (
            <button
              key={f.key}
              className={`tab ${status === f.key ? "active" : ""}`}
              style={{ width: "auto" }}
              onClick={() => setStatus(f.key)}
              disabled={busy}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        <h2>{FILTERS.find((f) => f.key === status)?.label ?? status} ({items?.length ?? 0})</h2>
        {items && items.length === 0 ? <p className="muted">No technicians in this state.</p> : null}
        {items?.map((t) => (
          <div className="card" key={t.id} style={{ marginTop: 8 }}>
            <div className="item-head">
              <div>
                <strong>{t.fullName}</strong>
                <div className="muted">
                  {t.phoneE164} · PDI fee {naira(t.pdiFeeMinor)}
                  {t.createdAt ? ` · applied ${t.createdAt.slice(0, 10)}` : ""}
                </div>
              </div>
              <StatusBadge status={t.status} category="verification" />
            </div>

            <div className="row">
              <span className="k">Service areas</span>
              <span>
                {t.serviceAreas.length === 0
                  ? <span className="muted">none set</span>
                  : t.serviceAreas.map((s) => (
                      <span className="pill" key={s.serviceArea.code}>{s.serviceArea.name}</span>
                    ))}
              </span>
            </div>

            <div className="row" style={{ alignItems: "flex-start" }}>
              <span className="k">Credentials</span>
              <span style={{ textAlign: "right" }}>
                {t.credentials.length === 0 ? (
                  <span className="muted">none recorded</span>
                ) : (
                  t.credentials.map((c) => (
                    <div key={c.id} className="muted" style={{ fontSize: "0.8rem" }}>
                      {c.credentialType}
                      {c.number ? ` · ${c.number}` : ""}
                      {c.expiresAt ? ` · expires ${c.expiresAt.slice(0, 10)}` : ""} ·{" "}
                      <StatusBadge status={c.status} category="document" />
                    </div>
                  ))
                )}
              </span>
            </div>

            {t.status !== "VERIFIED" ? (
              <>
                <input
                  style={{ marginTop: 8 }}
                  placeholder="Reason (recorded with the decision)"
                  value={reasons[t.id] ?? ""}
                  onChange={(e) => setReasons({ ...reasons, [t.id]: e.target.value })}
                />
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <button disabled={busy} onClick={() => decide(t.id, "VERIFIED")}>
                    Verify &amp; publish
                  </button>
                  <button className="ghost" disabled={busy} onClick={() => decide(t.id, "REJECTED")}>
                    Reject
                  </button>
                  <button className="ghost" disabled={busy} onClick={() => decide(t.id, "SUSPENDED")}>
                    Suspend
                  </button>
                </div>
              </>
            ) : (
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <input
                  style={{ flex: 1 }}
                  placeholder="Reason (recorded with the decision)"
                  value={reasons[t.id] ?? ""}
                  onChange={(e) => setReasons({ ...reasons, [t.id]: e.target.value })}
                />
                <button className="ghost" disabled={busy} onClick={() => decide(t.id, "SUSPENDED")}>
                  Suspend
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
