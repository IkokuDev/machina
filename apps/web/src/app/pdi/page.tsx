"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type CurrentUser, type PdiOrderView } from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";
import { RoleCommandShell } from "@/components/RoleCommandShell";
import { StatusBadge } from "@/components/StatusBadge";

/**
 * Technician pre-delivery inspection workspace (pilot hardening, Part 2).
 *
 * The notification the technician receives points at `/pdi/<id>`; this list is
 * the entry point when they arrive without a specific link. Every row here is
 * one the *server* has already decided the caller may see — the client renders
 * what it is given and nothing more.
 */

function formatWhen(value: string | null): string {
  if (!value) return "Not yet scheduled";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "Not yet scheduled" : d.toLocaleString();
}

export default function PdiListPage() {
  const router = useRouter();
  const [items, setItems] = useState<PdiOrderView[] | null>(null);
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const [res, meRes] = await Promise.all([api.assignedPdi(), api.me()]);
      setItems(res.items);
      setMe(meRes);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        clearTokens();
        router.replace("/login");
        return;
      }
      if (e instanceof ApiError && e.status === 403) {
        setForbidden(true);
      } else {
        setError(e instanceof ApiError ? e.message : "Could not load inspections");
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void load();
  }, [router, load]);

  return (
    <RoleCommandShell user={me} title="Inspections">
      <PlatformDisclaimer variant="pdi" />

      {loading ? (
        <div className="card"><span className="skeleton line long" /><span className="skeleton line long" /><span className="skeleton line short" /></div>
      ) : null}

      {forbidden ? (
        <div className="state-box">
          <span className="state-icon" aria-hidden>⊘</span>
          <h2 className="state-title">Not available</h2>
          <p className="state-desc">
            Your account does not have access to inspections. Ask an administrator for the PDI technician role.
          </p>
        </div>
      ) : null}

      {error ? (
        <div className="card">
          <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div>
          <button className="ghost" style={{ width: "auto" }} onClick={() => void load()}>
            Retry
          </button>
        </div>
      ) : null}

      {!loading && !forbidden && !error && items && items.length === 0 ? (
        <div className="state-box">
          <span className="state-icon" aria-hidden>📋</span>
          <h2 className="state-title">No inspections assigned</h2>
          <p className="state-desc">
            When operations assigns you an inspection it will appear here, and you&apos;ll receive a link you can open
            on this page.
          </p>
        </div>
      ) : null}

      {items && items.length > 0 ? (
        <div className="card">
          <h2>Assigned inspections</h2>
          {items.map((order) => (
            <Link
              key={order.id}
              href={`/pdi/${encodeURIComponent(order.id)}`}
              style={{ textDecoration: "none", color: "inherit" }}
            >
              <div className="row">
                <span className="k">
                  {order.booking?.reference ?? "Booking"}
                  <br />
                  <span className="muted">{order.booking?.machine?.title ?? "Machine"}</span>
                </span>
                <span style={{ textAlign: "right" }}>
                  <StatusBadge status={order.status} category="pdi" />
                  <br />
                  <span className="muted">{formatWhen(order.scheduledAt)}</span>
                </span>
              </div>
            </Link>
          ))}
        </div>
      ) : null}
    </RoleCommandShell>
  );
}
