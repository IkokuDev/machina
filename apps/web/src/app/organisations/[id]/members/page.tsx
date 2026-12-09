"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  api,
  ApiError,
  clearTokens,
  getAccessToken,
  type CurrentUser,
  type OrganisationMember,
  type OrganisationInvitation,
  type OrganisationRole,
} from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";
import { RoleCommandShell } from "@/components/RoleCommandShell";
import { StatusBadge } from "@/components/StatusBadge";

/**
 * Members & invitations (multi-user accounts §11).
 *
 * Owners and authorised administrators manage the organisation's people here.
 * The dangerous operations are protected on the server (last-owner guard, no
 * self role-change, no self suspend/remove) and this page never presents an
 * action the API would refuse: self rows and non-active rows hide their
 * controls, and the API remains the authority for every action.
 */

const ROLES: OrganisationRole[] = [
  "ORGANISATION_OWNER",
  "PROJECT_MANAGER",
  "SITE_MANAGER",
  "PROCUREMENT_REQUESTER",
  "PROCUREMENT_APPROVER",
  "OPERATIONS_COORDINATOR",
  "FINANCE_REVIEWER",
  "READ_ONLY_STAKEHOLDER",
];

function roleLabel(role: string): string {
  return role
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export default function OrganisationMembersPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params.id;

  const [me, setMe] = useState<CurrentUser | null>(null);
  const [members, setMembers] = useState<OrganisationMember[]>([]);
  const [invitations, setInvitations] = useState<OrganisationInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [invite, setInvite] = useState({ email: "", role: "PROJECT_MANAGER" as OrganisationRole });
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [memberRes, inviteRes] = await Promise.all([
      api.organisationMembers(id, { limit: 100 }),
      api.organisationInvitations(id, { limit: 100 }),
    ]);
    setMembers(memberRes.items);
    setInvitations(inviteRes.items);
  }, [id]);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void (async () => {
      try {
        setMe(await api.me());
        await load();
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          clearTokens();
          router.replace("/login");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load members");
      } finally {
        setLoading(false);
      }
    })();
  }, [id, router, load]);

  async function run(action: () => Promise<void>, okMessage?: string) {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await action();
      await load();
      if (okMessage) setInfo(okMessage);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "The action failed");
    } finally {
      setBusy(false);
    }
  }

  async function sendInvite() {
    if (!invite.email.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    await run(async () => {
      const res = await api.inviteMember(id, { email: invite.email.trim(), role: invite.role });
      setIssuedToken(res.token);
      setInvite({ email: "", role: "PROJECT_MANAGER" });
    }, "Invitation issued.");
  }

  const myUserId = me?.id;

  return (
    <RoleCommandShell user={me} title="Members & invitations">
      <PlatformDisclaimer variant="platform" />

      <div className="tabs" style={{ marginBottom: 12 }}>
        <Link href={`/organisations/${id}`} className="tab">Overview</Link>
        <Link href={`/organisations/${id}/members`} className="tab active">Members & invitations</Link>
        <Link href={`/organisations/${id}/settings`} className="tab">Settings</Link>
      </div>

      {loading ? <p className="muted">Loading…</p> : null}
      {error ? <div className="card"><div className="error">{error}</div></div> : null}
      {info ? <div className="card"><span className="muted">{info}</span></div> : null}

      {issuedToken ? (
        <div className="card">
          <span className="eyebrow">Invitation link</span>
          <p className="muted" style={{ marginTop: 6 }}>
            This link is shown once for delivery. It is not stored in plain text and will not appear again.
          </p>
          <code className="devcode" style={{ wordBreak: "break-all" }}>
            /organisations/invitations/{issuedToken}
          </code>
          <Link className="btn sm" href={`/organisations/invitations/${issuedToken}`} style={{ marginTop: 8 }}>
            Open invitation page
          </Link>
        </div>
      ) : null}

      <div className="card">
        <h2>Invite a member</h2>
        <label htmlFor="inviteEmail">Email</label>
        <input
          id="inviteEmail"
          type="email"
          value={invite.email}
          onChange={(e) => setInvite({ ...invite, email: e.target.value })}
          placeholder="colleague@company.com"
        />
        <label htmlFor="inviteRole">Role</label>
        <select
          id="inviteRole"
          value={invite.role}
          onChange={(e) => setInvite({ ...invite, role: e.target.value as OrganisationRole })}
        >
          {ROLES.map((r) => (
            <option key={r} value={r}>{roleLabel(r)}</option>
          ))}
        </select>
        <button onClick={() => void sendInvite()} disabled={busy || invite.email.trim().length < 3}>
          {busy ? "Working…" : "Send invitation"}
        </button>
      </div>

      <div className="card">
        <h2>Active members ({members.filter((m) => m.status === "ACTIVE").length})</h2>
        {members.length === 0 ? <p className="muted">No members.</p> : null}
        {members.map((m) => {
          const isSelf = m.userId === myUserId;
          const editable = m.status === "ACTIVE" && !isSelf;
          return (
            <div key={m.id} style={{ paddingBottom: 12, marginBottom: 12, borderBottom: "1px solid var(--border)" }}>
              <div className="row" style={{ border: "none", padding: 0 }}>
                <span>
                  {m.fullName}
                  {isSelf ? <span className="pill" style={{ marginLeft: 8 }}>You</span> : null}
                </span>
                <StatusBadge status={m.status} category="generic" />
              </div>
              <div className="muted">
                {roleLabel(m.role)} · {m.email ?? "no email"} · {m.phone ?? "no phone"}
              </div>

              {editable ? (
                <div className="inline" style={{ marginTop: 8, gap: 8, flexWrap: "wrap" }}>
                  <select
                    value={m.role}
                    disabled={busy}
                    onChange={(e) => {
                      const role = e.target.value as OrganisationRole;
                      if (window.confirm(`Change ${m.fullName}'s role to ${roleLabel(role)}?`)) {
                        void run(() => api.changeMemberRole(id, m.id, { role }).then(() => undefined), "Role changed.");
                      }
                    }}
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>{roleLabel(r)}</option>
                    ))}
                  </select>
                  <button
                    className="btn sm ghost"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Suspend ${m.fullName}? They will lose organisation access immediately.`)) {
                        void run(() => api.suspendMember(id, m.id).then(() => undefined), "Member suspended.");
                      }
                    }}
                  >
                    Suspend
                  </button>
                  <button
                    className="btn sm danger"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Remove ${m.fullName} from the organisation? Their history is retained.`)) {
                        void run(() => api.removeMember(id, m.id).then(() => undefined), "Member removed.");
                      }
                    }}
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <div className="muted" style={{ fontSize: "0.78rem", marginTop: 4 }}>
                  {isSelf ? "You cannot change your own role, suspend or remove yourself." : "No action available for this member."}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="card">
        <h2>Pending invitations ({invitations.filter((i) => i.status === "PENDING").length})</h2>
        {invitations.length === 0 ? <p className="muted">No invitations.</p> : null}
        {invitations.map((i) => (
          <div key={i.id} style={{ paddingBottom: 10, marginBottom: 10, borderBottom: "1px solid var(--border)" }}>
            <div className="row" style={{ border: "none", padding: 0 }}>
              <span>{i.email}</span>
              <StatusBadge status={i.status} category="generic" />
            </div>
            <div className="muted">
              {roleLabel(i.role)} · expires {new Date(i.expiresAt).toLocaleDateString()}
            </div>
            {i.status === "PENDING" ? (
              <div className="inline" style={{ marginTop: 6, gap: 8 }}>
                <button
                  className="btn sm ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const res = await api.resendInvitation(id, i.id);
                      setIssuedToken(res.token);
                    }, "Invitation re-sent.")
                  }
                >
                  Resend
                </button>
                <button
                  className="btn sm danger"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(`Revoke the invitation to ${i.email}?`)) {
                      void run(() => api.revokeInvitation(id, i.id).then(() => undefined), "Invitation revoked.");
                    }
                  }}
                >
                  Revoke
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </RoleCommandShell>
  );
}
