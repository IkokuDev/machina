"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  api,
  ApiError,
  clearTokens,
  getAccessToken,
  type CurrentUser,
  type OrganisationSummary,
  type OrganisationType,
} from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";
import { RoleCommandShell } from "@/components/RoleCommandShell";
import { StatusBadge } from "@/components/StatusBadge";

/**
 * Organisation hub (multi-user accounts §7, §10).
 *
 * Lists every organisation the signed-in user belongs to, lets them open the
 * active one, and lets a customer create their first organisation. Provider
 * accounts are never forced into this flow — they may keep using the individual
 * experience — so the page makes the choice explicit rather than trapping them.
 */

const ORG_TYPES: { value: OrganisationType; label: string; blurb: string }[] = [
  { value: "CONTRACTOR", label: "Customer / contractor", blurb: "You hire equipment for projects and sites." },
  { value: "SUPPLIER", label: "Supplier / provider", blurb: "You own machines, operators or lowbeds." },
  { value: "INDIVIDUAL", label: "Individual", blurb: "A single-person organisation." },
];

const PROVIDER_ROLES = ["MACHINE_OWNER", "OPERATOR", "LOWBED_PROVIDER", "PDI_TECHNICIAN"];

export default function OrganisationsPage() {
  const router = useRouter();
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [orgs, setOrgs] = useState<OrganisationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: "", type: "CONTRACTOR" as OrganisationType });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void (async () => {
      try {
        const [meRes, orgRes] = await Promise.all([api.me(), api.myOrganisations()]);
        setMe(meRes);
        setOrgs(orgRes);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          clearTokens();
          router.replace("/login");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load organisations");
      } finally {
        setLoading(false);
      }
    })();
  }, [router]);

  async function openOrganisation(org: OrganisationSummary) {
    setBusyId(org.id);
    setError(null);
    try {
      if (!org.isActive) await api.switchOrganisation(org.id);
      router.push(`/organisations/${org.id}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not open the organisation");
      setBusyId(null);
    }
  }

  async function create() {
    if (form.name.trim().length < 2) {
      setCreateError("Please enter an organisation name.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const org = await api.createOrganisation({ name: form.name.trim(), type: form.type });
      await api.switchOrganisation(org.id);
      router.push(`/organisations/${org.id}`);
    } catch (e) {
      setCreateError(e instanceof ApiError ? e.message : "Could not create the organisation");
      setCreating(false);
    }
  }

  const isProvider = (me?.roles ?? []).some((r) => PROVIDER_ROLES.includes(r));

  return (
    <RoleCommandShell
      user={me}
      title="Organisation"
      headerActions={
        <button className="btn sm" onClick={() => setShowCreate((v) => !v)}>
          {showCreate ? "Cancel" : "New organisation"}
        </button>
      }
    >
      <PlatformDisclaimer variant="platform" />

      {loading ? <p className="muted">Loading…</p> : null}
      {error ? <div className="card"><div className="error">{error}</div></div> : null}

      {showCreate ? (
        <div className="card">
          <span className="eyebrow">Create an organisation</span>
          <h2 style={{ marginTop: 8 }}>Set up a shared workspace</h2>
          <p className="muted">
            The creator becomes the first organisation owner. You can invite colleagues, share projects and
            sites, and route approvals through the organisation.
          </p>

          <label htmlFor="orgName">Organisation name</label>
          <input
            id="orgName"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="e.g. Sahel Mining Ltd"
          />

          <label>Organisation type</label>
          {ORG_TYPES.map((t) => (
            <label key={t.value} className="inline" style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 6 }}>
              <input
                type="radio"
                name="orgType"
                checked={form.type === t.value}
                onChange={() => setForm({ ...form, type: t.value })}
                style={{ width: "auto", marginTop: 3 }}
              />
              <span>
                <strong>{t.label}</strong>
                <span className="muted"> — {t.blurb}</span>
              </span>
            </label>
          ))}

          {createError ? <div className="error">{createError}</div> : null}

          <button onClick={create} disabled={creating || form.name.trim().length < 2}>
            {creating ? "Creating…" : "Create organisation"}
          </button>
        </div>
      ) : null}

      {!loading && orgs.length > 0 ? (
        <div className="card">
          <h2>Your organisations ({orgs.length})</h2>
          {orgs.map((o) => (
            <div key={o.id} style={{ paddingBottom: 10, marginBottom: 10, borderBottom: "1px solid var(--border)" }}>
              <div className="row" style={{ border: "none", padding: 0 }}>
                <span>
                  {o.name}
                  {o.isActive ? <span className="pill" style={{ marginLeft: 8 }}>Current</span> : null}
                </span>
                <StatusBadge status={o.membershipStatus} category="generic" />
              </div>
              <div className="muted">
                {o.type} · role {o.role}
                {o.status === "ARCHIVED" ? " · archived" : ""}
              </div>
              <button
                className="btn sm"
                style={{ marginTop: 8 }}
                disabled={busyId === o.id}
                onClick={() => void openOrganisation(o)}
              >
                {busyId === o.id ? "Opening…" : o.isActive ? "Open workspace" : "Switch & open"}
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {!loading && orgs.length === 0 ? (
        <div className="card">
          <h2>No organisation yet</h2>
          <div className="state-box" style={{ padding: "16px 0" }}>
            <p className="state-desc">
              {isProvider
                ? "Organisation membership is optional for provider accounts. You can keep using your individual supplier, operator or technician profile, or create an organisation if you work with a team."
                : "Create an organisation to work together with colleagues on projects, sites, bookings and approvals."}
            </p>
            <div className="cta-row" style={{ marginTop: 8 }}>
              <button className="btn sm" onClick={() => setShowCreate(true)}>
                Create an organisation
              </button>
              <Link className="btn sm ghost" href={isProvider ? "/partners" : "/dashboard"}>
                {isProvider ? "Go to my profile" : "Continue as an individual"}
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </RoleCommandShell>
  );
}
