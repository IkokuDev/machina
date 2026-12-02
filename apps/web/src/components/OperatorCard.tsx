"use client";

import Link from "next/link";
import type { DirectoryOperator } from "@/lib/api";

/**
 * The customer-facing operator selection card (UX correction §5.3). Shared by
 * the order builder and the supply directory so a professional always looks the
 * same wherever a customer meets them.
 */

export function naira(minor: string | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

const AVAILABILITY_LABEL: Record<string, string> = {
  AVAILABLE: "Available now",
  BUSY: "Currently busy",
  UNAVAILABLE: "Unavailable",
};

export function OperatorAvatar({ operator, large = false }: { operator: DirectoryOperator; large?: boolean }) {
  return (
    <div className={`avatar ${large ? "lg" : ""}`} aria-hidden>
      {operator.photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={operator.photoUrl} alt="" />
      ) : (
        <span>{initials(operator.fullName)}</span>
      )}
    </div>
  );
}

export function RatingBadge({ operator }: { operator: DirectoryOperator }) {
  if (operator.rating !== null) {
    return (
      <span className="stars">
        ★ {operator.rating.toFixed(1)} <span className="muted">({operator.reviewCount})</span>
      </span>
    );
  }
  return <span className="muted">{operator.ratingLabel ?? "Not yet rated"}</span>;
}

export function OperatorCard({
  operator,
  selected = false,
  compareSelected = false,
  onSelect,
  onToggleCompare,
}: {
  operator: DirectoryOperator;
  selected?: boolean;
  compareSelected?: boolean;
  onSelect?: () => void;
  onToggleCompare?: () => void;
}) {
  return (
    <div className={`operator-card ${selected ? "selected" : ""}`}>
      <div className="op-head">
        <OperatorAvatar operator={operator} />
        <div className="op-head-main">
          <div className="item-head">
            <strong>{operator.fullName}</strong>
            {operator.verified ? <span className="badge-verified">✓ Verified</span> : null}
          </div>
          {operator.headline ? <p className="hint" style={{ marginTop: 2 }}>{operator.headline}</p> : null}
          <div className="op-meta">
            <RatingBadge operator={operator} />
            {operator.yearsExperience ? <span>{operator.yearsExperience} yrs experience</span> : null}
            <span>{AVAILABILITY_LABEL[operator.availabilityStatus] ?? operator.availabilityStatus}</span>
            {operator.serviceAreas.length > 0 ? (
              <span>{operator.serviceAreas.map((s) => s.name).join(", ")}</span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="row" style={{ borderBottom: "none", paddingBottom: 0, marginTop: 8 }}>
        <span className="k">Daily all-in rate</span>
        <span>{naira(operator.dailyRateMinor)}/day</span>
      </div>

      {operator.competencies.length > 0 ? (
        <div className="chips" style={{ marginTop: 8 }}>
          {operator.competencies.slice(0, 4).map((c) => (
            <span className="chip" key={c.code}>{c.name}</span>
          ))}
        </div>
      ) : null}

      <div className="op-actions">
        <Link href={`/operators/${operator.id}`} className="btn ghost sm">View profile</Link>
        {onToggleCompare ? (
          <button type="button" className="btn ghost sm" onClick={onToggleCompare}>
            {compareSelected ? "Remove from compare" : "Compare"}
          </button>
        ) : null}
        {onSelect ? (
          <button type="button" className="btn sm" onClick={onSelect}>
            {selected ? "✓ Selected" : "Select operator"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
