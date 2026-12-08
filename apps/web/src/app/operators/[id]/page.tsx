"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api, ApiError, type DirectoryOperatorProfile } from "@/lib/api";
import { naira, OperatorAvatar, RatingBadge } from "@/components/OperatorCard";
import { StatusBadge } from "@/components/StatusBadge";

/**
 * Customer-facing operator profile (UX correction §5.2). Renders only the
 * customer-safe projection the API returns — never the operator's phone number,
 * identity documents or internal verification notes.
 */

function formatMonth(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-NG", { month: "short", year: "numeric" });
}

export default function OperatorProfilePage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const [operator, setOperator] = useState<DirectoryOperatorProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        setOperator(await api.directoryOperator(id));
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "Could not load this operator profile");
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  return (
    <main className="shell wide">
      <div className="brand">
        <h1>Groundline</h1>
        <span>operator profile</span>
      </div>
      <p className="muted">
        <Link href="/directory">← Back to the directory</Link>
      </p>

      {loading ? <p className="muted">Loading profile…</p> : null}

      {error ? (
        <div className="card">
          <div className="error">{error}</div>
          <p className="hint">
            This operator may not be verified and published yet. <Link href="/directory">Browse verified operators</Link>.
          </p>
        </div>
      ) : null}

      {operator ? (
        <>
          <div className="card">
            <div className="op-head">
              <OperatorAvatar operator={operator} large />
              <div className="op-head-main">
                <div className="item-head">
                  <h2 style={{ margin: 0 }}>{operator.fullName}</h2>
                  {operator.verified ? <span className="badge-verified">✓ Verified</span> : null}
                </div>
                {operator.headline ? <p className="muted" style={{ marginTop: 4 }}>{operator.headline}</p> : null}
                <div className="op-meta">
                  <RatingBadge operator={operator} />
                  <span>{operator.completedJobs} completed job{operator.completedJobs === 1 ? "" : "s"}</span>
                  {operator.yearsExperience ? <span>{operator.yearsExperience} yrs experience</span> : null}
                  <StatusBadge status={operator.availabilityStatus} category="availability" />
                  {operator.serviceAreas.length > 0 ? (
                    <span>{operator.serviceAreas.map((s) => s.name).join(", ")}</span>
                  ) : null}
                  {operator.languages.length > 0 ? <span>Speaks {operator.languages.join(", ")}</span> : null}
                </div>
              </div>
            </div>

            <div className="row" style={{ marginTop: 14 }}>
              <span className="k">Daily all-in rate</span>
              <span><b>{naira(operator.dailyRateMinor)}</b> / day</span>
            </div>

            <div className="op-actions">
              <Link href="/book" className="btn">Select this operator</Link>
              <Link href="/directory" className="btn ghost">Compare others</Link>
            </div>
          </div>

          {operator.summary ? (
            <div className="card profile-section">
              <span className="eyebrow">About</span>
              <h3>Professional summary</h3>
              <p className="muted">{operator.summary}</p>
            </div>
          ) : null}

          <div className="card profile-section">
            <span className="eyebrow">Competencies</span>
            <h3>Machines &amp; skills</h3>
            {operator.competencies.length === 0 ? (
              <p className="muted">No machine competencies listed yet.</p>
            ) : (
              <div className="chips">
                {operator.competencies.map((c) => (
                  <span className="chip" key={c.code}>{c.name}</span>
                ))}
              </div>
            )}
          </div>

          <div className="card profile-section">
            <span className="eyebrow">Experience</span>
            <h3>Project &amp; work history</h3>
            {operator.experiences.length === 0 ? (
              <p className="muted">No project history listed yet.</p>
            ) : (
              operator.experiences.map((e, i) => (
                <div className="timeline-item" key={i}>
                  <div className="item-head">
                    <strong>{e.role}</strong>
                    {e.verified ? <span className="badge-verified">✓ Verified</span> : null}
                  </div>
                  <p className="hint" style={{ marginTop: 2 }}>
                    {e.projectType} · {formatMonth(e.startedAt)} → {e.endedAt ? formatMonth(e.endedAt) : "present"}
                  </p>
                  {e.machineClasses.length > 0 ? (
                    <div className="chips" style={{ marginTop: 6 }}>
                      {e.machineClasses.map((m) => <span className="chip" key={m}>{m}</span>)}
                    </div>
                  ) : null}
                  {e.description ? <p className="muted" style={{ marginTop: 6 }}>{e.description}</p> : null}
                </div>
              ))
            )}
          </div>

          <div className="card profile-section">
            <span className="eyebrow">Verification</span>
            <h3>Credentials</h3>
            {operator.credentials.length === 0 ? (
              <p className="muted">No credentials on record.</p>
            ) : (
              operator.credentials.map((c, i) => (
                <div className="row" key={i}>
                  <span className="k">{c.credentialType}</span>
                  <span>
                    {c.verified ? <span className="badge-verified">Verified</span> : "Pending review"}
                    {c.expiresAt ? ` · expires ${new Date(c.expiresAt).toLocaleDateString("en-NG")}` : ""}
                    {c.expired ? " · expired" : ""}
                  </span>
                </div>
              ))
            )}
            <p className="hint">
              Verification confirms a credential was reviewed. Document images are never shown publicly.
            </p>
          </div>

          <div className="card profile-section">
            <span className="eyebrow">Reliability</span>
            <h3>Marketplace record</h3>
            <div className="row"><span className="k">Completed jobs</span><span>{operator.reliability.completedJobs}</span></div>
            <div className="row">
              <span className="k">Customer rating</span>
              <span>
                {operator.reliability.rating !== null
                  ? `★ ${operator.reliability.rating.toFixed(1)} (${operator.reliability.reviewCount} reviews)`
                  : operator.reliability.ratingLabel ?? "Not yet rated"}
              </span>
            </div>
            <div className="row">
              <span className="k">Response time</span>
              <span>{operator.responseMinutes !== null ? `~${operator.responseMinutes} min` : "—"}</span>
            </div>
            <div className="row">
              <span className="k">Member since</span>
              <span>{operator.verifiedAt ? new Date(operator.verifiedAt).toLocaleDateString("en-NG") : "—"}</span>
            </div>
            <p className="hint">A rating is only shown once there are enough completed jobs to make it meaningful.</p>
          </div>

          <div className="card profile-section">
            <span className="eyebrow">Reviews</span>
            <h3>What customers say</h3>
            {operator.reviews.length === 0 ? (
              <p className="muted">No reviews yet.</p>
            ) : (
              operator.reviews.map((r, i) => (
                <div className="timeline-item" key={i}>
                  <div className="stars">{"★".repeat(Math.max(0, Math.min(5, Math.round(r.rating))))}</div>
                  {r.comment ? <p className="muted" style={{ marginTop: 4 }}>{r.comment}</p> : null}
                  <p className="hint">{new Date(r.createdAt).toLocaleDateString("en-NG")}</p>
                </div>
              ))
            )}
          </div>

          <div className="card profile-section">
            <span className="eyebrow">Expectations</span>
            <h3>Safety &amp; conduct</h3>
            <ul className="checklist">
              <li><span>Machine operated to the site&apos;s safety requirements</span><span className="done">required</span></li>
              <li><span>Daily machine checks before work begins</span><span className="done">required</span></li>
              <li><span>Contact details are shared only once a booking is confirmed</span><span className="done">privacy</span></li>
            </ul>
            <div className="op-actions">
              <Link href="/book" className="btn">Select this operator</Link>
            </div>
          </div>
        </>
      ) : null}
    </main>
  );
}
