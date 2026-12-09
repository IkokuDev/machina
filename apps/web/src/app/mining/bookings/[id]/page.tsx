"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  api,
  ApiError,
  clearTokens,
  getAccessToken,
  type CurrentUser,
  type MiningBookingDetailView,
  type MiningChangeOrderView,
  type MiningDowntimeRecordView,
  type MiningOperationalEventView,
  type MiningProductionRecordView,
  type MiningShiftLogView,
} from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";
import { RoleCommandShell } from "@/components/RoleCommandShell";
import { StatusBadge } from "@/components/StatusBadge";

/**
 * Mining booking workspace (mining expansion §10, §11, §12).
 *
 * The live operations view for a single mining booking: structured shift logs,
 * production records with explicit units, downtime / maintenance events, change
 * orders and the platform-recorded operational event stream. Recording actions
 * are gated by permission and every write is validated by the API — this page
 * never decides compliance or pricing.
 */

const EVENT_TYPES = [
  "DISPATCH_CONFIRMED",
  "ARRIVED_MOBILISATION_ORIGIN",
  "ARRIVED_MINE_SITE",
  "SITE_INDUCTION_COMPLETED",
  "MACHINE_ACCEPTED_ON_SITE",
  "SHIFT_START",
  "SHIFT_END",
  "CHECK_IN_FAILED",
  "BREAKDOWN_REPORTED",
  "BREAKDOWN_ACKNOWLEDGED",
  "RECOVERY_DISPATCHED",
  "REPLACEMENT_REQUESTED",
  "WORK_RESUMED",
  "EXTENSION_REQUESTED",
  "DEMOBILISATION_STARTED",
  "DEMOBILISATION_COMPLETED",
  "BOOKING_COMPLETED",
] as const;

const PRODUCTION_UNITS = ["TONNES", "CUBIC_METRES", "METRES_DRILLED", "LOADS", "CYCLES"] as const;
const DOWNTIME_TYPES = ["PLANNED", "UNPLANNED"] as const;
const DOWNTIME_STATUSES = ["REPORTED", "ACKNOWLEDGED", "IN_PROGRESS", "RESOLVED", "DISPUTED"] as const;

function naira(minor: string | number | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function isoFrom(date: string, time: string): string {
  return new Date(`${date}T${time}:00.000Z`).toISOString();
}

export default function MiningBookingPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const bookingId = params?.id ?? "";

  const [me, setMe] = useState<CurrentUser | null>(null);
  const [booking, setBooking] = useState<MiningBookingDetailView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [panel, setPanel] = useState<"shift" | "production" | "downtime" | "change" | "event" | null>(null);

  // Shift log form
  const [shiftForm, setShiftForm] = useState({
    shiftDate: today(), shiftName: "Day shift", startTime: "06:00", endTime: "18:00",
    operatingHours: 10, standbyHours: 0, meterStart: "", meterEnd: "", workArea: "", delayReason: "",
    safetyIncident: false, breakdownFlag: false, notes: "",
  });
  // Production form
  const [prodForm, setProdForm] = useState({ productionDate: today(), quantity: "", unit: "TONNES" as string, workArea: "", notes: "" });
  // Downtime form
  const [dtForm, setDtForm] = useState({ faultDescription: "", severity: "MEDIUM", type: "UNPLANNED", replacementDecided: false, customerNotified: false });
  // Change order form
  const [coForm, setCoForm] = useState({ reason: "", newStart: "", newEnd: "" });
  // Event form
  const [evForm, setEvForm] = useState({ type: "SHIFT_START", reason: "", reference: "" });

  const permissions = me?.permissions ?? [];
  const canOperate = permissions.includes("mining:operate");
  const canManage = permissions.includes("mining:manage");
  const canProject = permissions.includes("mining:project");

  const load = useCallback(async () => {
    try {
      const [meRes, bookingRes] = await Promise.all([api.me(), api.miningBooking(bookingId)]);
      setMe(meRes);
      setBooking(bookingRes);
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        clearTokens();
        router.replace("/login");
        return;
      }
      setError(e instanceof ApiError ? e.message : "Failed to load the mining booking");
    } finally {
      setLoading(false);
    }
  }, [bookingId, router]);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void load();
  }, [load, router]);

  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setError(null);
    setBusy(true);
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        clearTokens();
        router.replace("/login");
        return undefined;
      }
      setError(e instanceof ApiError ? `${e.message}${e.code ? ` (${e.code})` : ""}` : "Something went wrong");
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function submitShift() {
    await run(async () => {
      const created = await api.createMiningShiftLog(bookingId, {
        shiftDate: isoFrom(shiftForm.shiftDate, "00:00"),
        shiftName: shiftForm.shiftName,
        startAt: isoFrom(shiftForm.shiftDate, shiftForm.startTime),
        endAt: isoFrom(shiftForm.shiftDate, shiftForm.endTime),
        operatingHours: shiftForm.operatingHours,
        standbyHours: shiftForm.standbyHours || undefined,
        meterStart: shiftForm.meterStart ? Number(shiftForm.meterStart) : undefined,
        meterEnd: shiftForm.meterEnd ? Number(shiftForm.meterEnd) : undefined,
        workArea: shiftForm.workArea || undefined,
        delayReason: shiftForm.delayReason || undefined,
        safetyIncident: shiftForm.safetyIncident,
        breakdownFlag: shiftForm.breakdownFlag,
        notes: shiftForm.notes || undefined,
      });
      setBooking((b) => (b ? { ...b, miningShiftLogs: [created as MiningShiftLogView, ...b.miningShiftLogs] } : b));
      setPanel(null);
    });
  }

  async function submitProduction() {
    if (!prodForm.quantity) {
      setError("A production quantity is required");
      return;
    }
    await run(async () => {
      const created = await api.createMiningProduction(bookingId, {
        productionDate: isoFrom(prodForm.productionDate, "00:00"),
        quantity: Number(prodForm.quantity),
        unit: prodForm.unit,
        workArea: prodForm.workArea || undefined,
        notes: prodForm.notes || undefined,
      });
      setBooking((b) => (b ? { ...b, miningProductionRecords: [created as MiningProductionRecordView, ...b.miningProductionRecords] } : b));
      setPanel(null);
    });
  }

  async function submitDowntime() {
    await run(async () => {
      const created = await api.reportMiningDowntime(bookingId, {
        faultDescription: dtForm.faultDescription,
        severity: dtForm.severity,
        type: dtForm.type,
        startedAt: new Date().toISOString(),
        replacementDecided: dtForm.replacementDecided,
        customerNotified: dtForm.customerNotified,
      });
      setBooking((b) => (b ? { ...b, miningDowntimeRecords: [created as MiningDowntimeRecordView, ...b.miningDowntimeRecords] } : b));
      setPanel(null);
    });
  }

  async function acknowledgeDowntime(id: string, status: string) {
    await run(async () => {
      const updated = await api.updateMiningDowntime(id, { status });
      setBooking((b) => (b ? { ...b, miningDowntimeRecords: b.miningDowntimeRecords.map((d) => (d.id === id ? updated as MiningDowntimeRecordView : d)) } : b));
    });
  }

  async function submitChangeOrder() {
    await run(async () => {
      const change: Record<string, unknown> = {};
      if (coForm.newStart) change.newStartAt = isoFrom(coForm.newStart, "08:00");
      if (coForm.newEnd) change.newEndAt = isoFrom(coForm.newEnd, "18:00");
      const created = await api.createMiningChangeOrder(bookingId, { reason: coForm.reason, change });
      setBooking((b) => (b ? { ...b, miningChangeOrders: [created as MiningChangeOrderView, ...b.miningChangeOrders] } : b));
      setPanel(null);
    });
  }

  async function decideChangeOrder(id: string, decision: "APPROVE" | "REJECT") {
    await run(async () => {
      const updated = await api.decideMiningChangeOrder(id, { decision });
      setBooking((b) => (b ? { ...b, miningChangeOrders: b.miningChangeOrders.map((c) => (c.id === id ? updated as MiningChangeOrderView : c)) } : b));
    });
  }

  async function submitEvent() {
    await run(async () => {
      const created = await api.createMiningEvent(bookingId, {
        type: evForm.type,
        reason: evForm.reason || undefined,
        reference: evForm.reference || undefined,
      });
      setBooking((b) => (b ? { ...b, miningOperationalEvents: [created as MiningOperationalEventView, ...b.miningOperationalEvents] } : b));
      setPanel(null);
    });
  }

  if (loading) {
    return <RoleCommandShell user={null}><p className="muted">Loading the mining booking…</p></RoleCommandShell>;
  }

  if (!booking) {
    return (
      <RoleCommandShell user={me} title="Mining booking">
        <div className="card"><div className="error">{error ?? "Booking not found"}</div></div>
        <p className="hint"><Link href="/mining">← Mining console</Link></p>
      </RoleCommandShell>
    );
  }

  return (
    <RoleCommandShell
      user={me}
      title={`Mining booking ${booking.reference}`}
      headerActions={<StatusBadge status={booking.status} category="booking" />}
    >
      <PlatformDisclaimer variant="dispatch" />
      {error ? <div className="card"><div className="error">{error}</div></div> : null}

      <p className="muted">
        <Link href="/mining">← Mining console</Link>
        {booking.miningProject ? <> · Project {booking.miningProject.name}</> : null}
      </p>

      <div className="card">
        <h2>Summary</h2>
        <div className="row"><span className="k">Machine</span><span>{booking.machine?.title ?? "—"}</span></div>
        <div className="row"><span className="k">Mine site</span><span>{booking.mineSite?.name ?? "—"}{booking.siteAddress ? ` · ${booking.siteAddress}` : ""}</span></div>
        <div className="row"><span className="k">Window</span><span>{new Date(booking.startAt).toLocaleString()} → {new Date(booking.endAt).toLocaleString()}</span></div>
        <div className="row"><span className="k">Pricing basis</span><span>{booking.miningProfile?.pricingBasis ?? "—"}{booking.miningProfile ? ` · ${booking.miningProfile.shiftsPerDay} shift(s)/day` : ""}</span></div>
        <div className="row"><span className="k"><b>Customer total</b></span><span><b>{naira(booking.customerTotalMinor)}</b></span></div>
      </div>

      <div className="inline" style={{ gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        {canOperate ? <button className="btn sm" onClick={() => setPanel(panel === "shift" ? null : "shift")}>Record shift log</button> : null}
        {canOperate ? <button className="btn sm" onClick={() => setPanel(panel === "production" ? null : "production")}>Record production</button> : null}
        {canOperate ? <button className="btn sm" onClick={() => setPanel(panel === "downtime" ? null : "downtime")}>Report breakdown</button> : null}
        {canProject ? <button className="btn sm" onClick={() => setPanel(panel === "change" ? null : "change")}>Request change / extension</button> : null}
        {canOperate ? <button className="btn sm ghost" onClick={() => setPanel(panel === "event" ? null : "event")}>Record event</button> : null}
      </div>

      {panel === "shift" ? (
        <div className="card">
          <h2>Record shift log</h2>
          <div className="field-row">
            <div><label htmlFor="s-date">Shift date</label><input id="s-date" type="date" value={shiftForm.shiftDate} onChange={(e) => setShiftForm({ ...shiftForm, shiftDate: e.target.value })} /></div>
            <div><label htmlFor="s-name">Shift name</label><input id="s-name" value={shiftForm.shiftName} onChange={(e) => setShiftForm({ ...shiftForm, shiftName: e.target.value })} /></div>
          </div>
          <div className="field-row">
            <div><label htmlFor="s-start">Start</label><input id="s-start" type="time" value={shiftForm.startTime} onChange={(e) => setShiftForm({ ...shiftForm, startTime: e.target.value })} /></div>
            <div><label htmlFor="s-end">End</label><input id="s-end" type="time" value={shiftForm.endTime} onChange={(e) => setShiftForm({ ...shiftForm, endTime: e.target.value })} /></div>
          </div>
          <div className="field-row">
            <div><label htmlFor="s-hours">Operating hours</label><input id="s-hours" type="number" min="0" value={shiftForm.operatingHours} onChange={(e) => setShiftForm({ ...shiftForm, operatingHours: Number(e.target.value) || 0 })} /></div>
            <div><label htmlFor="s-standby">Standby hours</label><input id="s-standby" type="number" min="0" value={shiftForm.standbyHours} onChange={(e) => setShiftForm({ ...shiftForm, standbyHours: Number(e.target.value) || 0 })} /></div>
          </div>
          <div className="field-row">
            <div><label htmlFor="s-meter-start">Meter start</label><input id="s-meter-start" type="number" min="0" value={shiftForm.meterStart} onChange={(e) => setShiftForm({ ...shiftForm, meterStart: e.target.value })} /></div>
            <div><label htmlFor="s-meter-end">Meter end</label><input id="s-meter-end" type="number" min="0" value={shiftForm.meterEnd} onChange={(e) => setShiftForm({ ...shiftForm, meterEnd: e.target.value })} /></div>
          </div>
          <label htmlFor="s-area">Work area / pit section</label>
          <input id="s-area" value={shiftForm.workArea} onChange={(e) => setShiftForm({ ...shiftForm, workArea: e.target.value })} />
          <label htmlFor="s-delay">Delay reason</label>
          <input id="s-delay" value={shiftForm.delayReason} onChange={(e) => setShiftForm({ ...shiftForm, delayReason: e.target.value })} />
          <label htmlFor="s-notes">Handover notes</label>
          <textarea id="s-notes" rows={2} value={shiftForm.notes} onChange={(e) => setShiftForm({ ...shiftForm, notes: e.target.value })} />
          <label className="inline" style={{ gap: 8 }}><input type="checkbox" style={{ width: "auto" }} checked={shiftForm.safetyIncident} onChange={(e) => setShiftForm({ ...shiftForm, safetyIncident: e.target.checked })} /><span>Safety incident</span></label>
          <label className="inline" style={{ gap: 8 }}><input type="checkbox" style={{ width: "auto" }} checked={shiftForm.breakdownFlag} onChange={(e) => setShiftForm({ ...shiftForm, breakdownFlag: e.target.checked })} /><span>Breakdown during shift</span></label>
          <button onClick={submitShift} disabled={busy}>{busy ? "Saving…" : "Save shift log"}</button>
        </div>
      ) : null}

      {panel === "production" ? (
        <div className="card">
          <h2>Record production</h2>
          <div className="field-row">
            <div><label htmlFor="p-date">Production date</label><input id="p-date" type="date" value={prodForm.productionDate} onChange={(e) => setProdForm({ ...prodForm, productionDate: e.target.value })} /></div>
            <div><label htmlFor="p-qty">Quantity</label><input id="p-qty" type="number" min="0" value={prodForm.quantity} onChange={(e) => setProdForm({ ...prodForm, quantity: e.target.value })} /></div>
          </div>
          <label htmlFor="p-unit">Unit</label>
          <select id="p-unit" value={prodForm.unit} onChange={(e) => setProdForm({ ...prodForm, unit: e.target.value })}>
            {PRODUCTION_UNITS.map((u) => <option key={u} value={u}>{u.replace(/_/g, " ").toLowerCase()}</option>)}
          </select>
          <label htmlFor="p-area">Work area / pit section</label>
          <input id="p-area" value={prodForm.workArea} onChange={(e) => setProdForm({ ...prodForm, workArea: e.target.value })} />
          <label htmlFor="p-notes">Notes</label>
          <textarea id="p-notes" rows={2} value={prodForm.notes} onChange={(e) => setProdForm({ ...prodForm, notes: e.target.value })} />
          <p className="hint">A quantity is always recorded with its unit — never a bare number.</p>
          <button onClick={submitProduction} disabled={busy}>{busy ? "Saving…" : "Save production record"}</button>
        </div>
      ) : null}

      {panel === "downtime" ? (
        <div className="card">
          <h2>Report breakdown</h2>
          <label htmlFor="d-fault">Fault description</label>
          <textarea id="d-fault" rows={2} value={dtForm.faultDescription} onChange={(e) => setDtForm({ ...dtForm, faultDescription: e.target.value })} />
          <div className="field-row">
            <div>
              <label htmlFor="d-type">Type</label>
              <select id="d-type" value={dtForm.type} onChange={(e) => setDtForm({ ...dtForm, type: e.target.value })}>
                {DOWNTIME_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="d-sev">Severity</label>
              <select id="d-sev" value={dtForm.severity} onChange={(e) => setDtForm({ ...dtForm, severity: e.target.value })}>
                {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>
          <label className="inline" style={{ gap: 8 }}><input type="checkbox" style={{ width: "auto" }} checked={dtForm.replacementDecided} onChange={(e) => setDtForm({ ...dtForm, replacementDecided: e.target.checked })} /><span>Replacement equipment arranged</span></label>
          <label className="inline" style={{ gap: 8 }}><input type="checkbox" style={{ width: "auto" }} checked={dtForm.customerNotified} onChange={(e) => setDtForm({ ...dtForm, customerNotified: e.target.checked })} /><span>Customer notified</span></label>
          <button onClick={submitDowntime} disabled={busy}>{busy ? "Saving…" : "Report breakdown"}</button>
        </div>
      ) : null}

      {panel === "change" ? (
        <div className="card">
          <h2>Request change / extension</h2>
          <p className="muted">Material changes are recorded and require approval — an approved booking is never silently altered.</p>
          <label htmlFor="c-reason">Reason</label>
          <textarea id="c-reason" rows={2} value={coForm.reason} onChange={(e) => setCoForm({ ...coForm, reason: e.target.value })} placeholder="e.g. Extend by 3 days — additional overburden stripping" />
          <div className="field-row">
            <div><label htmlFor="c-start">New start (optional)</label><input id="c-start" type="date" value={coForm.newStart} onChange={(e) => setCoForm({ ...coForm, newStart: e.target.value })} /></div>
            <div><label htmlFor="c-end">New end (optional)</label><input id="c-end" type="date" value={coForm.newEnd} onChange={(e) => setCoForm({ ...coForm, newEnd: e.target.value })} /></div>
          </div>
          <button onClick={submitChangeOrder} disabled={busy || coForm.reason.trim().length < 3}>{busy ? "Saving…" : "Submit change request"}</button>
        </div>
      ) : null}

      {panel === "event" ? (
        <div className="card">
          <h2>Record operational event</h2>
          <label htmlFor="e-type">Event type</label>
          <select id="e-type" value={evForm.type} onChange={(e) => setEvForm({ ...evForm, type: e.target.value })}>
            {EVENT_TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ").toLowerCase()}</option>)}
          </select>
          <label htmlFor="e-reason">Reason / notes</label>
          <input id="e-reason" value={evForm.reason} onChange={(e) => setEvForm({ ...evForm, reason: e.target.value })} />
          <label htmlFor="e-ref">Reference</label>
          <input id="e-ref" value={evForm.reference} onChange={(e) => setEvForm({ ...evForm, reference: e.target.value })} />
          <button onClick={submitEvent} disabled={busy}>{busy ? "Saving…" : "Record event"}</button>
        </div>
      ) : null}

      <div className="card">
        <h2>Shift logs ({booking.miningShiftLogs.length})</h2>
        {booking.miningShiftLogs.length === 0 ? (
          <p className="muted">No shift logs recorded yet.</p>
        ) : (
          booking.miningShiftLogs.map((s) => (
            <div key={s.id} style={{ paddingBottom: 10, marginBottom: 10, borderBottom: "1px solid var(--border)" }}>
              <div className="row" style={{ border: "none", padding: 0 }}>
                <span><strong>{s.shiftName}</strong> · {new Date(s.shiftDate).toLocaleDateString()}</span>
                {s.safetyIncident ? <StatusBadge status="FLAGGED" category="generic" label="Safety incident" /> : null}
              </div>
              <div className="muted">
                {Number(s.operatingHours)}h operating{s.standbyHours ? ` · ${Number(s.standbyHours)}h standby` : ""}
                {s.workArea ? ` · ${s.workArea}` : ""}
                {s.meterStart && s.meterEnd ? ` · meter ${Number(s.meterStart)}→${Number(s.meterEnd)}` : ""}
              </div>
              {s.notes ? <div className="muted">{s.notes}</div> : null}
            </div>
          ))
        )}
      </div>

      <div className="card">
        <h2>Production records ({booking.miningProductionRecords.length})</h2>
        {booking.miningProductionRecords.length === 0 ? (
          <p className="muted">No production recorded yet.</p>
        ) : (
          booking.miningProductionRecords.map((p) => (
            <div className="row" key={p.id}>
              <span className="k">{new Date(p.productionDate).toLocaleDateString()}{p.workArea ? ` · ${p.workArea}` : ""}</span>
              <span>{Number(p.quantity)} {p.unit.replace(/_/g, " ").toLowerCase()}</span>
            </div>
          ))
        )}
      </div>

      <div className="card">
        <h2>Downtime &amp; maintenance ({booking.miningDowntimeRecords.length})</h2>
        {booking.miningDowntimeRecords.length === 0 ? (
          <p className="muted">No downtime recorded.</p>
        ) : (
          booking.miningDowntimeRecords.map((d) => (
            <div key={d.id} style={{ paddingBottom: 10, marginBottom: 10, borderBottom: "1px solid var(--border)" }}>
              <div className="row" style={{ border: "none", padding: 0 }}>
                <span>{d.type} · {d.faultDescription}</span>
                <StatusBadge status={d.status} category="generic" label={d.status} />
              </div>
              <div className="muted">
                Started {new Date(d.startedAt).toLocaleString()}
                {d.durationMinutes ? ` · ${d.durationMinutes} min` : ""}
                {d.severity ? ` · severity ${d.severity}` : ""}
              </div>
              {canManage && d.status !== "RESOLVED" ? (
                <div className="inline" style={{ gap: 6, marginTop: 6 }}>
                  {DOWNTIME_STATUSES.filter((st) => st !== d.status).slice(0, 3).map((st) => (
                    <button key={st} className="btn sm ghost" onClick={() => acknowledgeDowntime(d.id, st)} disabled={busy}>{st}</button>
                  ))}
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>

      <div className="card">
        <h2>Change orders ({booking.miningChangeOrders.length})</h2>
        {booking.miningChangeOrders.length === 0 ? (
          <p className="muted">No change orders.</p>
        ) : (
          booking.miningChangeOrders.map((c) => (
            <div key={c.id} style={{ paddingBottom: 10, marginBottom: 10, borderBottom: "1px solid var(--border)" }}>
              <div className="row" style={{ border: "none", padding: 0 }}>
                <span>{c.reference} · {c.reason}</span>
                <StatusBadge status={c.status} category="generic" label={c.status} />
              </div>
              {c.status === "REQUESTED" || c.status === "PENDING" ? (
                <div className="inline" style={{ gap: 6, marginTop: 6 }}>
                  <button className="btn sm" onClick={() => decideChangeOrder(c.id, "APPROVE")} disabled={busy}>Approve</button>
                  <button className="btn sm ghost" onClick={() => decideChangeOrder(c.id, "REJECT")} disabled={busy}>Reject</button>
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>

      <div className="card">
        <h2>Operational events ({booking.miningOperationalEvents.length})</h2>
        {booking.miningOperationalEvents.length === 0 ? (
          <p className="muted">No operational events recorded.</p>
        ) : (
          booking.miningOperationalEvents.map((e) => (
            <div className="row" key={e.id}>
              <span className="k">{e.type.replace(/_/g, " ").toLowerCase()}</span>
              <span className="muted">{new Date(e.occurredAt).toLocaleString()}{e.reason ? ` · ${e.reason}` : ""}</span>
            </div>
          ))
        )}
      </div>
    </RoleCommandShell>
  );
}
