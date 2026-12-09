"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, getAccessToken } from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";

/**
 * Invitation acceptance (multi-user accounts §6, §7).
 *
 * The token in the URL is opaque and single-use. Acceptance is a *server*
 * action performed by the authenticated user — the token does not, by itself,
 * grant access, and the flow forces sign-in first so a forwarded link cannot be
 * redeemed by someone else.
 */

export default function AcceptInvitationPage() {
  const router = useRouter();
  const params = useParams<{ token: string }>();
  const token = params.token;

  const [authed, setAuthed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState<{ organisationName: string; role: string; organisationId: string } | null>(null);

  useEffect(() => {
    const hasToken = Boolean(getAccessToken());
    setAuthed(hasToken);
    if (!hasToken) {
      router.replace(`/login?next=${encodeURIComponent(`/organisations/invitations/${token}`)}`);
    }
  }, [router, token]);

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.acceptInvitation(token);
      setJoined({ organisationName: res.organisationName, role: res.role, organisationId: res.organisationId });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not accept the invitation");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <div className="brand">
        <h1>Groundline</h1>
        <span>mobilisation, connected</span>
      </div>

      <PlatformDisclaimer variant="platform" />

      <div className="card">
        {joined ? (
          <>
            <span className="eyebrow">Invitation accepted</span>
            <h2 style={{ marginTop: 8 }}>Welcome to {joined.organisationName}</h2>
            <p className="muted">
              You joined as {joined.role.replace(/_/g, " ").toLowerCase()}. This organisation is now your active
              workspace.
            </p>
            <Link className="btn sm" href={`/organisations/${joined.organisationId}`}>
              Open the workspace
            </Link>
          </>
        ) : (
          <>
            <span className="eyebrow">Organisation invitation</span>
            <h2 style={{ marginTop: 8 }}>Join this organisation</h2>
            <p className="muted">
              Accepting will add you as a member with the role the inviter chose. Your existing account and any
              other organisations you belong to are unaffected.
            </p>
            {error ? <div className="error">{error}</div> : null}
            <button onClick={() => void accept()} disabled={busy || !authed}>
              {busy ? "Accepting…" : "Accept invitation"}
            </button>
            <p className="hint">
              Not you? <Link href="/login">Sign in with the invited account</Link>.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
