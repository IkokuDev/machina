"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, getAccessToken, setTokens, type SignupIntent } from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";

/**
 * Account entry. Deliberately distinguishes "create an account" from "sign in"
 * and routes the visitor to the right next step for what they are here to do:
 * a contractor builds an equipment package, a supplier lists machines, an
 * operator builds a professional profile.
 */

interface RoleOption {
  id: SignupIntent;
  eyebrow: string;
  title: string;
  body: string;
  cta: string;
}

const ROLES: RoleOption[] = [
  {
    id: "CUSTOMER",
    eyebrow: "Contractor / project owner",
    title: "I need equipment",
    body: "Build a machine package for your project — machine, operator, inspection and delivery, with one itemised price.",
    cta: "Build my equipment package",
  },
  {
    id: "SUPPLIER",
    eyebrow: "Machine owner",
    title: "List my equipment",
    body: "Join as a supplier to hire out machines, operators and mobilisation, and get paid through escrow.",
    cta: "Join as a supplier",
  },
  {
    id: "OPERATOR",
    eyebrow: "Certified operator",
    title: "Join as an operator",
    body: "Create a professional profile with your skills, credentials and availability, and win operating work.",
    cta: "Join as an operator",
  },
  {
    id: "PDI_TECHNICIAN",
    eyebrow: "Pre-delivery inspector",
    title: "Join as a PDI technician",
    body: "Carry out pre-delivery inspections: add your qualifications, credentials and service areas, then take inspection jobs.",
    cta: "Join as a PDI technician",
  },
];

/** Where each role goes once their account exists. */
const NEXT_STEP: Record<SignupIntent, { href: string; label: string; blurb: string }> = {
  CUSTOMER: {
    href: "/book",
    label: "Build my equipment package",
    blurb: "Choose a machine, an operator, inspection and delivery. You can save and come back any time.",
  },
  SUPPLIER: {
    href: "/partners",
    label: "Complete my supplier profile",
    blurb: "Add your machines and upload your documents. A reviewer verifies them before you can be booked.",
  },
  OPERATOR: {
    href: "/partners",
    label: "Complete my operator profile",
    blurb: "Add your competencies, experience and credentials, then submit for verification.",
  },
  PDI_TECHNICIAN: {
    href: "/technician",
    label: "Build my technician profile",
    blurb: "Your technician account is ready. Add your qualifications and credentials so operations can verify you for inspection work.",
  },
};

/** Only honour same-site relative paths as a post-auth destination. */
function safeNext(value: string | null): string | null {
  if (!value) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

export default function SignupPage() {
  const router = useRouter();
  const [next, setNext] = useState<string | null>(null);
  const [role, setRole] = useState<SignupIntent | null>(null);
  const [stage, setStage] = useState<"role" | "details" | "otp" | "done">("role");
  const [form, setForm] = useState({ fullName: "", email: "", phone: "", companyName: "" });
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const settledRef = useRef(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const destination = safeNext(params.get("next"));
    setNext(destination);
    if (getAccessToken()) router.replace(destination ?? "/dashboard");
  }, [router]);

  // Funnel: the visitor reached sign-up. If they leave before finishing (and
  // without an existing session) we record an abandonment — §8.
  useEffect(() => {
    if (getAccessToken()) return;
    api.track("sign_up_viewed", { next: next ?? null });
    return () => {
      if (!settledRef.current) api.track("sign_up_abandoned");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function chooseRole(id: SignupIntent) {
    setRole(id);
    setError(null);
    setStage("details");
  }

  function detailsComplete(): boolean {
    if (!role) return false;
    if (form.fullName.trim().length < 2) return false;
    if (form.phone.trim().length < 7) return false;
    if (role === "SUPPLIER" && form.companyName.trim().length < 2) return false;
    return true;
  }

  async function requestCode() {
    if (!detailsComplete()) {
      setError("Please complete the required fields.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await api.requestOtp(form.phone.trim());
      setDevCode(res.devCode ?? null);
      setStage("otp");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not send the verification code");
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    if (!role) return;
    setError(null);
    setBusy(true);
    try {
      const res = await api.verifyOtp(form.phone.trim(), code.trim(), {
        fullName: form.fullName.trim(),
        email: form.email.trim() || undefined,
        intent: role,
        companyName: form.companyName.trim() || undefined,
      });
      setTokens(res.tokens);
      settledRef.current = true;
      setStage("done");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not verify the code");
    } finally {
      setBusy(false);
    }
  }

  function finish() {
    const destination = next ?? (role ? NEXT_STEP[role].href : "/dashboard");
    router.replace(destination);
  }

  if (stage === "done" && role) {
    const step = NEXT_STEP[role];
    const heading =
      role === "CUSTOMER" ? "Your account is ready." : "Your account is created.";
    return (
      <main className="shell">
        <div className="brand">
          <h1>Abuja Machinery</h1>
          <span>rental &amp; mobilisation</span>
        </div>

        <PlatformDisclaimer variant="platform" />

        <div className="card">
          <span className="eyebrow">Account created</span>
          <h2 style={{ marginTop: 8 }}>{heading}</h2>
          <p className="muted">
            {role === "CUSTOMER"
              ? "Next, build your equipment package. Your progress is saved as you go."
              : "Next, complete your profile and submit your documents for verification."}
          </p>

          <ul className="checklist">
            <li>
              <span>Phone verified</span>
              <span className="done">✓ done</span>
            </li>
            <li>
              <span>Account &amp; role set up</span>
              <span className="done">✓ done</span>
            </li>
            <li>
              <span>{role === "CUSTOMER" ? "Build your equipment package" : "Submit documents for verification"}</span>
              <span className="todo">next</span>
            </li>
          </ul>

          <p className="hint">{step.blurb}</p>

          <button onClick={finish}>{next ? "Continue" : step.label}</button>
          <p className="hint">
            You can also go to your <Link href="/dashboard">dashboard</Link> any time.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="shell">
      <div className="brand">
        <h1>Abuja Machinery</h1>
        <span>rental &amp; mobilisation</span>
      </div>

      {stage === "role" ? (
        <>
          <PlatformDisclaimer variant="platform" />

          <p className="muted">
            Create your account to get started. First, tell us what brings you here.
          </p>
          {ROLES.map((r) => (
            <div className="card" key={r.id}>
              <span className="eyebrow">{r.eyebrow}</span>
              <h2 style={{ marginTop: 8 }}>{r.title}</h2>
              <p className="muted">{r.body}</p>
              <button onClick={() => chooseRole(r.id)}>{r.cta}</button>
            </div>
          ))}
          <p className="hint" style={{ marginTop: 18 }}>
            Already have an account? <Link href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"}>Sign in</Link>
          </p>
        </>
      ) : null}

      {stage === "details" && role ? (
        <div className="card">
          <span className="eyebrow">{ROLES.find((r) => r.id === role)?.eyebrow}</span>
          <h2 style={{ marginTop: 8 }}>Create your account</h2>
          <p className="muted">
            {role === "CUSTOMER"
              ? "Set up your contractor account, then build your equipment package."
              : role === "SUPPLIER"
                ? "Set up your supplier account, then list your machines and documents."
                : "Set up your operator account, then build your professional profile."}
          </p>

          <label htmlFor="fullName">Full name</label>
          <input
            id="fullName"
            value={form.fullName}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
            placeholder="e.g. Ada Okafor"
          />

          <label htmlFor="phone">Phone number</label>
          <input
            id="phone"
            inputMode="tel"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            placeholder="+234 800 000 0000"
          />

          <label htmlFor="email">Email (optional)</label>
          <input
            id="email"
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="you@company.com"
          />

          {role === "SUPPLIER" || role === "OPERATOR" ? (
            <>
              <label htmlFor="companyName">
                Company / trading name{role === "SUPPLIER" ? "" : " (optional)"}
              </label>
              <input
                id="companyName"
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                placeholder={role === "SUPPLIER" ? "e.g. Sahel Plant Hire Ltd" : "e.g. Independent operator"}
              />
            </>
          ) : null}

          {error ? <div className="error">{error}</div> : null}

          <button onClick={requestCode} disabled={busy || !detailsComplete()}>
            {busy ? "Sending…" : "Send verification code"}
          </button>
          <button className="ghost" onClick={() => { setStage("role"); setError(null); }} disabled={busy}>
            Back
          </button>
        </div>
      ) : null}

      {stage === "otp" ? (
        <div className="card">
          <h2>Verify your phone</h2>
          <p className="muted">
            We sent a {6}-digit code to {form.phone.trim()}. Enter it to finish creating your account.
          </p>
          <label htmlFor="code">Verification code</label>
          <input
            id="code"
            inputMode="numeric"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="6-digit code"
          />
          {error ? <div className="error">{error}</div> : null}
          <button onClick={verify} disabled={busy || code.trim().length < 4}>
            {busy ? "Verifying…" : "Verify & create account"}
          </button>
          <button
            className="ghost"
            onClick={() => { setStage("details"); setCode(""); setDevCode(null); setError(null); }}
            disabled={busy}
          >
            Use a different number
          </button>
          {devCode ? <div className="devcode">Dev code: {devCode}</div> : null}
        </div>
      ) : null}

      <p className="hint" style={{ marginTop: 18 }}>
        <Link href="/">← Back to home</Link>
      </p>
    </main>
  );
}
