"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type CurrentUser, type OrganisationDetail } from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";
import { RoleCommandShell } from "@/components/RoleCommandShell";
import { StatusBadge } from "@/components/StatusBadge";

/**
 * Organisation settings (multi-user accounts §10, §11).
 *
 * Profile editing and archiving. Both are permission-gated on the server
 * (`org:manage`, owner-level); this page hides the controls when the caller's
 * role cannot use them, and archiving requires an explicit reason.
 */

export default function OrganisationSettingsPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params.id;

  const [me, setMe] = useState<CurrentUser | null>(null);
  const [org, setOrg] = useState<OrganisationDetail | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [form, setForm] = useState({
    name: "",
    region: "",
    registrationNumber: "",
    taxId: "",
    contactEmail: "",
    contactPhone: "",
    billingEmail: "",
    billingAddress: "",
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [archiveReason, setArchiveReason] = useState("");

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void (async () => {
      try {
        const [meRes, orgRes, active] = await Promise.all([
          api.me(),
          api.organisation(id),
          api.activeOrganisation(),
        ]);
        setMe(meRes);
        setOrg(orgRes);
        setCanManage(active.permissions.includes("org:manage"));
        setForm({
          name: orgRes.name,
          region: orgRes.region ?? "",
          registrationNumber: orgRes.registrationNumber ?? "",
          taxId: orgRes.taxId ?? "",
          contactEmail: orgRes.contactEmail ?? "",
          contactPhone: orgRes.contactPhone ?? "",
          billingEmail: orgRes.billingEmail ?? "",
          billingAddress: orgRes.billingAddress ?? "",
        });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          clearTokens();
          router.replace("/login");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load settings");
      } finally {
        setLoading(false);
      }
    })();
  }, [id, router]);

  async function save() {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const updated = await api.updateOrganisation(id, {
        name: form.name.trim(),
        region: form.region.trim() || null,
        registrationNumber: form.registrationNumber.trim() || null,
        taxId: form.taxId.trim() || null,
        contactEmail: form.contactEmail.trim() || null,
        contactPhone: form.contactPhone.trim() || null,
        billingEmail: form.billingEmail.trim() || null,
        billingAddress: form.billingAddress.trim() || null,
      });
      setOrg(updated);
      setInfo("Organisation profile saved.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save the organisation");
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    if (archiveReason.trim().length < 3) {
      setError("Please provide a reason for archiving.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const updated = await api.archiveOrganisation(id, archiveReason.trim());
      setOrg(updated);
      setInfo("Organisation archived. Records are retained for audit and finance.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not archive the organisation");
    } finally {
      setBusy(false);
    }
  }

  const archived = org?.status === "ARCHIVED";

  return (
    <RoleCommandShell user={me} title="Organisation settings">
      <PlatformDisclaimer variant="platform" />

      <div className="tabs" style={{ marginBottom: 12 }}>
        <Link href={`/organisations/${id}`} className="tab">Overview</Link>
        <Link href={`/organisations/${id}/members`} className="tab">Members & invitations</Link>
        <Link href={`/organisations/${id}/settings`} className="tab active">Settings</Link>
      </div>

      {loading ? <p className="muted">Loading…</p> : null}
      {error ? <div className="card"><div className="error">{error}</div></div> : null}
      {info ? <div className="card"><span className="muted">{info}</span></div> : null}

      {org ? (
        <>
          <div className="card">
            <h2>Profile</h2>
            <div className="row"><span className="k">Type</span><span>{org.type}</span></div>
            <div className="row"><span className="k">Status</span><span><StatusBadge status={org.status} category="generic" /></span></div>
            <div className="row"><span className="k">Verification</span><span><StatusBadge status={org.verificationStatus} category="verification" /></span></div>
          </div>

          {canManage && !archived ? (
            <div className="card">
              <h2>Edit profile</h2>
              <label htmlFor="name">Legal or display name</label>
              <input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <label htmlFor="region">Region</label>
              <input id="region" value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })} />
              <label htmlFor="regNo">Registration number</label>
              <input id="regNo" value={form.registrationNumber} onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })} />
              <label htmlFor="taxId">Tax ID</label>
              <input id="taxId" value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value })} />
              <label htmlFor="contactEmail">Contact email</label>
              <input id="contactEmail" type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} />
              <label htmlFor="contactPhone">Contact phone</label>
              <input id="contactPhone" value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} />
              <label htmlFor="billingEmail">Billing email</label>
              <input id="billingEmail" type="email" value={form.billingEmail} onChange={(e) => setForm({ ...form, billingEmail: e.target.value })} />
              <label htmlFor="billingAddress">Billing address</label>
              <input id="billingAddress" value={form.billingAddress} onChange={(e) => setForm({ ...form, billingAddress: e.target.value })} />
              <button onClick={() => void save()} disabled={busy || form.name.trim().length < 2}>
                {busy ? "Saving…" : "Save changes"}
              </button>
            </div>
          ) : (
            <div className="card">
              <p className="muted">
                {archived
                  ? "This organisation is archived and can no longer be edited."
                  : "You do not have permission to edit this organisation profile."}
              </p>
            </div>
          )}

          {canManage && !archived ? (
            <div className="card">
              <h2>Archive organisation</h2>
              <p className="muted">
                Archiving closes the organisation to new work while retaining all records. It cannot be undone here.
              </p>
              <label htmlFor="reason">Reason</label>
              <input
                id="reason"
                value={archiveReason}
                onChange={(e) => setArchiveReason(e.target.value)}
                placeholder="e.g. Contract concluded"
              />
              <button
                className="btn danger"
                disabled={busy || archiveReason.trim().length < 3}
                onClick={() => {
                  if (window.confirm("Archive this organisation? Existing records are retained.")) void archive();
                }}
              >
                Archive organisation
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </RoleCommandShell>
  );
}
