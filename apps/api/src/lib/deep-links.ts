/**
 * Deep-link builders for outbound notifications (pilot hardening, Part 2).
 *
 * Kept pure and env-free so the exact URL a technician receives can be asserted
 * in a unit test without booting the API. Links are always built from the
 * configured public web origin (never a hard-coded localhost) and carry only the
 * identifier the target route needs — no tokens, no checklist or booking data.
 * The destination route (`/pdi/[id]`) authenticates the visitor before showing
 * anything, so a forwarded link exposes nothing on its own.
 */
export function pdiDeepLink(webPublicUrl: string, pdiOrderId: string): string {
  const base = webPublicUrl.replace(/\/+$/, "");
  return `${base}/pdi/${encodeURIComponent(pdiOrderId)}`;
}
