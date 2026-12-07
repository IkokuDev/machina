import type { ReactNode } from "react";

/**
 * A small, reusable "Demo only" notice rendered in Presentation Mode wherever
 * an action would otherwise look like a real, externally-visible event
 * (document upload, identity verification, payment, payout, notification).
 *
 * It is presentation-only: the caller decides whether to render it, and it is
 * never shown in `standard` mode.
 */
export default function PresentationNotice({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="demo-notice" role="note">
      <span className="demo-notice-icon" aria-hidden>
        ⚠
      </span>
      <div>
        <strong>{title}</strong>
        {children}
      </div>
    </div>
  );
}
