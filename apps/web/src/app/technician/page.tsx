"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, clearTokens, getAccessToken, type CurrentUser, type KycResult, type TechnicianProfileView } from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";
import PresentationNotice from "@/components/PresentationNotice";
import { RoleCommandShell } from "@/components/RoleCommandShell";
import { StatusBadge } from "@/components/StatusBadge";
import { isPresentationMode } from "@/lib/mode";

/**
 * PDI technician onboarding (pilot hardening, Part 2 §3–§6).
 *
 * The self-service surface a PDI technician uses after signing up with the
 * "PDI technician" intent: create a profile, record qualifications and
 * credentials, set service areas, and submit for operations review. Nothing
 * here makes the technician selectable — only the platform-staff verification
 * decision (`/ops/technicians`) does, and the server enforces that.
 */

type City = { id: string; code: string; name: string };
type ServiceArea = { code: string; name: string };
type Requirement = { code: string; name: string; description: string | null; isRequired: boolean };

function naira(minor: string | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.includes(",") ? result.slice(result.indexOf(",") + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function Checklist({ kyc }: { kyc: KycResult }) {
  return (
    <ul className="checklist">
      {kyc.requirements.map((r) => (
        <li key={r.code}>
          <span>
            {r.name}
            {r.isRequired ? "" : " (optional)"}
          </span>
          <span className={r.provided ? "done" : "todo"}>{r.provided ? "✓ provided" : "needed"}</span>
        </li>
      ))}
    </ul>
  );
}

const STATUS_COPY: Record<string, string> = {
  DRAFT: "Draft saved — add your credentials and service areas, then submit for review.",
  PENDING_VERIFICATION: "Submitted — operations will review your profile and credentials.",
  VERIFIED: "Verified. Operations can now assign you to pre-delivery inspections.",
  REJECTED: "Returned by operations — correct the details below and resubmit.",
  SUSPENDED: "Suspended by operations. You are not selectable until reinstated.",
};

export default function TechnicianPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [technician, setTechnician] = useState<TechnicianProfileView | null>(null);
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [kyc, setKyc] = useState<KycResult | null>(null);
  const [cities, setCities] = useState<City[]>([]);
  const [serviceAreas, setServiceAreas] = useState<ServiceArea[]>([]);
  const [requirements, setRequirements] = useState<Requirement[]>([]);

  const [profileForm, setProfileForm] = useState({
    fullName: "",
    phone: "",
    cityCode: "ABUJA",
    pdiFeeNaira: "",
    serviceAreaCodes: [] as string[],
  });
  const [credentialForm, setCredentialForm] = useState({
    credentialType: "",
    number: "",
    issuedBy: "",
    expiresAt: "",
  });
  const [credFile, setCredFile] = useState<File | null>(null);

  const load = useCallback(async () => {
    const [mine, citiesRes, areasRes, reqs, meRes, onboarding] = await Promise.all([
      api.myTechnicians(),
      api.cities(),
      api.serviceAreas("ABUJA"),
      api.onboardingRequirements("TECHNICIAN"),
      api.me(),
      api.onboardingMe(),
    ]);
    setCities(citiesRes.items);
    setServiceAreas(areasRes.items);
    setRequirements(reqs.items);
    setMe(meRes);
    const first = mine.items[0] ?? null;
    setTechnician(first);
    if (first) {
      setKyc(onboarding.kyc.technicians.find((t) => t.technicianProfileId === first.id)?.kyc ?? null);
    } else {
      setKyc(null);
    }
  }, []);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void (async () => {
      try {
        await load();
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          clearTokens();
          router.replace("/login");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load your technician workspace");
      } finally {
        setLoading(false);
      }
    })();
  }, [router, load]);

  async function run<T>(fn: () => Promise<T>, successMessage?: string): Promise<T | undefined> {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await fn();
      if (successMessage) setNotice(successMessage);
      return result;
    } catch (e) {
      setError(e instanceof ApiError ? `${e.message}${e.code ? ` (${e.code})` : ""}` : "Something went wrong");
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function createProfile() {
    await run(async () => {
      if (profileForm.fullName.trim().length < 2) throw new ApiError("VALIDATION", "Enter your full name", 400);
      const city = cities.find((c) => c.code === profileForm.cityCode);
      const fee = profileForm.pdiFeeNaira ? String(Math.round(Number(profileForm.pdiFeeNaira) * 100)) : null;
      await api.createTechnicianProfile({
        fullName: profileForm.fullName.trim(),
        phone: profileForm.phone || undefined,
        primaryCityId: city?.id ?? null,
        pdiFeeMinor: fee,
        serviceAreaCodes: profileForm.serviceAreaCodes,
      });
      await load();
    }, "Technician profile created. Add your credentials next.");
  }

  async function saveProfile() {
    if (!technician) return;
    await run(async () => {
      const city = cities.find((c) => c.code === profileForm.cityCode);
      const fee = profileForm.pdiFeeNaira ? String(Math.round(Number(profileForm.pdiFeeNaira) * 100)) : null;
      await api.updateTechnicianProfile(technician.id, {
        fullName: profileForm.fullName.trim(),
        primaryCityId: city?.id ?? null,
        pdiFeeMinor: fee,
        serviceAreaCodes: profileForm.serviceAreaCodes,
      });
      await load();
    }, "Profile saved.");
  }

  async function addCredential() {
    if (!technician) return;
    await run(async () => {
      if (!credentialForm.credentialType) throw new ApiError("VALIDATION", "Choose a credential type", 400);
      // Upload the supporting certificate into private object storage first, then
      // link it to the credential by assetId. Only the uploader and platform
      // staff can read it back (server-enforced); it is never publicly served.
      let assetId: string | null = null;
      if (credFile) {
        const dataBase64 = await readFileAsBase64(credFile);
        const asset = await api.uploadAsset({
          kind: "DOCUMENT",
          fileName: credFile.name,
          mimeType: credFile.type || "application/pdf",
          dataBase64,
        });
        assetId = asset.id;
      }
      await api.addTechnicianCredential(technician.id, {
        credentialType: credentialForm.credentialType,
        number: credentialForm.number || null,
        issuedBy: credentialForm.issuedBy || null,
        expiresAt: credentialForm.expiresAt ? new Date(credentialForm.expiresAt).toISOString() : null,
        assetId,
      });
      setCredentialForm({ credentialType: "", number: "", issuedBy: "", expiresAt: "" });
      setCredFile(null);
      await load();
    }, "Credential recorded.");
  }

  async function removeCredential(credentialId: string) {
    if (!technician) return;
    await run(async () => {
      await api.deleteTechnicianCredential(technician.id, credentialId);
      await load();
    });
  }

  async function submitProfile() {
    if (!technician) return;
    await run(async () => {
      await api.submitTechnicianProfile(technician.id);
      await load();
    }, "Submitted for operations review.");
  }

  if (loading) {
    return (
      <RoleCommandShell user={null}>
        <p className="muted">Loading…</p>
      </RoleCommandShell>
    );
  }

  const editable = technician != null && (technician.status === "DRAFT" || technician.status === "REJECTED");

  return (
    <RoleCommandShell user={me} title="PDI technician">
      <PlatformDisclaimer variant="pdi" />

      <p className="muted">
        <Link href="/pdi">My inspections</Link>
      </p>

      {error ? (
        <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div>
      ) : null}
      {notice ? (
        <div className="alert alert-success"><span className="alert-icon" aria-hidden>✓</span><span>{notice}</span></div>
      ) : null}

      {!technician ? (
        <div className="card">
          <h2>Create your technician profile</h2>
          <p className="muted">
            Enter your details and the areas you can inspect. You will add your certification next, then submit for
            operations review. You are not selectable for inspections until operations verifies your profile.
          </p>
          <label htmlFor="tech-name">Full legal name</label>
          <input
            id="tech-name"
            value={profileForm.fullName}
            onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
          />
          <div className="field-row">
            <div>
              <label htmlFor="tech-phone">Phone (optional — defaults to your account)</label>
              <input
                id="tech-phone"
                value={profileForm.phone}
                onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                placeholder="+234…"
              />
            </div>
            <div>
              <label htmlFor="tech-city">Primary city</label>
              <select
                id="tech-city"
                value={profileForm.cityCode}
                onChange={(e) => setProfileForm({ ...profileForm, cityCode: e.target.value })}
              >
                {cities.map((c) => (
                  <option key={c.code} value={c.code}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>
          <label htmlFor="tech-fee">PDI fee per inspection (₦, optional)</label>
          <input
            id="tech-fee"
            type="number"
            value={profileForm.pdiFeeNaira}
            onChange={(e) => setProfileForm({ ...profileForm, pdiFeeNaira: e.target.value })}
            placeholder="35000"
          />
          <label>Service areas I cover</label>
          <select
            multiple
            size={Math.min(6, serviceAreas.length || 1)}
            value={profileForm.serviceAreaCodes}
            onChange={(e) =>
              setProfileForm({
                ...profileForm,
                serviceAreaCodes: Array.from(e.target.selectedOptions).map((o) => o.value),
              })
            }
          >
            {serviceAreas.map((a) => (
              <option key={a.code} value={a.code}>{a.name}</option>
            ))}
          </select>
          <button onClick={createProfile} disabled={busy}>
            {busy ? "Working…" : "Create technician profile"}
          </button>
        </div>
      ) : (
        <>
          <div className="card">
            <div className="item-head">
              <div>
                <strong>{technician.fullName}</strong>
                <div className="muted">
                  {technician.phoneE164} · PDI fee {naira(technician.pdiFeeMinor)}
                </div>
              </div>
              <StatusBadge status={technician.status} category="verification" />
            </div>
            {technician.serviceAreas.length > 0 ? (
              <div style={{ marginTop: 10 }}>
                {technician.serviceAreas.map((s) => (
                  <span className="pill" key={s.serviceArea.code}>{s.serviceArea.name}</span>
                ))}
              </div>
            ) : (
              <p className="hint">No service areas set yet — add the areas you can inspect.</p>
            )}
            <p className="muted" style={{ marginTop: 10 }}>
              {STATUS_COPY[technician.status] ?? technician.status}
            </p>
          </div>

          <div className="card">
            <h2>Qualifications &amp; credentials</h2>
            {kyc ? <Checklist kyc={kyc} /> : null}
            {technician.credentials.length > 0 ? (
              <div style={{ marginTop: 12 }}>
                {technician.credentials.map((c) => (
                  <div className="row" key={c.id}>
                    <span className="k">
                      {requirements.find((r) => r.code === c.credentialType)?.name ?? c.credentialType}
                      {c.expiresAt ? <span className="muted"> · expires {c.expiresAt.slice(0, 10)}</span> : null}
                      <span className="muted"> · {c.assetId ? "file attached" : "no file"}</span>
                    </span>
                    <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <StatusBadge status={c.status} category="document" />
                      {editable && c.status !== "APPROVED" ? (
                        <button
                          className="ghost"
                          style={{ width: "auto", margin: 0, padding: "4px 8px" }}
                          disabled={busy}
                          onClick={() => removeCredential(c.id)}
                        >
                          Remove
                        </button>
                      ) : null}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}

            {editable ? (
              <>
                <div className="field-row" style={{ marginTop: 12 }}>
                  <div>
                    <label htmlFor="tech-cred-type">Credential</label>
                    <select
                      id="tech-cred-type"
                      value={credentialForm.credentialType}
                      onChange={(e) => setCredentialForm({ ...credentialForm, credentialType: e.target.value })}
                    >
                      <option value="">Select…</option>
                      {requirements.map((r) => (
                        <option key={r.code} value={r.code}>{r.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="tech-cred-number">Number / reference</label>
                    <input
                      id="tech-cred-number"
                      value={credentialForm.number}
                      onChange={(e) => setCredentialForm({ ...credentialForm, number: e.target.value })}
                    />
                  </div>
                </div>
                <div className="field-row">
                  <div>
                    <label htmlFor="tech-cred-issuer">Issuing body</label>
                    <input
                      id="tech-cred-issuer"
                      value={credentialForm.issuedBy}
                      onChange={(e) => setCredentialForm({ ...credentialForm, issuedBy: e.target.value })}
                      placeholder="e.g. NIMechE"
                    />
                  </div>
                  <div>
                    <label htmlFor="tech-cred-expiry">Expiry date</label>
                    <input
                      id="tech-cred-expiry"
                      type="date"
                      value={credentialForm.expiresAt}
                      onChange={(e) => setCredentialForm({ ...credentialForm, expiresAt: e.target.value })}
                    />
                  </div>
                </div>
                <label htmlFor="tech-cred-file">Supporting document (photo or PDF)</label>
                {isPresentationMode ? (
                  <PresentationNotice title="Demo — uploads disabled">
                    Live credential uploads are disabled in Presentation Mode; no file is sent to object
                    storage. You can still record the credential details. Live storage is enabled once
                    AWS and provider configuration is complete.
                  </PresentationNotice>
                ) : (
                  <input
                    id="tech-cred-file"
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => setCredFile(e.target.files?.[0] ?? null)}
                  />
                )}
                <p className="hint">
                  {credFile
                    ? `Selected: ${credFile.name}`
                    : "Attach your certificate or licence — it is stored privately and only you and reviewers can open it."}
                </p>
                <button className="ghost" onClick={addCredential} disabled={busy}>
                  Record credential
                </button>
              </>
            ) : (
              <p className="hint">Your credentials are under review — contact operations to make changes.</p>
            )}
          </div>

          {editable ? (
            <div className="card">
              <h2>Profile details</h2>
              <div className="field-row">
                <div>
                  <label htmlFor="tech-name-edit">Full legal name</label>
                  <input
                    id="tech-name-edit"
                    value={profileForm.fullName || technician.fullName}
                    onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
                  />
                </div>
                <div>
                  <label htmlFor="tech-fee-edit">PDI fee per inspection (₦)</label>
                  <input
                    id="tech-fee-edit"
                    type="number"
                    value={profileForm.pdiFeeNaira}
                    onChange={(e) => setProfileForm({ ...profileForm, pdiFeeNaira: e.target.value })}
                  />
                </div>
              </div>
              <label>Service areas I cover</label>
              <select
                multiple
                size={Math.min(6, serviceAreas.length || 1)}
                value={profileForm.serviceAreaCodes.length > 0 ? profileForm.serviceAreaCodes : technician.serviceAreas.map((s) => s.serviceArea.code)}
                onChange={(e) =>
                  setProfileForm({
                    ...profileForm,
                    serviceAreaCodes: Array.from(e.target.selectedOptions).map((o) => o.value),
                  })
                }
              >
                {serviceAreas.map((a) => (
                  <option key={a.code} value={a.code}>{a.name}</option>
                ))}
              </select>
              <button className="ghost" onClick={saveProfile} disabled={busy}>
                {busy ? "Working…" : "Save profile"}
              </button>
              <button onClick={submitProfile} disabled={busy || !kyc?.complete}>
                {kyc?.complete ? "Submit for review" : "Add required credentials to submit"}
              </button>
            </div>
          ) : (
            <div className="card">
              <h2>Application status</h2>
              <p className="muted">{STATUS_COPY[technician.status] ?? technician.status}</p>
            </div>
          )}
        </>
      )}
    </RoleCommandShell>
  );
}
