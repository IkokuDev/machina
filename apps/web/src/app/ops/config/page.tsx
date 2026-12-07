"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type AdminConfig } from "@/lib/api";

/**
 * Configuration workstation (Workstream D). Read-only view of the
 * expansion-as-data model — territories, service areas, corridors, distance
 * zones, operating hours and the active pricing/policy rules — so operators can
 * confirm what the system is actually running with.
 */

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function clock(minute: number): string {
  const h = Math.floor(minute / 60).toString().padStart(2, "0");
  const m = (minute % 60).toString().padStart(2, "0");
  return `${h}:${m}`;
}

export default function ConfigPage() {
  const router = useRouter();
  const [data, setData] = useState<AdminConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void (async () => {
      try {
        setData(await api.adminConfig());
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          clearTokens();
          router.replace("/login");
          return;
        }
        if (e instanceof ApiError && e.status === 403) {
          setError("You do not have access to the configuration workstation — platform staff only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load configuration");
      } finally {
        setLoading(false);
      }
    })();
  }, [router]);

  if (loading) {
    return <div><p className="muted">Loading…</p></div>;
  }

  return (
    <div>
      <div className="brand">
        <h1>Configuration</h1>
        <span>territories · service areas · policy</span>
      </div>
      <p className="muted"><Link href="/ops">← Command centre</Link></p>

      {error ? <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div> : null}

      {data ? (
        <>
          {data.cities.map((c) => (
            <div className="card" key={c.id}>
              <h2>{c.name} ({c.code})</h2>
              <div className="row"><span className="k">Country / region</span><span>{c.country} · {c.region}</span></div>
              <div className="row"><span className="k">Currency / timezone</span><span>{c.currencyCode} · {c.timeZoneCode}</span></div>
              <div className="row">
                <span className="k">Service areas</span>
                <span className="muted">{c.serviceAreas.map((s) => s.name).join(", ") || "—"}</span>
              </div>
              <div className="row">
                <span className="k">Corridors</span>
                <span className="muted">{c.corridors.map((x) => x.name).join(", ") || "—"}</span>
              </div>
              <div className="row">
                <span className="k">Distance zones</span>
                <span className="muted">
                  {c.distanceZones.map((z) => `${z.name} (${z.minKm ?? "0"}–${z.maxKm ?? "∞"} km)`).join(", ") || "—"}
                </span>
              </div>
              <div className="row">
                <span className="k">Operating hours</span>
                <span className="muted">
                  {c.operatingHours.map((o) => `${DAYS[o.dayOfWeek] ?? o.dayOfWeek} ${o.isClosed ? "closed" : `${clock(o.openMinute)}–${clock(o.closeMinute)}`}`).join(", ") || "—"}
                </span>
              </div>
            </div>
          ))}

          <div className="card">
            <h2>Active policy rules ({data.activePolicies.length} set(s))</h2>
            {data.activePolicies.length === 0 ? <p className="muted">No active policy set.</p> : null}
            {data.activePolicies.map((p) => (
              <div key={p.id} style={{ marginTop: 10 }}>
                <div className="row">
                  <span className="k">{p.name} v{p.version}</span>
                  <span className="muted">{p.currencyCode} · effective {new Date(p.effectiveFrom).toLocaleDateString("en-NG")}</span>
                </div>
                {p.rules.map((r) => (
                  <div className="row" key={r.key}>
                    <span className="k">{r.key}</span>
                    <span className="muted">{JSON.stringify(r.value)}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
