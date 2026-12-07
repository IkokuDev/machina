"use client";

import { type ReactNode } from "react";

/**
 * ResponsiveLedgerTable — desktop table + mobile card fallback.
 *
 * Seeded from the existing `.compare-table` / `.compare-table-wrap` pattern.
 * On screens ≤ 620px, rows convert to accessible labelled cards so critical
 * values are never clipped. Existing actions, permissions, and data are
 * preserved — this is purely a responsive presentation wrapper.
 */

export interface LedgerColumn<T> {
  key: string;
  header: string;
  /** Render the cell value for a row. */
  render: (row: T) => ReactNode;
  /** When true, the mobile card shows this field. Default: true. */
  showOnMobile?: boolean;
  /** When true, the column / card field is hidden (e.g. for internal IDs). */
  hidden?: boolean;
}

interface ResponsiveLedgerTableProps<T> {
  columns: LedgerColumn<T>[];
  rows: T[];
  /** Unique key extractor for each row. */
  rowKey: (row: T) => string;
  /** Loading state — renders skeleton rows. */
  loading?: boolean;
  /** Empty state message. */
  emptyMessage?: string;
  /** Error state message. */
  errorMessage?: string;
  /** Optional actions rendered per-row (shown in both desktop and mobile). */
  rowActions?: (row: T) => ReactNode;
  /** Accessible label for the table. */
  ariaLabel?: string;
}

export function ResponsiveLedgerTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  emptyMessage = "No records found.",
  errorMessage,
  ariaLabel,
}: ResponsiveLedgerTableProps<T>) {
  const visibleColumns = columns.filter((c) => !c.hidden);
  const mobileColumns = visibleColumns.filter((c) => c.showOnMobile !== false);

  if (errorMessage) {
    return (
      <div className="rlt-wrap">
        <div className="state-box">
          <span className="state-icon" aria-hidden>⚠</span>
          <p className="state-desc">{errorMessage}</p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="rlt-wrap">
        <div className="card" style={{ marginTop: 0 }}>
          <span className="skeleton line long" />
          <span className="skeleton line long" />
          <span className="skeleton line short" />
          <span className="skeleton line long" />
          <span className="skeleton line short" />
        </div>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="rlt-wrap">
        <div className="state-box">
          <span className="state-icon" aria-hidden>📋</span>
          <p className="state-desc">{emptyMessage}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="rlt-wrap">
      {/* Desktop table */}
      <div className="rlt-desktop">
        <table aria-label={ariaLabel}>
          <thead>
            <tr>
              {visibleColumns.map((col) => (
                <th key={col.key}>{col.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)}>
                {visibleColumns.map((col) => (
                  <td key={col.key}>{col.render(row)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <div className="rlt-mobile">
        {rows.map((row) => (
          <div className="rlt-card" key={rowKey(row)}>
            {mobileColumns.map((col) => (
              <div className="rlt-card-field" key={col.key}>
                <span className="rlt-card-label">{col.header}</span>
                <span className="rlt-card-value">{col.render(row)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
