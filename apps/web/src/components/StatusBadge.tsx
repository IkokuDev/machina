"use client";

import { type StatusTone, statusLabel } from "@/lib/statusLabels";

export type StatusCategory =
  | "booking"
  | "quote"
  | "payment"
  | "verification"
  | "document"
  | "machine"
  | "pdi"
  | "participant"
  | "milestone"
  | "payout"
  | "availability"
  | "checkin"
  | "generic";

interface StatusBadgeProps {
  /** The raw enum value from the API (e.g. "AWAITING_PAYMENT"). */
  status: string;
  /** Which status family to resolve the label from. */
  category: StatusCategory;
  /** Override the label if a custom one is needed. */
  label?: string;
  className?: string;
}

/**
 * Presentational status badge — renders a readable label and coloured dot.
 *
 * Colour is NEVER the sole differentiator: every badge includes its text label
 * and a dot icon. The tone is derived from the presentation-only statusLabels
 * helper, which maps raw API enum values to semantic tones without changing
 * the underlying state machine.
 */
export function StatusBadge({ status, category, label, className }: StatusBadgeProps) {
  const resolved = statusLabel[category](status);
  const text = label ?? resolved.label;

  return (
    <span className={`status-badge tone-${resolved.tone}${className ? ` ${className}` : ""}`}>
      <span className="status-dot" aria-hidden />
      {text}
    </span>
  );
}
