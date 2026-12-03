"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type CurrentUser } from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";

type Machine = Awaited<ReturnType<typeof api.machines>>["items"][number];
type City = Awaited<ReturnType<typeof api.cities>>["items"][number];
type Category = Awaited<ReturnType<typeof api.categories>>["items"][number];

function naira(minor: string | null | undefined): string {
  if (!minor) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void (async () => {
      try {
        const [meRes, machinesRes, citiesRes, categoriesRes] = await Promise.all([
          api.me(),
          api.machines(),
          api.cities(),
          api.categories(),
        ]);
        setMe(meRes);
        setMachines(machinesRes.items);
        setCities(citiesRes.items);
        setCategories(categoriesRes.items);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          clearTokens();
          router.replace("/login");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load dashboard");
      } finally {
        setLoading(false);
      }
    })();
  }, [router]);

  function logout() {
    clearTokens();
    router.replace("/");
  }

  if (loading) {
    return (
      <main className="shell">
        <p className="muted">Loading…</p>
      </main>
    );
  }

  return (
    <main className="shell">
      <div className="brand">
        <h1>Abuja Machinery</h1>
        <span>operations console</span>
      </div>

      <PlatformDisclaimer variant="platform" />

      {error ? <div className="card"><div className="error">{error}</div></div> : null}

      <div className="card">
        <h2>Quick actions</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link href="/book" className="ghost" style={{ textAlign: "center", padding: "11px 14px", border: "1px solid var(--border)", borderRadius: 10, flex: 1, minWidth: 150 }}>
            Configure &amp; book
          </Link>
          <Link href="/directory" className="ghost" style={{ textAlign: "center", padding: "11px 14px", border: "1px solid var(--border)", borderRadius: 10, flex: 1, minWidth: 150 }}>
            Supply directory
          </Link>
          <Link href="/partners" className="ghost" style={{ textAlign: "center", padding: "11px 14px", border: "1px solid var(--border)", borderRadius: 10, flex: 1, minWidth: 150 }}>
            Partner workspace
          </Link>
          <Link href="/technician" className="ghost" style={{ textAlign: "center", padding: "11px 14px", border: "1px solid var(--border)", borderRadius: 10, flex: 1, minWidth: 150 }}>
            PDI technician
          </Link>
          <Link href="/ops" className="ghost" style={{ textAlign: "center", padding: "11px 14px", border: "1px solid var(--border)", borderRadius: 10, flex: 1, minWidth: 150 }}>
            Command centre
          </Link>
        </div>
      </div>

      {me ? (
        <div className="card">
          <h2>{me.fullName}</h2>
          <div className="row"><span className="k">Phone</span><span>{me.phoneE164}</span></div>
          <div className="row"><span className="k">Status</span><span>{me.status}</span></div>
          <div className="row">
            <span className="k">Organisation</span>
            <span>{me.organisations.map((o) => `${o.name} (${o.type})`).join(", ") || "—"}</span>
          </div>
          <div style={{ marginTop: 12 }}>
            {me.roles.map((r) => <span key={r} className="pill">{r}</span>)}
          </div>
          <button className="ghost" onClick={logout}>Sign out</button>
        </div>
      ) : null}

      <div className="card">
        <h2>Coverage</h2>
        {cities.length === 0 ? (
          <p className="muted">No cities configured.</p>
        ) : (
          cities.map((c) => (
            <div className="row" key={c.code}>
              <span className="k">{c.name}</span>
              <span>{c.currencyCode} · {c.timeZoneCode}</span>
            </div>
          ))
        )}
      </div>

      <div className="card">
        <h2>Equipment categories ({categories.length})</h2>
        {categories.map((c) => (
          <div className="row" key={c.code}>
            <span className="k">{c.name}</span>
            <span className="muted">{c.classes.map((k) => k.name).join(", ") || "—"}</span>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>Available machines ({machines.length})</h2>
        {machines.length === 0 ? (
          <p className="muted">No published machines yet.</p>
        ) : (
          machines.map((m) => (
            <div key={m.id} style={{ paddingBottom: 10, marginBottom: 10, borderBottom: "1px solid var(--border)" }}>
              <div className="row" style={{ border: "none", padding: 0 }}>
                <span>{m.title}</span>
                <span>{naira(m.rate?.dailyRateMinor)}/day</span>
              </div>
              <div className="muted">
                {m.category.name} · min {m.minRentalDays} day(s) ·{" "}
                {m.operatorLockRule === "OWNER_MANDATED" ? "owner-mandated operator" : "own operator allowed"}
              </div>
            </div>
          ))
        )}
      </div>
    </main>
  );
}
