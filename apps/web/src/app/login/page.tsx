"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, getAccessToken, setTokens } from "@/lib/api";

/** Only honour same-site relative paths as a post-auth destination. */
function safeNext(value: string | null): string | null {
  if (!value) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

export default function LoginPage() {
  const router = useRouter();
  const [next, setNext] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [stage, setStage] = useState<"phone" | "code">("phone");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const destination = safeNext(new URLSearchParams(window.location.search).get("next"));
    setNext(destination);
    if (getAccessToken()) router.replace(destination ?? "/dashboard");
  }, [router]);

  const signupHref = next ? `/signup?next=${encodeURIComponent(next)}` : "/signup";

  async function handleRequestOtp() {
    setError(null);
    setBusy(true);
    try {
      const res = await api.requestOtp(phone.trim());
      setDevCode(res.devCode ?? null);
      setStage("code");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not send the code");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify() {
    setError(null);
    setBusy(true);
    try {
      const res = await api.verifyOtp(phone.trim(), code.trim());
      setTokens(res.tokens);
      router.replace(next ?? "/dashboard");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not verify the code");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <div className="brand">
        <h1>Abuja Machinery</h1>
        <span>rental &amp; mobilisation</span>
      </div>
      <p className="muted">Sign in with your phone number to continue.</p>

      <div className="card">
        <h2>Sign in</h2>
        <label htmlFor="phone">Phone number</label>
        <input
          id="phone"
          inputMode="tel"
          placeholder="+234 800 000 0002"
          value={phone}
          disabled={stage === "code"}
          onChange={(e) => setPhone(e.target.value)}
        />

        {stage === "phone" ? (
          <button onClick={handleRequestOtp} disabled={busy || phone.trim().length < 7}>
            {busy ? "Sending…" : "Send verification code"}
          </button>
        ) : (
          <>
            <label htmlFor="code">Verification code</label>
            <input
              id="code"
              inputMode="numeric"
              placeholder="6-digit code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <button onClick={handleVerify} disabled={busy || code.trim().length < 4}>
              {busy ? "Verifying…" : "Verify & continue"}
            </button>
            <button className="ghost" onClick={() => { setStage("phone"); setCode(""); setDevCode(null); }} disabled={busy}>
              Use a different number
            </button>
            {devCode ? <div className="devcode">Dev code: {devCode}</div> : null}
          </>
        )}

        {error ? <div className="error">{error}</div> : null}
        <p className="hint">Seeded demo numbers: +2348000000001 (admin), +2348000000002 (contractor), +2348000000003 (supplier).</p>
      </div>

      <div className="card">
        <h2>New here?</h2>
        <p className="muted">
          This page signs you in. If you don&apos;t have an account yet, create one — you can build an
          equipment package, list machines as a supplier, or join as an operator.
        </p>
        <Link href={signupHref} className="btn">Create an account</Link>
      </div>

      <p className="hint" style={{ marginTop: 18 }}>
        <Link href="/">← Back to home</Link>
      </p>
    </main>
  );
}
