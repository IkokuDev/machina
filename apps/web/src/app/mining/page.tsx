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
  type MiningBookingSummaryView,
  type MiningProjectView,
} from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";
import { RoleCommandShell } from "@/components/RoleCommandShell";
import { StatusBadge } from "@/components/StatusBadge";

/**
 * Mining console — the operating-vertical home for mine and quarry mobilisation
 * (mining expansion §8, §16). Construction screens are untouched: this is a
 * separate console that reuses the same shell, badges, disclaimers and API
 * client. All data is loaded server-side-gated; the client never decides
 * eligibility.
 */

function naira(minor: string | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

export default function MiningConsolePage() {
  const router = useRouter();
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [projects, setProjects] = useState<MiningProjectView[]>([]);
  const [bookings, setBookings] = useState<MiningBookingSummaryView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void (async () => {
      try {
        const [meRes, projectsRes, bookingsRes] = await Promise.all([
          api.me(),
          api.miningProjects(),
          api.miningBookings(),
        ]);
        setMe(meRes);
        setProjects(projectsRes.items);
        setBookings(bookingsRes.items);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          clearTokens();
          router.replace("/login");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load the mining console");
      } finally {
        setLoading(false);
      }
    })();
  }, [router]);

  if (loading) {
    return (
      <RoleCommandShell user={null}>
        <p className="muted">Loading the mining console…</p>
      </RoleCommandShell>
    );
  }

  return (
    <RoleCommandShell
      user={me}
      title="Mining console"
      headerActions={<Link href="/mining/request" className="btn sm">New mining request</Link>}
    >
      <PlatformDisclaimer variant="platform" />

      {error ? <div className="card"><div className="error">{error}</div></div> : null}

      <div className="grid cols-3">
        <div className="card">
          <span className="eyebrow">Plan</span>
          <h2>Build a mining request</h2>
          <p className="muted">
            Project → site → equipment → operator → PDI → mobilisation → shifts → pricing.
          </p>
          <Link href="/mining/request" className="btn sm">Plan a mining mobilisation</Link>
        </div>
        <div className="card">
          <span className="eyebrow">Operation</span>
          <h2>Mining dashboards</h2>
          <p className="muted">Projects, shifts, production, downtime and utilisation — scoped to your role.</p>
          <Link href="/mining/dashboard" className="btn sm">Open dashboards</Link>
        </div>
        <div className="card">
          <span className="eyebrow">Construction</span>
          <h2>Heavy-machinery order</h2>
          <p className="muted">The construction order builder is unchanged.</p>
          <Link href="/book" className="btn sm ghost">Build a machinery order</Link>
        </div>
      </div>

      <div className="card">
        <h2>Mining projects ({projects.length})</h2>
        {projects.length === 0 ? (
          <div className="state-box" style={{ padding: "24px 16px" }}>
            <p className="state-desc">No mining projects yet. Create one as part of your first request.</p>
            <Link href="/mining/request" className="btn sm" style={{ marginTop: 8 }}>Start a mining request</Link>
          </div>
        ) : (
          projects.map((p) => (
            <div key={p.id} style={{ paddingBottom: 10, marginBottom: 10, borderBottom: "1px solid var(--border)" }}>
              <div className="row" style={{ border: "none", padding: 0 }}>
                <span><strong>{p.name}</strong> <span className="muted">· {p.reference}</span></span>
                <StatusBadge status={p.status} category="generic" />
              </div>
              <div className="muted">
                {p.sites && p.sites.length > 0 ? `${p.sites.length} site(s)` : "No sites yet"} · {p.currencyCode}
                {p.startDate ? ` · from ${new Date(p.startDate).toLocaleDateString()}` : ""}
              </div>
            </div>
          ))
        )}
      </div>

      <div className="card">
        <h2>Mining bookings ({bookings.length})</h2>
        {bookings.length === 0 ? (
          <p className="muted">No mining bookings yet.</p>
        ) : (
          bookings.map((b) => (
            <div key={b.id} style={{ paddingBottom: 10, marginBottom: 10, borderBottom: "1px solid var(--border)" }}>
              <div className="row" style={{ border: "none", padding: 0 }}>
                <span><Link href={`/mining/bookings/${b.id}`}>{b.reference}</Link></span>
                <StatusBadge status={b.status} category="booking" />
              </div>
              <div className="muted">
                {b.machine?.title ?? "—"}
                {b.mineSite ? ` · ${b.mineSite.name}` : ""} ·{" "}
                {new Date(b.startAt).toLocaleDateString()} → {new Date(b.endAt).toLocaleDateString()} ·{" "}
                {naira(b.customerTotalMinor)}
                {b.miningProfile ? ` · ${b.miningProfile.pricingBasis}` : ""}
              </div>
            </div>
          ))
        )}
      </div>

      <p className="hint" style={{ marginTop: 12 }}>
        <Link href="/dashboard">← Customer dashboard</Link>
      </p>
    </RoleCommandShell>
  );
}
