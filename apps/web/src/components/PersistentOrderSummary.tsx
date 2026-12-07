"use client";

import type { QuoteView } from "@/lib/api";

/**
 * PersistentOrderSummary — renders the server-provided quote / order summary.
 *
 * Desktop: a sticky aside using the existing `.builder-aside` pattern.
 * Mobile: a collapsible `<details>` element that keeps the current stage and
 * total visible without obstructing the primary action.
 *
 * This component renders ONLY server-provided values. It does NOT calculate
 * prices in the browser — the quote DTO's `pricing.lines`, `subtotalMinor`,
 * `customerFeeMinor`, `customerTotalMinor`, and `depositMinor` are passed
 * through as-is. No taxes or discounts are invented (§7).
 */

function naira(minor: string | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

interface PersistentOrderSummaryProps {
  /** The current step number (1–5). Used for the mobile collapsed header. */
  currentStep: number;
  stepLabel: string;
  /** Selected machine title (or null). */
  machine: string | null;
  /** Formatted hire window (e.g. "12 Dec → 14 Dec"). */
  hireWindow: string | null;
  /** Operator summary text (or null). */
  operator: string | null;
  /** Whether PDI is included. */
  pdiAdded: boolean;
  /** Delivery / lowbed summary (or null). */
  delivery: string | null;
  /** Site label (or null). */
  site: string | null;
  /** The server-provided quote (or null when not yet computed). */
  quote: QuoteView | null;
  /** When true, the quote no longer reflects the current configuration. */
  stale: boolean;
  /** Draft save timestamp (or null). */
  savedAt: number | null;
}

export function PersistentOrderSummary({
  currentStep,
  stepLabel,
  machine,
  hireWindow,
  operator,
  pdiAdded,
  delivery,
  site,
  quote,
  stale,
  savedAt,
}: PersistentOrderSummaryProps) {
  const total = !stale ? quote?.pricing?.customerTotalMinor ?? null : null;

  return (
    <aside className="builder-aside">
      <details className="card" open>
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>
          Your order · {stepLabel}
          {total ? <span style={{ marginLeft: 8, color: "var(--color-text-secondary)" }}>{naira(total)}</span> : null}
        </summary>

        <div className="summary-line">
          <span className="k">Machine</span>
          <span>{machine ?? "Not chosen"}</span>
        </div>
        <div className="summary-line">
          <span className="k">Hire window</span>
          <span>{hireWindow ?? "—"}</span>
        </div>
        <div className="summary-line">
          <span className="k">Operator</span>
          <span>{operator ?? "Not chosen"}</span>
        </div>
        <div className="summary-line">
          <span className="k">Inspection</span>
          <span>{pdiAdded ? "PDI added" : "Not added"}</span>
        </div>
        <div className="summary-line">
          <span className="k">Delivery</span>
          <span>{delivery ?? "Not added"}</span>
        </div>
        <div className="summary-line">
          <span className="k">Site</span>
          <span>{site ?? "Not pinned"}</span>
        </div>

        {quote?.pricing && !stale ? (
          <>
            <div className="summary-line">
              <span className="k">Quote lines</span>
              <span>{quote.pricing.lines.length} item{quote.pricing.lines.length === 1 ? "" : "s"}</span>
            </div>
            <div className="summary-line">
              <span className="k">Subtotal</span>
              <span>{naira(quote.pricing.subtotalMinor)}</span>
            </div>
            <div className="summary-line">
              <span className="k">Service fee</span>
              <span>{naira(quote.pricing.customerFeeMinor)}</span>
            </div>
            <div className="summary-line">
              <span className="k">Deposit (held)</span>
              <span>{naira(quote.pricing.depositMinor)}</span>
            </div>
          </>
        ) : null}

        <div className="summary-total">
          <span>Estimated total</span>
          <span>{total ? naira(total) : "—"}</span>
        </div>

        {stale ? (
          <p className="hint" style={{ color: "var(--color-warning)" }}>
            Order changed — recompute to refresh the price.
          </p>
        ) : total ? (
          <p className="hint">Provisional until all parties confirm.</p>
        ) : (
          <p className="hint">Continue to the final step to see your itemised price.</p>
        )}

        {quote?.hold ? (
          <div className="devcode">
            Machine held until {new Date(quote.hold.expiresAt).toLocaleTimeString()}.
          </div>
        ) : null}

        {savedAt ? (
          <p className="badge-status">Draft saved {new Date(savedAt).toLocaleTimeString()}</p>
        ) : null}
      </details>
    </aside>
  );
}
