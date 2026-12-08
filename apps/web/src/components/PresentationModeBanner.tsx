import { isPresentationMode } from "@/lib/mode";

/**
 * Presentation Mode banner. Rendered once, above every route, so a demo is
 * unmistakably labelled wherever it is shown. Renders nothing in `standard`
 * mode, so production is unaffected. Styling reuses the construction theme's
 * charcoal/yellow tokens (see `.presentation-banner` in globals.css).
 */
export default function PresentationModeBanner() {
  if (!isPresentationMode) return null;

  return (
    <div className="presentation-banner" role="status" aria-label="Presentation mode">
      <span className="presentation-banner-dot" aria-hidden>
        ●
      </span>
      <strong>Groundline Presentation Mode</strong>
      <span className="presentation-banner-text">
        Demo data only. AWS/S3, live KYC uploads, external messaging, and live payments are disabled.
      </span>
    </div>
  );
}
