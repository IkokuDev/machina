"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  api,
  ApiError,
  clearTokens,
  getAccessToken,
  type CurrentUser,
  type OrganisationDetail,
  type OrganisationOverview,
  type OrgProjectRow,
  type OrgSiteRow,
  type OrgQuoteRow,
  type OrgBookingRow,
  type OrgChangeOrderRow,
  type OrgAuditRow,
} from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";
import { RoleCommandShell } from "@/components/RoleCommandShell";
import { StatusBadge } from "@/components/StatusBadge";

/**
 * Organisation workspace (multi-user accounts §10).
 *
 * The command centre for an active organisation: overview counts, mining
 * projects, mine sites, quotes awaiting approval, active bookings, change
 * orders awaiting decision, compliance/downtime signals and recent audit.
 *
 * Every panel is fetched from an organisation-scoped endpoint, so the server —
 * not this page — decides tenant scope and permission. A panel the caller may
 * not read is shown as "not permitted" rather than hidden data being guessed.
 */

type Loaded<T> = { ok: true; data: T } | { ok: false; error: string };

function usePanel<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<Loaded<T> | null>(null);
  const run = useCallback(() => {
    let cancelled = false;
    void (async () => {
      try {
        const data = await loader();
        if (!cancelled) setState({ ok: true, data });
      } catch (e) {
        if (!cancelled) setState({ ok: false, error: e instanceof ApiError ? e.message : "Unavailable" });
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => run(), [run]);
  return state;
}

function OrgSubNav({ id, active }: { id: string; active: "overview" | "members" | "settings" }) {
  const items = [
    { key: "overview", href: `/organisations/${id}`, label: "Overview" },
    { key: "members", href: `/organisations/${id}/members`, label: "Members & invitations" },
    { key: "settings", href: `/organisations/${id}/settings`, label: "Settings" },
  ] as const;
  return (
    <div className="tabs" style={{ marginBottom: 12 }}>
      {items.map((it) => (
        <Link key={it.key} href={it.href} className={`tab${active === it.key ? " active" : ""}`}>
          {it.label}
        </Link>
      ))}
    </div>
  );
}

function CountCard({ label, value }: { label: string; value: number | undefined }) {
  return (
    <div className="card" style={{ padding: 14 }}>
      <div className="muted" style={{ fontSize: "0.78rem" }}>{label}</div>
      <div style={{ fontSize: "1.5rem", fontWeight: 600 }}>{value ?? "—"}</div>
    </div>
  );
}

export default function OrganisationWorkspacePage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params.id;

  const [me, setMe] = useState<CurrentUser | null>(null);
  const [org, setOrg] = useState<OrganisationDetail | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void (async () => {
      try {
        const [meRes, orgRes] = await Promise.all([api.me(), api.organisation(id)]);
        setMe(meRes);
        setOrg(orgRes);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401)) {
          clearTokens();
          router.replace("/login");
          return;
        }
        if (e instanceof ApiError && e.status === 403) setForbidden(true);
        else if (e instanceof ApiError && e.status === 404) setMissing(true);
      }
    })();
  }, [id, router]);

  const overview = usePanel<OrganisationOverview>(() => api.organisationOverview(id), [id]);
  const projects = usePanel<{ items: OrgProjectRow[] }>(() => api.organisationProjects(id, { limit: 10 }), [id]);
  const sites = usePanel<{ items: OrgSiteRow[] }>(() => api.organisationSites(id, { limit: 10 }), [id]);
  const quotes = usePanel<{ items: OrgQuoteRow[] }>(() => api.organisationQuotes(id, { limit: 10 }), [id]);
  const bookings = usePanel<{ items: OrgBookingRow[] }>(() => api.organisationBookings(id, { limit: 10 }), [id]);
  const changeOrders = usePanel<{ items: OrgChangeOrderRow[] }>(() => api.organisationChangeOrders(id, { limit: 10 }), [id]);
  const audit = usePanel<{ items: OrgAuditRow[] }>(() => api.organisationAuditEvents(id, { limit: 10 }), [id]);

  const archived = org?.status === "ARCHIVED";

  return (
    <RoleCommandShell user={me} title={org?.name ?? "Organisation"}>
      <PlatformDisclaimer variant="platform" />

      {forbidden ? (
        <div className="card">
          <h2>Not permitted</h2>
          <p className="muted">
            Your membership does not grant access to this organisation, or it is not your active organisation.
            Switch to it from the organisation hub first.
          </p>
          <Link className="btn sm" href="/organisations">Go to organisations</Link>
        </div>
      ) : null}

      {missing ? (
        <div className="card">
          <h2>Organisation not found</h2>
          <Link className="btn sm" href="/organisations">Go to organisations</Link>
        </div>
      ) : null}

      {!forbidden && !missing ? (
        <>
          <OrgSubNav id={id} active="overview" />

          {archived ? (
            <div className="card" style={{ borderColor: "var(--color-danger, #b00020)" }}>
              <strong>This organisation is archived.</strong>
              <p className="muted" style={{ margin: "6px 0 0" }}>
                Records are retained for audit, finance and compliance, but new work is closed.
              </p>
            </div>
          ) : null}

          {overview === null ? <p className="muted">Loading overview…</p> : null}
          {overview && !overview.ok ? (
            <div className="card">
              <h2>Overview unavailable</h2>
              <p className="muted">{overview.error}</p>
            </div>
          ) : null}

          {overview && overview.ok ? (
            <>
              <div className="grid cols-4" style={{ marginBottom: 12 }}>
                <CountCard label="Projects" value={overview.data.counts.projects} />
                <CountCard label="Active projects" value={overview.data.counts.activeProjects} />
                <CountCard label="Mine sites" value={overview.data.counts.sites} />
                <CountCard label="Active bookings" value={overview.data.counts.activeBookings} />
                <CountCard label="Quotes awaiting" value={overview.data.counts.pendingQuotes} />
                <CountCard label="Change orders open" value={overview.data.counts.changeOrdersAwaiting} />
                <CountCard label="Open breakdowns" value={overview.data.counts.openDowntime} />
                {overview.data.counts.members !== undefined ? (
                  <CountCard label="Active members" value={overview.data.counts.members} />
                ) : null}
              </div>

              <div className="card">
                <div className="row">
                  <span className="k">Your role</span>
                  <span>{overview.data.role ?? "—"}</span>
                </div>
                <div className="row">
                  <span className="k">Status</span>
                  <span><StatusBadge status={org?.status ?? "ACTIVE"} category="generic" /></span>
                </div>
                <div className="row">
                  <span className="k">Verification</span>
                  <span><StatusBadge status={org?.verificationStatus ?? "UNVERIFIED"} category="verification" /></span>
                </div>
                <div className="row">
                  <span className="k">Finance</span>
                  <span className="muted">
                    {overview.data.finance.visible ? "Visible for your role" : "Not visible for your role"}
                  </span>
                </div>
              </div>
            </>
          ) : null}

          <ResourcePanel title="Active projects" state={projects} empty="No projects yet." render={(p) => (
            <div key={p.id} className="row">
              <span>{p.name} <span className="muted">{p.reference ?? ""}</span></span>
              <StatusBadge status={p.status} category="generic" />
            </div>
          )} />

          <ResourcePanel title="Mine sites" state={sites} empty="No sites yet." render={(s) => (
            <div key={s.id} className="row">
              <span>{s.name}</span>
              <span className="muted">{s.region ?? "—"}{s.restrictedAccess ? " · restricted" : ""}</span>
            </div>
          )} />

          <ResourcePanel title="Quotes awaiting approval" state={quotes} empty="No open quotes." render={(q) => (
            <div key={q.id} className="row">
              <span>Quote {q.id.slice(0, 8)}</span>
              <StatusBadge status={q.status} category="quote" />
            </div>
          )} />

          <ResourcePanel title="Bookings" state={bookings} empty="No bookings yet." render={(b) => (
            <div key={b.id} className="row">
              <span><Link href={`/mining/bookings/${b.id}`}>{b.reference}</Link></span>
              <StatusBadge status={b.status} category="booking" />
            </div>
          )} />

          <ResourcePanel title="Change orders awaiting decision" state={changeOrders} empty="Nothing awaiting a decision." render={(c) => (
            <div key={c.id} className="row">
              <span className="muted">{c.reason ?? "Change order"}</span>
              <StatusBadge status={c.status} category="generic" />
            </div>
          )} />

          <ResourcePanel title="Recent audit activity" state={audit} empty="No audit events." render={(a) => (
            <div key={a.id} className="row">
              <span>{a.action}</span>
              <span className="muted">{new Date(a.createdAt).toLocaleString()}</span>
            </div>
          )} />
        </>
      ) : null}
    </RoleCommandShell>
  );
}

function ResourcePanel<T>({
  title,
  state,
  empty,
  render,
}: {
  title: string;
  state: Loaded<{ items: T[] }> | null;
  empty: string;
  render: (item: T) => ReactNode;
}) {
  if (state === null) {
    return (
      <div className="card">
        <h2>{title}</h2>
        <p className="muted">Loading…</p>
      </div>
    );
  }
  if (!state.ok) {
    return (
      <div className="card">
        <h2>{title}</h2>
        <p className="muted">Not permitted for your role.</p>
      </div>
    );
  }
  if (state.data.items.length === 0) {
    return (
      <div className="card">
        <h2>{title}</h2>
        <p className="muted">{empty}</p>
      </div>
    );
  }
  return (
    <div className="card">
      <h2>{title} ({state.data.items.length})</h2>
      {state.data.items.map(render)}
    </div>
  );
}
