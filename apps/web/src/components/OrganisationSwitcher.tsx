"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type OrganisationSummary } from "@/lib/api";

/**
 * OrganisationSwitcher — the active-organisation control for multi-organisation
 * users.
 *
 * The switch is a *server* action: it re-validates the caller's membership and
 * stores the choice on the session. The client never asserts an organisation id
 * as proof of access — it only asks the server to change the active tenant and
 * then reloads so every organisation-scoped query is refetched (no stale records
 * from the previous organisation remain on screen).
 */
export function OrganisationSwitcher() {
  const [orgs, setOrgs] = useState<OrganisationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await api.myOrganisations();
      setOrgs(list);
      setActiveId(list.find((o) => o.isActive)?.id ?? null);
    } catch {
      // A user may legitimately have no memberships; treat as empty, not an error.
      setOrgs([]);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSwitch(id: string) {
    if (id === activeId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.switchOrganisation(id);
      // Full reload drops every cached organisation-scoped query.
      window.location.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not switch organisation");
      setBusy(false);
    }
  }

  if (!loaded) return null;

  if (orgs.length === 0) {
    return (
      <div style={{ marginTop: 12 }}>
        <div className="muted" style={{ fontSize: "0.78rem" }}>No organisation</div>
      </div>
    );
  }

  const active = orgs.find((o) => o.id === activeId) ?? null;

  return (
    <div style={{ marginTop: 12 }}>
      <div className="muted" style={{ fontSize: "0.7rem", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 4 }}>
        Organisation
      </div>
      {orgs.length === 1 ? (
        <div style={{ fontSize: "0.85rem" }}>
          {active?.name ?? orgs[0].name}
          {active ? <span className="muted"> · {active.role}</span> : null}
        </div>
      ) : (
        <select
          aria-label="Active organisation"
          value={activeId ?? ""}
          disabled={busy}
          onChange={(e) => void onSwitch(e.target.value)}
          style={{ width: "100%", padding: "6px 8px", fontSize: "0.82rem" }}
        >
          {orgs.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name} ({o.role})
            </option>
          ))}
        </select>
      )}
      {active && active.membershipStatus !== "ACTIVE" ? (
        <div className="muted" style={{ fontSize: "0.72rem", marginTop: 4 }}>
          Membership: {active.membershipStatus}
        </div>
      ) : null}
      {error ? <div className="error" style={{ marginTop: 4, fontSize: "0.75rem" }}>{error}</div> : null}
    </div>
  );
}
