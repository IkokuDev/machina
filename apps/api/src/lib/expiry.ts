import type { FastifyInstance } from "fastify";

/**
 * Document-expiry policy (pilot hardening, Part 5 #7/#8).
 *
 * Expiring or expired compliance paperwork must be visible to operations
 * *before* it can compromise a booking. This module is the single source of
 * truth for two things:
 *
 *   1. `classifyExpiry` — a pure function that maps a document's expiry date to
 *      one named warning window (30 / 14 / 7 days, or already expired). Kept
 *      data-free so the classification is unit-testable and can never drift
 *      between the sweep job and the operations view.
 *
 *   2. `collectExpiringDocuments` — a read-only loader that gathers every
 *      document within those windows across the actor/asset types that actually
 *      carry an expiry date in this schema: supplier compliance documents
 *      (`ComplianceDocument`) and operator credentials (`OperatorCredential`).
 *
 * The loader returns only non-sensitive descriptors — the document code, the
 * owning party's display name and the expiry date. It never reads or exposes the
 * uploaded document contents, the document number, or a signed asset URL, so an
 * expiry alert can be shown on a shared operations screen without leaking the
 * underlying paperwork.
 */

export type ExpiryWindow = "EXPIRED" | "D7" | "D14" | "D30";

export interface ExpiryWindows {
  /** Documents expiring within this many days are surfaced (outermost window). */
  d30: number;
  d14: number;
  d7: number;
}

/** Named, configurable warning windows. Overridable via env at boot. */
export const DEFAULT_EXPIRY_WINDOWS: ExpiryWindows = { d30: 30, d14: 14, d7: 7 };

const DAY_MS = 86_400_000;

/** Human label for a window, used in operational copy. */
export const EXPIRY_WINDOW_LABELS: Record<ExpiryWindow, string> = {
  EXPIRED: "Expired",
  D7: "Expires within 7 days",
  D14: "Expires within 14 days",
  D30: "Expires within 30 days",
};

/**
 * Classify an expiry date into a warning window, or `null` when the document is
 * further out than the outermost window. Boundaries are inclusive: a document
 * with exactly 7 days remaining is `D7`, and one expiring *now* is `EXPIRED`.
 */
export function classifyExpiry(
  expiresAt: Date,
  now: Date,
  windows: ExpiryWindows = DEFAULT_EXPIRY_WINDOWS,
): ExpiryWindow | null {
  const remainingMs = expiresAt.getTime() - now.getTime();
  if (remainingMs <= 0) return "EXPIRED";
  const remainingDays = remainingMs / DAY_MS;
  if (remainingDays <= windows.d7) return "D7";
  if (remainingDays <= windows.d14) return "D14";
  if (remainingDays <= windows.d30) return "D30";
  return null;
}

export type ExpiryEntityType = "ComplianceDocument" | "OperatorCredential";

export interface ExpiringDocument {
  entityType: ExpiryEntityType;
  entityId: string;
  /** Document code (e.g. "INSURANCE") or credential type (e.g. "HEAVY_EQUIPMENT_LICENCE"). */
  docCode: string;
  /** The owning supplier / operator display name. No document contents. */
  ownerName: string;
  expiresAt: Date;
  window: ExpiryWindow;
}

const WINDOW_ORDER: ExpiryWindow[] = ["EXPIRED", "D7", "D14", "D30"];

/** Stable ordering so the operations view and the sweep agree on priority. */
export function compareExpiring(a: ExpiringDocument, b: ExpiringDocument): number {
  return (
    WINDOW_ORDER.indexOf(a.window) - WINDOW_ORDER.indexOf(b.window) ||
    a.expiresAt.getTime() - b.expiresAt.getTime()
  );
}

/**
 * Gather every compliance document and operator credential that falls inside a
 * warning window at `now`. Read-only and permission-agnostic: callers are
 * responsible for only exposing the result to a caller who may see it.
 */
export async function collectExpiringDocuments(
  app: FastifyInstance,
  now: Date,
  windows: ExpiryWindows = DEFAULT_EXPIRY_WINDOWS,
): Promise<ExpiringDocument[]> {
  const horizon = new Date(now.getTime() + windows.d30 * DAY_MS);

  const [documents, credentials] = await Promise.all([
    app.prisma.complianceDocument.findMany({
      where: { expiresAt: { not: null, lte: horizon }, status: { not: "REJECTED" } },
      orderBy: { expiresAt: "asc" },
      take: 500,
      select: {
        id: true,
        docCode: true,
        expiresAt: true,
        supplierProfile: { select: { displayName: true } },
      },
    }),
    app.prisma.operatorCredential.findMany({
      where: { expiresAt: { not: null, lte: horizon }, status: { not: "REJECTED" } },
      orderBy: { expiresAt: "asc" },
      take: 500,
      select: {
        id: true,
        credentialType: true,
        expiresAt: true,
        operatorProfile: { select: { fullName: true } },
      },
    }),
  ]);

  const results: ExpiringDocument[] = [];
  for (const doc of documents) {
    if (!doc.expiresAt) continue;
    const window = classifyExpiry(doc.expiresAt, now, windows);
    if (!window) continue;
    results.push({
      entityType: "ComplianceDocument",
      entityId: doc.id,
      docCode: doc.docCode,
      ownerName: doc.supplierProfile.displayName,
      expiresAt: doc.expiresAt,
      window,
    });
  }
  for (const cred of credentials) {
    if (!cred.expiresAt) continue;
    const window = classifyExpiry(cred.expiresAt, now, windows);
    if (!window) continue;
    results.push({
      entityType: "OperatorCredential",
      entityId: cred.id,
      docCode: cred.credentialType,
      ownerName: cred.operatorProfile.fullName,
      expiresAt: cred.expiresAt,
      window,
    });
  }

  results.sort(compareExpiring);
  return results;
}
