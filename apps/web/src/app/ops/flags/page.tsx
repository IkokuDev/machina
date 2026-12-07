"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type FlagScopeType, type FlagView } from "@/lib/api";

/**
 * Feature-flag console (Workstream I). Platform staff can roll a behaviour out
 * progressively (per-scope overrides + percentage), switch it off instantly with
 * the kill switch, and see every change reflected in the audit trail.
 */

const SCOPE_TYPES: FlagScopeType[] = ["ORGANISATION", "CITY", "CORRIDOR", "USER"];

export default function FlagsPage() {
  const router = useRouter();
  const [items, setItems] = useState<FlagView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [newKey, setNewKey] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [rolloutDraft, setRolloutDraft] = useState<Record<string, string>>({});
  const [overrideDraft, setOverrideDraft] = useState<Record<string, { scopeType: FlagScopeType; scopeId: string; enabled: boolean }>>(
    {},
  );

  const load = useCallback(async () => {
    const res = await api.flags();
    setItems(res.items);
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
          setError("You do not have access to feature flags — platform staff only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load feature flags");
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
        <h1>Feature flags</h1>
        <span>staged rollouts · scoped overrides · kill switch</span>
      </div>
      <p className="muted"><Link href="/ops">← Back to operations board</Link></p>

      {error ? <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div> : null}

      <div className="card">
        <h2>Create a flag</h2>
        <div className="row">
          <input
            placeholder="key, e.g. booking.new_flow"
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
          />
          <input
            placeholder="description (optional)"
            value={newDescription}
            onChange={(e) => setNewDescription(e.target.value)}
          />
          <button
            disabled={busy || !newKey.trim()}
            onClick={() =>
              run(async () => {
                await api.createFlag({ key: newKey.trim(), description: newDescription.trim() || undefined, enabled: false });
                setNewKey("");
                setNewDescription("");
                await load();
              })
            }
          >
            Add
          </button>
        </div>
      </div>

      {items.length === 0 ? <div className="card"><p className="muted">No flags yet.</p></div> : null}

      {items.map((flag) => {
        const draft = overrideDraft[flag.key] ?? { scopeType: "ORGANISATION" as FlagScopeType, scopeId: "", enabled: true };
        return (
          <div className="card" key={flag.key}>
            <div className="row">
              <span className="k">{flag.key}</span>
              <span className="pill">
                {flag.killSwitch ? "KILLED" : flag.enabled ? "ON" : "OFF"}
                {flag.declared ? "" : " · undeclared"}
                {flag.declared ? ` · default ${flag.defaultEnabled ? "on" : "off"}` : ""}
              </span>
            </div>
            {flag.description ? <p className="muted">{flag.description}</p> : null}

            <div className="row">
              <span className="k">
                Enabled
                {flag.declared && flag.defaultEnabled && !flag.enabled ? <span className="muted"> · off (declared on)</span> : null}
              </span>
              <button
                className="ghost"
                style={{ width: "auto", margin: 0, padding: "4px 10px" }}
                disabled={busy}
                onClick={() => run(async () => { await api.updateFlag(flag.key, { enabled: !flag.enabled }); await load(); })}
              >
                {flag.enabled ? "Turn off" : "Turn on"}
              </button>
            </div>

            <div className="row">
              <span className="k">Kill switch</span>
              <button
                className="ghost"
                style={{ width: "auto", margin: 0, padding: "4px 10px" }}
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api.updateFlag(flag.key, { killSwitch: !flag.killSwitch, reason: "ops console" });
                    await load();
                  })
                }
              >
                {flag.killSwitch ? "Release kill switch" : "Kill everywhere"}
              </button>
            </div>

            <div className="row">
              <span className="k">Rollout %</span>
              <span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  style={{ width: 90, marginRight: 8 }}
                  value={rolloutDraft[flag.key] ?? String(flag.rolloutPct)}
                  onChange={(e) => setRolloutDraft({ ...rolloutDraft, [flag.key]: e.target.value })}
                />
                <button
                  className="ghost"
                  style={{ width: "auto", margin: 0, padding: "4px 10px" }}
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const pct = Number(rolloutDraft[flag.key] ?? flag.rolloutPct);
                      await api.updateFlag(flag.key, { rolloutPct: Number.isFinite(pct) ? pct : flag.rolloutPct });
                      await load();
                    })
                  }
                >
                  Save
                </button>
              </span>
            </div>

            {flag.environments.length > 0 ? (
              <div className="row"><span className="k">Environments</span><span>{flag.environments.join(", ")}</span></div>
            ) : null}

            <h2 style={{ marginTop: 16 }}>Overrides</h2>
            {flag.overrides.length === 0 ? <p className="muted">No overrides.</p> : null}
            {flag.overrides.map((o) => (
              <div className="row" key={o.id}>
                <span className="k">
                  {o.scopeType} · {o.scopeId} · {o.enabled ? "on" : "off"}
                  {o.note ? <span className="muted"> — {o.note}</span> : null}
                </span>
                <button
                  className="ghost"
                  style={{ width: "auto", margin: 0, padding: "4px 10px" }}
                  disabled={busy}
                  onClick={() => run(async () => { await api.removeFlagOverride(flag.key, o.id); await load(); })}
                >
                  Remove
                </button>
              </div>
            ))}

            <div className="row" style={{ marginTop: 8 }}>
              <select
                value={draft.scopeType}
                onChange={(e) =>
                  setOverrideDraft({ ...overrideDraft, [flag.key]: { ...draft, scopeType: e.target.value as FlagScopeType } })
                }
              >
                {SCOPE_TYPES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <input
                placeholder="scope id"
                value={draft.scopeId}
                onChange={(e) => setOverrideDraft({ ...overrideDraft, [flag.key]: { ...draft, scopeId: e.target.value } })}
              />
              <select
                value={draft.enabled ? "on" : "off"}
                onChange={(e) =>
                  setOverrideDraft({ ...overrideDraft, [flag.key]: { ...draft, enabled: e.target.value === "on" } })
                }
              >
                <option value="on">on</option>
                <option value="off">off</option>
              </select>
              <button
                disabled={busy || draft.scopeId.trim() === ""}
                onClick={() =>
                  run(async () => {
                    await api.setFlagOverride(flag.key, {
                      scopeType: draft.scopeType,
                      scopeId: draft.scopeId.trim(),
                      enabled: draft.enabled,
                    });
                    setOverrideDraft({ ...overrideDraft, [flag.key]: { ...draft, scopeId: "" } });
                    await load();
                  })
                }
              >
                Set override
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
