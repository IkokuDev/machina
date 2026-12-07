"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type PilotOverview } from "@/lib/api";

/**
 * Controlled-pilot console (Workstream K). Platform staff arm the pilot's
 * human-assisted controls (concurrent-booking cap, manual supplier approval,
 * forced PDI above a value), measure the exit gate against the MVP acceptance
 * targets, and keep the manual-intervention log and post-booking debriefs —
 * the qualitative evidence the scorecard cannot capture on its own.
 */

export default function PilotPage() {
  const router = useRouter();
  const [overview, setOverview] = useState<PilotOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const [capDraft, setCapDraft] = useState("");
  const [pdiDraft, setPdiDraft] = useState("");

  const [intervention, setIntervention] = useState({ bookingId: "", kind: "", summary: "" });
  const [debrief, setDebrief] = useState<{
    bookingId: string;
    partyType: "CUSTOMER" | "SUPPLIER";
    rating: string;
    notes: string;
  }>({ bookingId: "", partyType: "CUSTOMER", rating: "5", notes: "" });

  const load = useCallback(async () => {
    const data = await api.pilot();
    setOverview(data);
    setCapDraft(data.config.concurrentBookingCap === null ? "" : String(data.config.concurrentBookingCap));
    setPdiDraft(
      data.config.pdiRequiredAboveMinor === null ? "" : String(Number(data.config.pdiRequiredAboveMinor) / 100),
    );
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
          setError("You do not have access to the pilot console — platform staff only.");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load the pilot console");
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

  const config = overview?.config;
  const scorecard = overview?.scorecard;

  return (
    <div>
      <div className="brand">
        <h1>Pilot console</h1>
        <span>controls · scorecard · interventions · debriefs</span>
      </div>
      <p className="muted"><Link href="/ops">← Back to operations board</Link></p>

      {error ? <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div> : null}

      <div className="card">
        <h2>Controls</h2>
        {config ? (
          <>
            {config.updatedAt ? (
              <p className="muted">
                Last changed {new Date(config.updatedAt).toLocaleString()} by {config.updatedById ?? "—"}
              </p>
            ) : (
              <p className="muted">No pilot row yet — controls are off until you save a change below.</p>
            )}

            <div className="row">
              <span className="k">Concurrent booking cap</span>
              <span>
                <input
                  type="number"
                  min={0}
                  style={{ width: 110, marginRight: 8 }}
                  placeholder="unlimited"
                  value={capDraft}
                  onChange={(e) => setCapDraft(e.target.value)}
                />
                <button
                  className="ghost"
                  style={{ width: "auto", margin: 0, padding: "4px 10px" }}
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const cap = capDraft.trim() === "" ? null : Number(capDraft);
                      await api.updatePilotConfig({ concurrentBookingCap: cap, reason: "pilot console" });
                      await load();
                    })
                  }
                >
                  Save
                </button>
              </span>
            </div>

            <div className="row">
              <span className="k">Require verified supplier</span>
              <button
                className="ghost"
                style={{ width: "auto", margin: 0, padding: "4px 10px" }}
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api.updatePilotConfig({
                      requireVerifiedSupplier: !config.requireVerifiedSupplier,
                      reason: "pilot console",
                    });
                    await load();
                  })
                }
              >
                {config.requireVerifiedSupplier ? "On — every supplier verified" : "Off"}
              </button>
            </div>

            <div className="row">
              <span className="k">Force PDI above (NGN)</span>
              <span>
                <input
                  type="number"
                  min={0}
                  style={{ width: 140, marginRight: 8 }}
                  placeholder="never"
                  value={pdiDraft}
                  onChange={(e) => setPdiDraft(e.target.value)}
                />
                <button
                  className="ghost"
                  style={{ width: "auto", margin: 0, padding: "4px 10px" }}
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const minor = pdiDraft.trim() === "" ? null : Math.round(Number(pdiDraft) * 100);
                      await api.updatePilotConfig({ pdiRequiredAboveMinor: minor, reason: "pilot console" });
                      await load();
                    })
                  }
                >
                  Save
                </button>
              </span>
            </div>
          </>
        ) : null}
      </div>

      <div className="card">
        <h2>
          Exit-gate scorecard{scorecard ? ` (${scorecard.met}/${scorecard.total}${scorecard.allMet ? " — met" : ""})` : ""}
        </h2>
        {scorecard ? (
          <>
            <p className="muted">Generated {new Date(scorecard.generatedAt).toLocaleString()}</p>
            {scorecard.items.map((item) => (
              <div className="row" key={item.key}>
                <span className="k">{item.label}</span>
                <span>
                  <span style={{ color: item.met ? "var(--color-success)" : "var(--color-warning)", fontWeight: 600 }}>
                    {item.actual === null ? "n/a" : item.unit === "pct" ? `${item.actual}%` : item.actual}
                  </span>
                  <span className="muted">
                    {" "}
                    / target {item.comparator === "gte" ? "≥" : "≤"} {item.unit === "pct" ? `${item.target}%` : item.target}
                  </span>
                </span>
              </div>
            ))}
          </>
        ) : null}
      </div>

      <div className="card">
        <h2>Debrief coverage</h2>
        {overview ? (
          <div className="row">
            <span className="k">
              {overview.debriefCoverage.debriefedBookings} of {overview.debriefCoverage.completedBookings} completed
              bookings debriefed
            </span>
            <span>{overview.debriefCoverage.outstanding} outstanding</span>
          </div>
        ) : null}
      </div>

      <div className="card">
        <h2>Log an intervention</h2>
        <div className="row">
          <input
            placeholder="booking id (optional)"
            value={intervention.bookingId}
            onChange={(e) => setIntervention({ ...intervention, bookingId: e.target.value })}
          />
          <input
            placeholder="kind, e.g. manual_supplier_approval"
            value={intervention.kind}
            onChange={(e) => setIntervention({ ...intervention, kind: e.target.value })}
          />
        </div>
        <div className="row">
          <input
            placeholder="what happened"
            value={intervention.summary}
            onChange={(e) => setIntervention({ ...intervention, summary: e.target.value })}
          />
          <button
            disabled={busy || intervention.kind.trim().length < 1 || intervention.summary.trim().length < 3}
            onClick={() =>
              run(async () => {
                await api.recordIntervention({
                  bookingId: intervention.bookingId.trim() || undefined,
                  kind: intervention.kind.trim(),
                  summary: intervention.summary.trim(),
                });
                setIntervention({ bookingId: "", kind: "", summary: "" });
                await load();
              })
            }
          >
            Log
          </button>
        </div>

        {overview && overview.interventions.length > 0 ? (
          <>
            <h2 style={{ marginTop: 16 }}>Recent interventions</h2>
            {overview.interventions.map((i) => (
              <div className="row" key={i.id}>
                <span className="k">
                  {i.kind}
                  {i.bookingId ? <span className="muted"> · {i.bookingId}</span> : null}
                </span>
                <span className="muted">{i.summary}</span>
              </div>
            ))}
          </>
        ) : (
          <p className="muted" style={{ marginTop: 12 }}>No interventions logged.</p>
        )}
      </div>

      <div className="card">
        <h2>Record a debrief</h2>
        <div className="row">
          <input
            placeholder="booking id"
            value={debrief.bookingId}
            onChange={(e) => setDebrief({ ...debrief, bookingId: e.target.value })}
          />
          <select
            value={debrief.partyType}
            onChange={(e) => setDebrief({ ...debrief, partyType: e.target.value as "CUSTOMER" | "SUPPLIER" })}
          >
            <option value="CUSTOMER">CUSTOMER</option>
            <option value="SUPPLIER">SUPPLIER</option>
          </select>
          <input
            type="number"
            min={1}
            max={5}
            style={{ width: 70 }}
            value={debrief.rating}
            onChange={(e) => setDebrief({ ...debrief, rating: e.target.value })}
          />
        </div>
        <div className="row">
          <input
            placeholder="notes (optional)"
            value={debrief.notes}
            onChange={(e) => setDebrief({ ...debrief, notes: e.target.value })}
          />
          <button
            disabled={busy || debrief.bookingId.trim() === ""}
            onClick={() =>
              run(async () => {
                await api.recordDebrief({
                  bookingId: debrief.bookingId.trim(),
                  partyType: debrief.partyType,
                  rating: Number(debrief.rating),
                  notes: debrief.notes.trim() || undefined,
                });
                setDebrief({ bookingId: "", partyType: "CUSTOMER", rating: "5", notes: "" });
                await load();
              })
            }
          >
            Record
          </button>
        </div>

        {overview && overview.debriefs.length > 0 ? (
          <>
            <h2 style={{ marginTop: 16 }}>Recent debriefs</h2>
            {overview.debriefs.map((d) => (
              <div className="row" key={d.id}>
                <span className="k">
                  {d.partyType} · {d.bookingId}
                </span>
                <span>
                  {d.rating}/5
                  {d.notes ? <span className="muted"> — {d.notes}</span> : null}
                </span>
              </div>
            ))}
          </>
        ) : (
          <p className="muted" style={{ marginTop: 12 }}>No debriefs recorded.</p>
        )}
      </div>
    </div>
  );
}
