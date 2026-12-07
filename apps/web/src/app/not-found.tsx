import Link from "next/link";

export default function NotFound() {
  return (
    <main className="shell">
      <div className="state-box">
        <span className="state-icon" aria-hidden>🚧</span>
        <h1 className="state-title">Page not found</h1>
        <p className="state-desc">
          The page you are looking for does not exist or may have moved.
        </p>
        <Link href="/" className="btn sm" style={{ marginTop: 12 }}>
          Back to home
        </Link>
      </div>
    </main>
  );
}
