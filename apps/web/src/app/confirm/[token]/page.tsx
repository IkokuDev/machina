"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";

type Preview = Awaited<ReturnType<typeof api.confirmPreview>>;

export default function ConfirmPage() {
  const params = useParams<{ token: string }>();
  const token = params.token;
  const [preview, setPreview] = useState<Preview | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "done" | "error">("loading");
  const [decision, setDecision] = useState<"CONFIRM" | "DECLINE" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.confirmPreview(token);
      setPreview(res);
      setState("ready");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "This confirmation link is invalid or has expired");
      setState("error");
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function respond(kind: "CONFIRM" | "DECLINE") {
    setError(null);
    setBusy(true);
    try {
      await api.respondToConfirmation(token, kind);
      setDecision(kind);
      setState("done");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not record your response");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <div className="brand">
        <h1>Groundline</h1>
        <span>job confirmation</span>
      </div>

      {state === "loading" ? <p className="muted">Loading…</p> : null}
      {state === "error" ? <div className="card"><div className="error">{error}</div></div> : null}

      {preview ? (
        <div className="card">
          <h2>{preview.reference}</h2>
          <div className="row"><span className="k">Machine</span><span>{preview.machine}</span></div>
          <div className="row"><span className="k">Your role</span><span>{preview.partyType}</span></div>
          <div className="row">
            <span className="k">Window</span>
            <span>{new Date(preview.startAt).toLocaleDateString()} → {new Date(preview.endAt).toLocaleDateString()}</span>
          </div>
          <div className="row"><span className="k">Status</span><StatusBadge status={preview.status} category="booking" /></div>

          {state === "ready" && preview.canRespond ? (
            <>
              <button onClick={() => respond("CONFIRM")} disabled={busy}>Confirm this job</button>
              <button className="ghost" onClick={() => respond("DECLINE")} disabled={busy}>Decline</button>
            </>
          ) : null}

          {state === "done" ? (
            <div className="devcode">
              Thank you — your response ({decision}) has been recorded.
            </div>
          ) : null}

          {state === "ready" && !preview.canRespond ? (
            <p className="hint">This request has already been responded to.</p>
          ) : null}

          {error ? <div className="error">{error}</div> : null}
        </div>
      ) : null}
    </main>
  );
}
