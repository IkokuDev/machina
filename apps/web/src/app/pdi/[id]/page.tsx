"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type CurrentUser, type PdiOrderView } from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";
import PresentationNotice from "@/components/PresentationNotice";
import { RoleCommandShell } from "@/components/RoleCommandShell";
import { StatusBadge } from "@/components/StatusBadge";
import { isPresentationMode } from "@/lib/mode";

/**
 * Technician pre-delivery inspection (pilot hardening, Parts 2 & 3).
 *
 * This is the destination of the `pdi.scheduled` notification link
 * (`/pdi/<id>`). The route authenticates the visitor before showing anything —
 * `api.getPdi` is a server-authorised read, so a forwarded link exposes
 * nothing to an unauthenticated or unrelated user. The whole flow the pilot
 * needs lives here: view the assignment, accept/start it, complete the
 * checklist, attach evidence, submit a pass/fail, and read what happens next.
 */

/** Standard pre-delivery checklist. Used when an order has no items yet. */
const DEFAULT_CHECKLIST: { code: string; label: string }[] = [
  { code: "machine.identification", label: "Machine identity & serial number match the booking" },
  { code: "machine.exterior", label: "Exterior condition — no new damage, dents or leaks" },
  { code: "machine.fluids", label: "Fluids and lubricants at the correct levels" },
  { code: "machine.tyres_tracks", label: "Tyres / tracks / undercarriage serviceable" },
  { code: "machine.controls", label: "Controls, brakes and steering function correctly" },
  { code: "machine.safety", label: "Safety devices, alarms and guards present and working" },
  { code: "machine.attachments", label: "Attachments and quick-couplers secure" },
  { code: "machine.dispatch_ready", label: "Machine starts, runs and is fit for dispatch" },
];

interface ChecklistRow {
  code: string;
  label: string;
  passed: boolean | null;
  note: string;
  assetId: string | null;
  assetName: string | null;
  uploading: boolean;
  uploadError: string | null;
}

function formatWhen(value: string | null): string {
  if (!value) return "Not yet scheduled";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "Not yet scheduled" : d.toLocaleString();
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the file"));
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

export default function PdiDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const router = useRouter();

  const [order, setOrder] = useState<PdiOrderView | null>(null);
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [missing, setMissing] = useState(false);

  const [rows, setRows] = useState<ChecklistRow[]>([]);
  const [summary, setSummary] = useState("");
  const [acting, setActing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setForbidden(false);
    setMissing(false);
    try {
      const [res, meRes] = await Promise.all([api.getPdi(id), api.me()]);
      setOrder(res);
      setMe(meRes);
      setSummary(res.summary ?? "");
      const source = res.checklist.length > 0 ? res.checklist : DEFAULT_CHECKLIST.map((c, i) => ({
        id: `default-${i}`,
        code: c.code,
        label: c.label,
        passed: null,
        note: null,
        assetId: null,
        sortOrder: i,
      }));
      setRows(
        source.map((item) => ({
          code: item.code,
          label: item.label,
          passed: item.passed ?? null,
          note: item.note ?? "",
          assetId: item.assetId ?? null,
          assetName: null,
          uploading: false,
          uploadError: null,
        })),
      );
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        clearTokens();
        router.replace("/login");
        return;
      }
      if (e instanceof ApiError && e.status === 403) {
        setForbidden(true);
      } else if (e instanceof ApiError && e.status === 404) {
        setMissing(true);
      } else {
        setError(e instanceof ApiError ? e.message : "Could not load the inspection");
      }
    } finally {
      setLoading(false);
    }
  }, [id, router]);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void load();
  }, [router, load]);

  const bookingClosed =
    order != null && ["CANCELLED", "REFUNDED", "EXPIRED"].includes(order.booking?.status ?? "");
  const editable = order != null && (order.status === "SCHEDULED" || order.status === "IN_PROGRESS") && !bookingClosed;
  const completed = order != null && ["PASSED", "FAILED", "WAIVED"].includes(order.status);
  const allAnswered = rows.length > 0 && rows.every((r) => r.passed !== null);

  function patchRow(code: string, patch: Partial<ChecklistRow>) {
    setRows((prev) => prev.map((r) => (r.code === code ? { ...r, ...patch } : r)));
  }

  async function accept() {
    setActionError(null);
    setSuccess(null);
    setActing(true);
    try {
      const res = await api.acceptPdi(id);
      setOrder(res);
      setSuccess("Inspection started. Work through the checklist below.");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        clearTokens();
        router.replace("/login");
        return;
      }
      setActionError(e instanceof ApiError ? e.message : "Could not start the inspection");
    } finally {
      setActing(false);
    }
  }

  async function uploadEvidence(code: string, file: File) {
    setActionError(null);
    patchRow(code, { uploading: true, uploadError: null });
    try {
      const dataBase64 = await readFileAsBase64(file);
      const asset = await api.uploadAsset({
        kind: file.type.startsWith("image/") ? "PHOTO" : "DOCUMENT",
        fileName: file.name,
        mimeType: file.type || "application/octet-stream",
        dataBase64,
      });
      patchRow(code, { assetId: asset.id, assetName: file.name, uploading: false });
    } catch (e) {
      const message =
        e instanceof ApiError ? e.message : "Upload failed — check the file type and size, then try again";
      patchRow(code, { uploading: false, uploadError: message });
    }
  }

  async function submit() {
    setActionError(null);
    setSuccess(null);
    if (!allAnswered) {
      setActionError("Answer every checklist item before submitting.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.submitPdi(id, {
        summary: summary.trim() || undefined,
        items: rows.map((r) => ({
          code: r.code,
          label: r.label,
          passed: r.passed === true,
          ...(r.note.trim() ? { note: r.note.trim() } : {}),
          ...(r.assetId ? { assetId: r.assetId } : {}),
        })),
      });
      setOrder(res);
      setSuccess(res.status === "PASSED" ? "Inspection passed and submitted." : "Inspection submitted as failed.");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        clearTokens();
        router.replace("/login");
        return;
      }
      setActionError(e instanceof ApiError ? e.message : "Could not submit the inspection");
    } finally {
      setSubmitting(false);
    }
  }

  const nextStep = useMemo(() => {
    if (!order) return null;
    if (order.status === "SCHEDULED") return "Accept the inspection to begin the checklist.";
    if (order.status === "IN_PROGRESS") return "Complete every item and submit the pass/fail result.";
    if (order.status === "PASSED") return "The booking is cleared to move to dispatch.";
    if (order.status === "FAILED")
      return "A failed inspection blocks dispatch. Operations will arrange a fix, swap, refund or authorised waiver.";
    if (order.status === "WAIVED") return "This inspection was waived by an authorised override; no action is required.";
    return null;
  }, [order]);

  return (
    <RoleCommandShell user={me} title="Inspection">
      <PlatformDisclaimer variant="pdi" />

      <p className="muted">
        <Link href="/pdi">← All inspections</Link>
      </p>

      {loading ? <div className="card"><span className="skeleton line long" /><span className="skeleton line short" /></div> : null}

      {forbidden ? (
        <div className="state-box">
          <span className="state-icon" aria-hidden>⊘</span>
          <h2 className="state-title">Not available</h2>
          <p className="state-desc">
            You do not have access to this inspection. Only the assigned technician (or operations) may open it.
          </p>
        </div>
      ) : null}

      {missing ? (
        <div className="state-box">
          <span className="state-icon" aria-hidden>📋</span>
          <h2 className="state-title">Inspection not found</h2>
          <p className="state-desc">This link may be out of date. Check with operations for the current inspection link.</p>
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

      {order ? (
        <>
          <div className="card">
            <div className="row">
              <span className="k">Booking</span>
              <span>{order.booking?.reference ?? "—"}</span>
            </div>
            <div className="row">
              <span className="k">Status</span>
              <StatusBadge status={order.status} category="pdi" />
            </div>
            <div className="row">
              <span className="k">Machine</span>
              <span>
                {order.booking?.machine?.title ?? "—"}
                {order.booking?.machine?.class ? (
                  <>
                    <br />
                    <span className="muted">{order.booking.machine.class.name}</span>
                  </>
                ) : null}
              </span>
            </div>
            <div className="row">
              <span className="k">Location</span>
              <span>{order.booking?.siteAddress ?? "As advised by operations"}</span>
            </div>
            <div className="row">
              <span className="k">Scheduled</span>
              <span>{formatWhen(order.scheduledAt)}</span>
            </div>
            {order.startedAt ? (
              <div className="row">
                <span className="k">Started</span>
                <span>{formatWhen(order.startedAt)}</span>
              </div>
            ) : null}
            {nextStep ? (
              <p className="muted" style={{ marginTop: 10 }}>
                {nextStep}
              </p>
            ) : null}
          </div>

          {bookingClosed ? (
            <div className="card">
              <h2>Booking {order.booking?.status}</h2>
              <p className="muted">
                This booking is {order.booking?.status?.toLowerCase()} — the inspection can no longer be started.
              </p>
            </div>
          ) : null}

          {order.status === "SCHEDULED" && !bookingClosed ? (
            <div className="card">
              <h2>Start inspection</h2>
              <p className="muted">Accept this assignment to begin. This records the start time and is safe to repeat.</p>
              <button disabled={acting} onClick={() => void accept()}>
                {acting ? "Starting…" : "Accept & start inspection"}
              </button>
            </div>
          ) : null}

          {editable ? (
            <div className="card">
              <h2>Checklist</h2>
              {rows.map((row) => (
                <div className="item" key={row.code}>
                  <div className="item-head">
                    <strong style={{ fontSize: "0.86rem", fontWeight: 500 }}>{row.label}</strong>
                    <div className="inline">
                      <button
                        className={row.passed === true ? "" : "ghost"}
                        style={{ width: "auto", margin: 0, padding: "5px 12px", fontSize: "0.8rem" }}
                        onClick={() => patchRow(row.code, { passed: true })}
                      >
                        Pass
                      </button>
                      <button
                        className={row.passed === false ? "" : "ghost"}
                        style={{ width: "auto", margin: 0, padding: "5px 12px", fontSize: "0.8rem" }}
                        onClick={() => patchRow(row.code, { passed: false })}
                      >
                        Fail
                      </button>
                    </div>
                  </div>
                  <input
                    style={{ marginTop: 8 }}
                    placeholder="Note (optional)"
                    value={row.note}
                    onChange={(e) => patchRow(row.code, { note: e.target.value })}
                  />
                  <div className="inline" style={{ marginTop: 8 }}>
                    {isPresentationMode ? (
                      <span className="muted">Evidence upload disabled in Presentation Mode (demo — nothing stored).</span>
                    ) : (
                      <>
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          disabled={row.uploading}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void uploadEvidence(row.code, file);
                            e.target.value = "";
                          }}
                        />
                        {row.uploading ? <span className="muted">Uploading…</span> : null}
                        {row.assetId ? <span className="muted">Evidence attached{row.assetName ? `: ${row.assetName}` : ""}</span> : null}
                      </>
                    )}
                  </div>
                  {row.uploadError ? <div className="error">{row.uploadError}</div> : null}
                </div>
              ))}

              <label htmlFor="pdi-summary">Summary (optional)</label>
              <textarea
                id="pdi-summary"
                rows={3}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Anything operations should know about this machine"
              />

              <button disabled={submitting || !allAnswered} onClick={() => void submit()}>
                {submitting ? "Submitting…" : "Submit inspection"}
              </button>
              {!allAnswered ? (
                <p className="muted" style={{ marginTop: 8 }}>
                  Answer every item (pass or fail) to enable submission.
                </p>
              ) : null}
            </div>
          ) : null}

          {completed ? (
            <div className="card">
              <h2>Result</h2>
              <div className="row">
                <span className="k">Outcome</span>
                <StatusBadge status={order.status} category="pdi" />
              </div>
              {order.summary ? (
                <div className="row">
                  <span className="k">Summary</span>
                  <span>{order.summary}</span>
                </div>
              ) : null}
              {order.waiverReason ? (
                <div className="row">
                  <span className="k">Waiver reason</span>
                  <span>{order.waiverReason}</span>
                </div>
              ) : null}
              {order.checklist.length > 0 ? (
                <ul className="checklist">
                  {order.checklist.map((item) => (
                    <li key={item.id}>
                      <span>{item.label}</span>
                      <span className={item.passed ? "done" : "todo"}>{item.passed ? "Pass" : "Fail"}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {nextStep ? (
                <p className="muted" style={{ marginTop: 10 }}>
                  {nextStep}
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      {actionError ? (
        <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{actionError}</span></div>
      ) : null}
      {success ? (
        <div className="alert alert-success"><span className="alert-icon" aria-hidden>✓</span><span>{success}</span></div>
      ) : null}
    </RoleCommandShell>
  );
}
