"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="shell">
      <div className="state-box">
        <span className="state-icon" aria-hidden>⚠</span>
        <h1 className="state-title">Something went wrong</h1>
        <p className="state-desc">
          An unexpected error occurred. You can try again, or return to the home page.
        </p>
        <div className="cta-row" style={{ marginTop: 12 }}>
          <button onClick={reset} className="btn sm">Try again</button>
          <Link href="/" className="btn ghost sm">Home</Link>
        </div>
      </div>
    </main>
  );
}
