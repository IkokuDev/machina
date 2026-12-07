"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  api,
  ApiError,
  assetUrl,
  clearTokens,
  getAccessToken,
  type CurrentUser,
  type DirectoryLowbed,
  type KycResult,
  type OnboardingOverview,
} from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";
import PresentationNotice from "@/components/PresentationNotice";
import { RoleCommandShell } from "@/components/RoleCommandShell";
import { StatusBadge } from "@/components/StatusBadge";
import { isPresentationMode } from "@/lib/mode";

/**
 * Presentation Mode replaces every real file input with this notice, so no
 * identity document, listing photo or evidence file is ever read or uploaded.
 * The surrounding "record" forms still work (metadata only, assetId null).
 */
const DEMO_UPLOAD_NOTICE = (
  <PresentationNotice title="Demo — uploads disabled">
    Live document, photo and evidence uploads are disabled in Presentation Mode; no file is sent to
    object storage. You can still record the details. Live KYC/document storage is enabled once AWS
    and provider configuration is complete.
  </PresentationNotice>
);

type City = { id: string; code: string; name: string };
type Category = { code: string; name: string; classes: { code: string; name: string }[] };
type ServiceArea = { code: string; name: string };
type Requirement = { code: string; name: string; isRequired: boolean };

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

export default function PartnersPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [tab, setTab] = useState<"owner" | "operator" | "lowbed">("owner");
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [overview, setOverview] = useState<OnboardingOverview | null>(null);
  const [cities, setCities] = useState<City[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [serviceAreas, setServiceAreas] = useState<ServiceArea[]>([]);
  const [directoryLowbeds, setDirectoryLowbeds] = useState<DirectoryLowbed[]>([]);
  const [supplierReqs, setSupplierReqs] = useState<Requirement[]>([]);
  const [operatorReqs, setOperatorReqs] = useState<Requirement[]>([]);
  const [lowbedReqs, setLowbedReqs] = useState<Requirement[]>([]);

  const [supplierForm, setSupplierForm] = useState({ displayName: "", type: "MACHINE_OWNER", cityCode: "ABUJA" });
  const [docForm, setDocForm] = useState({ docCode: "", number: "", expiresAt: "" });
  const [docFile, setDocFile] = useState<File | null>(null);
  const [machineForm, setMachineForm] = useState({
    title: "",
    categoryCode: "",
    classCode: "",
    year: "",
    dailyRateNaira: "",
    minRentalDays: "1",
    operatorLockRule: "NONE",
    description: "",
    preferredLowbedVehicleId: "",
  });
  const [operatorForm, setOperatorForm] = useState({
    fullName: "",
    phone: "",
    dailyRateNaira: "",
    classCodes: [] as string[],
    serviceAreaCodes: [] as string[],
  });
  const [credentialForm, setCredentialForm] = useState({ credentialType: "", number: "", expiresAt: "" });
  const [credFile, setCredFile] = useState<File | null>(null);
  const [profileForm, setProfileForm] = useState({
    headline: "",
    summary: "",
    yearsExperience: "",
    languages: "",
    availabilityStatus: "AVAILABLE",
  });
  const [experienceForm, setExperienceForm] = useState({
    projectType: "",
    role: "",
    startedAt: "",
    endedAt: "",
    machineClasses: "",
    description: "",
  });
  const [lowbedForm, setLowbedForm] = useState({ plateNumber: "", payloadTons: "", baseNaira: "", perTonNaira: "" });

  const refresh = useCallback(async () => {
    const data = await api.onboardingMe();
    setOverview(data);
  }, []);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void (async () => {
      try {
        const [me, citiesRes, categoriesRes, areasRes, lowbedsRes, supReqs, opReqs, lbReqs, meRes] = await Promise.all([
          api.onboardingMe(),
          api.cities(),
          api.categories(),
          api.serviceAreas("ABUJA"),
          api.directoryLowbeds(),
          api.onboardingRequirements("SUPPLIER"),
          api.onboardingRequirements("OPERATOR"),
          api.onboardingRequirements("LOWBED"),
          api.me(),
        ]);
        setOverview(me);
        setMe(meRes);
        setCities(citiesRes.items);
        setCategories(categoriesRes.items);
        setServiceAreas(areasRes.items);
        setDirectoryLowbeds(lowbedsRes.items);
        setSupplierReqs(supReqs.items);
        setOperatorReqs(opReqs.items);
        setLowbedReqs(lbReqs.items);
        if (categoriesRes.items[0]) {
          setMachineForm((f) => ({
            ...f,
            categoryCode: categoriesRes.items[0].code,
            classCode: categoriesRes.items[0].classes[0]?.code ?? "",
          }));
        }
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          clearTokens();
          router.replace("/login");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load your partner workspace");
      } finally {
        setLoading(false);
      }
    })();
  }, [router]);

  const supplier = overview?.suppliers[0] ?? null;
  const supplierKyc: KycResult | null =
    overview && supplier ? overview.kyc.suppliers.find((s) => s.supplierProfileId === supplier.id)?.kyc ?? null : null;
  const operator = overview?.operators[0] ?? null;
  const operatorKyc: KycResult | null =
    overview && operator ? overview.kyc.operators.find((o) => o.operatorProfileId === operator.id)?.kyc ?? null : null;

  // Lowbed compliance documents (scope LOWBED: vehicle registration, haulage
  // insurance) are stored against the owner's supplier profile, so we derive the
  // checklist client-side from the supplier's documents.
  const lowbedDocs = (supplier?.documents ?? []).filter((d) => lowbedReqs.some((r) => r.code === d.docCode));
  const lowbedKyc: KycResult | null =
    supplier && lowbedReqs.length > 0
      ? {
          requirements: lowbedReqs.map((r) => ({
            code: r.code,
            name: r.name,
            isRequired: r.isRequired,
            provided: lowbedDocs.some((d) => d.docCode === r.code),
          })),
          missing: lowbedReqs.filter((r) => r.isRequired && !lowbedDocs.some((d) => d.docCode === r.code)).map((r) => r.code),
          complete: lowbedReqs.filter((r) => r.isRequired).every((r) => lowbedDocs.some((d) => d.docCode === r.code)),
        }
      : null;

  const machineClassOptions = useMemo(
    () => categories.find((c) => c.code === machineForm.categoryCode)?.classes ?? [],
    [categories, machineForm.categoryCode],
  );

  const classOptions = useMemo(
    () => categories.flatMap((c) => c.classes.map((k) => ({ code: k.code, name: `${c.name} · ${k.name}` }))),
    [categories],
  );

  const lowbedChoices = useMemo(() => {
    const own = (overview?.lowbeds ?? []).map((l) => ({
      id: l.id,
      label: `${l.plateNumber} — ${l.payloadTons}t (mine)`,
    }));
    const dir = directoryLowbeds.map((l) => ({ id: l.id, label: `${l.plateNumber} — ${l.payloadTons}t (${l.supplier})` }));
    const seen = new Set(own.map((o) => o.id));
    return [...own, ...dir.filter((d) => !seen.has(d.id))];
  }, [overview, directoryLowbeds]);

  // Hydrate the professional-profile editor once the operator loads. Keyed on
  // the id so a list refresh does not clobber the operator's unsaved edits.
  useEffect(() => {
    if (!operator) return;
    setProfileForm({
      headline: operator.headline ?? "",
      summary: operator.summary ?? "",
      yearsExperience: operator.yearsExperience !== null ? String(operator.yearsExperience) : "",
      languages: (operator.languages ?? []).join(", "),
      availabilityStatus: operator.availabilityStatus ?? "AVAILABLE",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [operator?.id]);

  async function run<T>(fn: () => Promise<T>, successMessage?: string): Promise<T | undefined> {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await fn();
      if (successMessage) setNotice(successMessage);
      return result;
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        setError(`${e.message} (${e.code})`);
      } else {
        setError(e instanceof ApiError ? `${e.message}${e.code ? ` (${e.code})` : ""}` : "Something went wrong");
      }
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  // --- Owner actions -------------------------------------------------------

  async function createSupplierProfile() {
    await run(async () => {
      if (!supplierForm.displayName.trim()) throw new ApiError("VALIDATION", "Enter a business / trading name", 400);
      const city = cities.find((c) => c.code === supplierForm.cityCode);
      await api.createSupplier({
        displayName: supplierForm.displayName.trim(),
        type: supplierForm.type,
        primaryCityId: city?.id ?? null,
      });
      await refresh();
    }, "Supply profile created.");
  }

  async function addSupplierDoc() {
    if (!supplier) return;
    await run(async () => {
      if (!docForm.docCode) throw new ApiError("VALIDATION", "Choose a document type", 400);
      // A KYC document is stored in private object storage: the file is uploaded
      // as a DOCUMENT asset first, then linked to the record by assetId. Only the
      // uploader and platform staff can read it back (server-enforced).
      let assetId: string | null = null;
      if (docFile) {
        const dataBase64 = await readFileAsBase64(docFile);
        const asset = await api.uploadAsset({
          kind: "DOCUMENT",
          fileName: docFile.name,
          mimeType: docFile.type || "application/pdf",
          dataBase64,
        });
        assetId = asset.id;
      }
      await api.addSupplierDocument(supplier.id, {
        docCode: docForm.docCode,
        number: docForm.number || null,
        expiresAt: docForm.expiresAt ? new Date(docForm.expiresAt).toISOString() : null,
        assetId,
      });
      setDocForm({ docCode: "", number: "", expiresAt: "" });
      setDocFile(null);
      await refresh();
    }, "Document recorded.");
  }

  async function submitSupplierProfile() {
    if (!supplier) return;
    await run(async () => {
      await api.submitSupplier(supplier.id);
      await refresh();
    }, "Submitted for verification.");
  }

  async function createMachine() {
    if (!supplier) return;
    await run(async () => {
      const daily = Math.round(Number(machineForm.dailyRateNaira) * 100);
      if (!machineForm.title.trim()) throw new ApiError("VALIDATION", "Enter an equipment title", 400);
      if (!daily) throw new ApiError("VALIDATION", "Enter a daily rate", 400);
      await api.createMachineListing({
        supplierProfileId: supplier.id,
        title: machineForm.title.trim(),
        description: machineForm.description || null,
        year: machineForm.year ? Number(machineForm.year) : null,
        categoryCode: machineForm.categoryCode,
        classCode: machineForm.classCode,
        operatorLockRule: machineForm.operatorLockRule,
        minRentalDays: Number(machineForm.minRentalDays) || 1,
        dailyRateMinor: String(daily),
        preferredLowbedVehicleId: machineForm.preferredLowbedVehicleId || null,
      });
      setMachineForm((f) => ({ ...f, title: "", description: "", year: "", dailyRateNaira: "", preferredLowbedVehicleId: "" }));
      await refresh();
    }, "Equipment added. Add photos next, then submit.");
  }

  async function uploadPhoto(machineId: string, file: File) {
    await run(async () => {
      const dataBase64 = await readFileAsBase64(file);
      const asset = await api.uploadAsset({ kind: "PHOTO", fileName: file.name, mimeType: file.type || "image/jpeg", dataBase64 });
      await api.addMachinePhoto(machineId, { assetId: asset.id });
      await refresh();
    }, "Photo added.");
  }

  async function removePhoto(machineId: string, photoId: string) {
    await run(async () => {
      await api.deleteMachinePhoto(machineId, photoId);
      await refresh();
    });
  }

  async function setMachineLowbed(machineId: string, lowbedId: string) {
    await run(async () => {
      await api.updateMachineListing(machineId, { preferredLowbedVehicleId: lowbedId || null });
      await refresh();
    }, "Transport truck updated.");
  }

  async function submitMachine(machineId: string) {
    await run(async () => {
      await api.submitMachineListing(machineId);
      await refresh();
    }, "Equipment submitted for verification.");
  }

  // --- Operator actions ----------------------------------------------------

  async function createOperator() {
    await run(async () => {
      if (!operatorForm.fullName.trim()) throw new ApiError("VALIDATION", "Enter the operator's full name", 400);
      const daily = operatorForm.dailyRateNaira ? String(Math.round(Number(operatorForm.dailyRateNaira) * 100)) : undefined;
      await api.createOperatorProfile({
        fullName: operatorForm.fullName.trim(),
        phone: operatorForm.phone || undefined,
        supplierProfileId: supplier?.id ?? null,
        dailyRateMinor: daily,
        classCodes: operatorForm.classCodes,
        serviceAreaCodes: operatorForm.serviceAreaCodes,
      });
      await refresh();
    }, "Operator profile created.");
  }

  async function addCredential() {
    if (!operator) return;
    await run(async () => {
      if (!credentialForm.credentialType) throw new ApiError("VALIDATION", "Choose a credential type", 400);
      // Upload the supporting document into private object storage first, then
      // link it to the credential (see addSupplierDoc for the access rules).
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
      await api.addOperatorCredential(operator.id, {
        credentialType: credentialForm.credentialType,
        number: credentialForm.number || null,
        expiresAt: credentialForm.expiresAt ? new Date(credentialForm.expiresAt).toISOString() : null,
        assetId,
      });
      setCredentialForm({ credentialType: "", number: "", expiresAt: "" });
      setCredFile(null);
      await refresh();
    }, "Credential recorded.");
  }

  async function submitOperator() {
    if (!operator) return;
    await run(async () => {
      await api.submitOperatorProfile(operator.id);
      await refresh();
    }, "Operator submitted for verification.");
  }

  // --- Operator professional profile (UX correction §6) --------------------

  function splitList(value: string): string[] {
    return value.split(",").map((s) => s.trim()).filter(Boolean);
  }

  async function saveProfessionalProfile() {
    if (!operator) return;
    await run(async () => {
      await api.updateOperatorProfile(operator.id, {
        headline: profileForm.headline.trim() || null,
        summary: profileForm.summary.trim() || null,
        yearsExperience: profileForm.yearsExperience ? Number(profileForm.yearsExperience) : null,
        languages: splitList(profileForm.languages),
        availabilityStatus: profileForm.availabilityStatus,
      });
      await refresh();
    }, "Professional profile saved.");
  }

  async function uploadOperatorPhoto(file: File) {
    if (!operator) return;
    await run(async () => {
      const dataBase64 = await readFileAsBase64(file);
      const asset = await api.uploadAsset({
        kind: "PHOTO",
        fileName: file.name,
        mimeType: file.type || "image/jpeg",
        dataBase64,
      });
      await api.updateOperatorProfile(operator.id, { photoAssetId: asset.id });
      await refresh();
    }, "Profile photo updated.");
  }

  async function addExperience() {
    if (!operator) return;
    await run(async () => {
      if (experienceForm.projectType.trim().length < 2) throw new ApiError("VALIDATION", "Enter the project type", 400);
      if (experienceForm.role.trim().length < 2) throw new ApiError("VALIDATION", "Enter your role", 400);
      await api.addOperatorExperience(operator.id, {
        projectType: experienceForm.projectType.trim(),
        role: experienceForm.role.trim(),
        startedAt: experienceForm.startedAt ? new Date(experienceForm.startedAt).toISOString() : null,
        endedAt: experienceForm.endedAt ? new Date(experienceForm.endedAt).toISOString() : null,
        machineClasses: splitList(experienceForm.machineClasses),
        description: experienceForm.description.trim() || null,
      });
      setExperienceForm({ projectType: "", role: "", startedAt: "", endedAt: "", machineClasses: "", description: "" });
      await refresh();
    }, "Experience added.");
  }

  async function removeExperience(experienceId: string) {
    if (!operator) return;
    await run(async () => {
      await api.deleteOperatorExperience(operator.id, experienceId);
      await refresh();
    });
  }

  async function toggleOperatorPublish() {
    if (!operator) return;
    await run(async () => {
      if (operator.isPublic) await api.unpublishOperatorProfile(operator.id);
      else await api.publishOperatorProfile(operator.id);
      await refresh();
    }, operator.isPublic ? "Profile hidden from the directory." : "Profile published to the directory.");
  }

  // --- Lowbed actions ------------------------------------------------------

  async function registerLowbed() {
    if (!supplier) return;
    await run(async () => {
      const base = Math.round(Number(lowbedForm.baseNaira) * 100);
      if (!lowbedForm.plateNumber.trim()) throw new ApiError("VALIDATION", "Enter a plate number", 400);
      if (!base) throw new ApiError("VALIDATION", "Enter a base mobilisation rate", 400);
      await api.registerLowbed({
        supplierProfileId: supplier.id,
        plateNumber: lowbedForm.plateNumber.trim(),
        payloadTons: Number(lowbedForm.payloadTons) || 0,
        baseMinor: String(base),
        perTonMinor: lowbedForm.perTonNaira ? String(Math.round(Number(lowbedForm.perTonNaira) * 100)) : null,
      });
      setLowbedForm({ plateNumber: "", payloadTons: "", baseNaira: "", perTonNaira: "" });
      await refresh();
    }, "Flatbed registered.");
  }

  if (loading) {
    return (
      <RoleCommandShell user={null}>
        <p className="muted">Loading…</p>
      </RoleCommandShell>
    );
  }

  return (
    <RoleCommandShell user={me} title="Partner workspace">
      <p className="muted" style={{ marginTop: 0 }}>
        <Link href="/directory">Browse the directory</Link>
      </p>

      {error ? <div className="alert alert-danger"><span className="alert-icon" aria-hidden>⚠</span><span>{error}</span></div> : null}
      {notice ? <div className="alert alert-success"><span className="alert-icon" aria-hidden>✓</span><span>{notice}</span></div> : null}

      {!supplier ? (
        <div className="card">
          <h2>1 · Create your supply profile</h2>
          <p className="muted">
            A machinery owner, operator agency or flatbed provider all start with a supply profile. Add it once, then list
            as many machines or trucks as you own.
          </p>
          <label htmlFor="sup-name">Business / trading name</label>
          <input
            id="sup-name"
            value={supplierForm.displayName}
            onChange={(e) => setSupplierForm({ ...supplierForm, displayName: e.target.value })}
            placeholder="e.g. Sahel Heavy Equipment Ltd"
          />
          <div className="field-row">
            <div>
              <label htmlFor="sup-type">Profile type</label>
              <select
                id="sup-type"
                value={supplierForm.type}
                onChange={(e) => setSupplierForm({ ...supplierForm, type: e.target.value })}
              >
                <option value="MACHINE_OWNER">Machinery owner</option>
                <option value="LOWBED_OPERATOR">Flatbed / lowbed operator</option>
                <option value="OPERATOR_AGENCY">Operator agency</option>
                <option value="TURNKEY">Turnkey contractor</option>
              </select>
            </div>
            <div>
              <label htmlFor="sup-city">Primary city</label>
              <select
                id="sup-city"
                value={supplierForm.cityCode}
                onChange={(e) => setSupplierForm({ ...supplierForm, cityCode: e.target.value })}
              >
                {cities.map((c) => (
                  <option key={c.code} value={c.code}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>
          <button onClick={createSupplierProfile} disabled={busy}>
            {busy ? "Working…" : "Create supply profile"}
          </button>
        </div>
      ) : (
        <div className="card">
          <div className="item-head">
            <div>
              <strong>{supplier.displayName}</strong>
              <div className="muted">{supplier.type.replace(/_/g, " ")}</div>
            </div>
            <StatusBadge status={supplier.status} category="verification" />
          </div>
        </div>
      )}

      {supplier ? (
        <>
          <div className="tabs">
            <button className={`tab ${tab === "owner" ? "active" : ""}`} onClick={() => setTab("owner")}>
              Machinery owner
            </button>
            <button className={`tab ${tab === "operator" ? "active" : ""}`} onClick={() => setTab("operator")}>
              Operator &amp; KYC
            </button>
            <button className={`tab ${tab === "lowbed" ? "active" : ""}`} onClick={() => setTab("lowbed")}>
              Flatbed trucks
            </button>
          </div>

          <PlatformDisclaimer variant="supplier" />

          {/* ---------------- Owner ---------------- */}
          {tab === "owner" ? (
            <>
              <div className="card">
                <h2>Supplier KYC</h2>
                {supplierKyc ? <Checklist kyc={supplierKyc} /> : null}
                {supplier.documents.length > 0 ? (
                  <div style={{ marginTop: 12 }}>
                    {supplier.documents.map((d) => (
                      <div className="row" key={d.id}>
                        <span className="k">
                          {supplierReqs.find((r) => r.code === d.docCode)?.name ?? d.docCode}
                          <span className="muted"> · {d.assetId ? "file attached" : "no file"}</span>
                        </span>
                        <StatusBadge status={d.status} category="document" />
                      </div>
                    ))}
                  </div>
                ) : null}
                {supplier.status === "DRAFT" || supplier.status === "REJECTED" ? (
                  <>
                    <div className="field-row">
                      <div>
                        <label htmlFor="doc-code">Document</label>
                        <select
                          id="doc-code"
                          value={docForm.docCode}
                          onChange={(e) => setDocForm({ ...docForm, docCode: e.target.value })}
                        >
                          <option value="">Select…</option>
                          {supplierReqs.map((r) => (
                            <option key={r.code} value={r.code}>{r.name}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="doc-number">Number / reference</label>
                        <input
                          id="doc-number"
                          value={docForm.number}
                          onChange={(e) => setDocForm({ ...docForm, number: e.target.value })}
                        />
                      </div>
                    </div>
                    <div className="field-row">
                      <div>
                        <label htmlFor="doc-expiry">Expiry date (if it has one)</label>
                        <input
                          id="doc-expiry"
                          type="date"
                          value={docForm.expiresAt}
                          onChange={(e) => setDocForm({ ...docForm, expiresAt: e.target.value })}
                        />
                      </div>
                      <div>
                        <label htmlFor="doc-file">Document file (photo or PDF)</label>
                        {isPresentationMode ? (
                          DEMO_UPLOAD_NOTICE
                        ) : (
                          <input
                            id="doc-file"
                            type="file"
                            accept="image/*,application/pdf"
                            disabled={busy}
                            onChange={(e) => {
                              setDocFile(e.target.files?.[0] ?? null);
                              e.target.value = "";
                            }}
                          />
                        )}
                      </div>
                    </div>
                    <p className="hint">
                      {docFile ? `Selected: ${docFile.name}` : "Choose the document itself — it is stored privately and only you and reviewers can open it."}
                    </p>
                    <button className="ghost" onClick={addSupplierDoc} disabled={busy}>
                      Record document
                    </button>
                    <button onClick={submitSupplierProfile} disabled={busy || !supplierKyc?.complete}>
                      {supplierKyc?.complete ? "Submit for verification" : "Complete KYC to submit"}
                    </button>
                  </>
                ) : (
                  <p className="hint">KYC submitted — the compliance team will review your documents.</p>
                )}
              </div>

              <div className="card">
                <h2>Add equipment</h2>
                <label htmlFor="m-title">Title</label>
                <input
                  id="m-title"
                  value={machineForm.title}
                  onChange={(e) => setMachineForm({ ...machineForm, title: e.target.value })}
                  placeholder="e.g. CAT 320 Excavator — 20-ton"
                />
                <div className="field-row">
                  <div>
                    <label htmlFor="m-cat">Category</label>
                    <select
                      id="m-cat"
                      value={machineForm.categoryCode}
                      onChange={(e) => {
                        const cat = categories.find((c) => c.code === e.target.value);
                        setMachineForm({
                          ...machineForm,
                          categoryCode: e.target.value,
                          classCode: cat?.classes[0]?.code ?? "",
                        });
                      }}
                    >
                      {categories.map((c) => (
                        <option key={c.code} value={c.code}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="m-class">Class</label>
                    <select
                      id="m-class"
                      value={machineForm.classCode}
                      onChange={(e) => setMachineForm({ ...machineForm, classCode: e.target.value })}
                    >
                      {machineClassOptions.map((k) => (
                        <option key={k.code} value={k.code}>{k.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="field-row">
                  <div>
                    <label htmlFor="m-year">Year</label>
                    <input
                      id="m-year"
                      type="number"
                      value={machineForm.year}
                      onChange={(e) => setMachineForm({ ...machineForm, year: e.target.value })}
                      placeholder="2019"
                    />
                  </div>
                  <div>
                    <label htmlFor="m-rate">Daily rate (₦)</label>
                    <input
                      id="m-rate"
                      type="number"
                      value={machineForm.dailyRateNaira}
                      onChange={(e) => setMachineForm({ ...machineForm, dailyRateNaira: e.target.value })}
                      placeholder="350000"
                    />
                  </div>
                </div>
                <div className="field-row">
                  <div>
                    <label htmlFor="m-min">Minimum rental days</label>
                    <input
                      id="m-min"
                      type="number"
                      value={machineForm.minRentalDays}
                      onChange={(e) => setMachineForm({ ...machineForm, minRentalDays: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="m-op">Operator policy</label>
                    <select
                      id="m-op"
                      value={machineForm.operatorLockRule}
                      onChange={(e) => setMachineForm({ ...machineForm, operatorLockRule: e.target.value })}
                    >
                      <option value="NONE">Customer may provide an operator</option>
                      <option value="OWNER_MANDATED">Owner-mandated operator</option>
                      <option value="PLATFORM_REQUIRED">Platform operator required</option>
                    </select>
                  </div>
                </div>
                <label htmlFor="m-desc">Description</label>
                <textarea
                  id="m-desc"
                  rows={3}
                  value={machineForm.description}
                  onChange={(e) => setMachineForm({ ...machineForm, description: e.target.value })}
                />
                <label htmlFor="m-lowbed">Flatbed truck for mobilisation</label>
                <select
                  id="m-lowbed"
                  value={machineForm.preferredLowbedVehicleId}
                  onChange={(e) => setMachineForm({ ...machineForm, preferredLowbedVehicleId: e.target.value })}
                >
                  <option value="">Select later</option>
                  {lowbedChoices.map((l) => (
                    <option key={l.id} value={l.id}>{l.label}</option>
                  ))}
                </select>
                <button onClick={createMachine} disabled={busy}>
                  {busy ? "Working…" : "Add equipment"}
                </button>
              </div>

              <div className="card">
                <h2>My equipment ({overview?.machines.length ?? 0})</h2>
                {(overview?.machines.length ?? 0) === 0 ? (
                  <p className="muted">No equipment listed yet.</p>
                ) : (
                  overview?.machines.map((m) => (
                    <div className="item" key={m.id}>
                      <div className="item-head">
                        <div>
                          <strong>{m.title}</strong>
                          <div className="muted">
                            {m.category.name} · {m.class.name} · {naira(m.rateCards[0]?.dailyRateMinor)}/day · min{" "}
                            {m.minRentalDays}d
                          </div>
                        </div>
                        <StatusBadge status={m.status} category="machine" />
                      </div>

                      <div className="photo-grid">
                        {m.photos.map((p) => (
                          <figure key={p.id}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={assetUrl(p.url)} alt={p.caption ?? m.title} />
                            <button className="ghost" onClick={() => removePhoto(m.id, p.id)} disabled={busy}>
                              Remove
                            </button>
                          </figure>
                        ))}
                      </div>

                      {m.status === "DRAFT" ? (
                        <>
                          <label htmlFor={`photo-${m.id}`}>Add photo</label>
                          {isPresentationMode ? (
                            DEMO_UPLOAD_NOTICE
                          ) : (
                            <input
                              id={`photo-${m.id}`}
                              type="file"
                              accept="image/*"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) void uploadPhoto(m.id, file);
                                e.target.value = "";
                              }}
                              disabled={busy}
                            />
                          )}
                          <label htmlFor={`lowbed-${m.id}`}>Transport truck</label>
                          <select
                            id={`lowbed-${m.id}`}
                            value={m.preferredLowbedVehicle?.id ?? ""}
                            onChange={(e) => setMachineLowbed(m.id, e.target.value)}
                            disabled={busy}
                          >
                            <option value="">Not selected</option>
                            {lowbedChoices.map((l) => (
                              <option key={l.id} value={l.id}>{l.label}</option>
                            ))}
                          </select>
                          <button onClick={() => submitMachine(m.id)} disabled={busy || m.photos.length === 0}>
                            {m.photos.length === 0 ? "Add a photo to submit" : "Submit for verification"}
                          </button>
                        </>
                      ) : (
                        <p className="hint">
                          {m.preferredLowbedVehicle
                            ? `Mobilised by ${m.preferredLowbedVehicle.plateNumber}.`
                            : "No transport truck selected."}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </>
          ) : null}

          {/* ---------------- Operator ---------------- */}
          {tab === "operator" ? (
            <>
              <PlatformDisclaimer variant="operator" />

              {!operator ? (
                <div className="card">
                  <h2>Create your operator profile</h2>
                  <p className="muted">
                    Operators are listed in the public directory. Complete the KYC checklist below and submit for
                    verification to appear in customer searches.
                  </p>
                  <label htmlFor="op-name">Full name</label>
                  <input
                    id="op-name"
                    value={operatorForm.fullName}
                    onChange={(e) => setOperatorForm({ ...operatorForm, fullName: e.target.value })}
                  />
                  <div className="field-row">
                    <div>
                      <label htmlFor="op-phone">Phone (optional)</label>
                      <input
                        id="op-phone"
                        value={operatorForm.phone}
                        onChange={(e) => setOperatorForm({ ...operatorForm, phone: e.target.value })}
                        placeholder="+234…"
                      />
                    </div>
                    <div>
                      <label htmlFor="op-rate">Daily rate (₦)</label>
                      <input
                        id="op-rate"
                        type="number"
                        value={operatorForm.dailyRateNaira}
                        onChange={(e) => setOperatorForm({ ...operatorForm, dailyRateNaira: e.target.value })}
                        placeholder="30000"
                      />
                    </div>
                  </div>
                  <label>Machine classes I can operate</label>
                  <select
                    multiple
                    size={Math.min(6, classOptions.length || 1)}
                    value={operatorForm.classCodes}
                    onChange={(e) =>
                      setOperatorForm({
                        ...operatorForm,
                        classCodes: Array.from(e.target.selectedOptions).map((o) => o.value),
                      })
                    }
                  >
                    {classOptions.map((k) => (
                      <option key={k.code} value={k.code}>{k.name}</option>
                    ))}
                  </select>
                  <label>Service areas I cover</label>
                  <select
                    multiple
                    size={Math.min(6, serviceAreas.length || 1)}
                    value={operatorForm.serviceAreaCodes}
                    onChange={(e) =>
                      setOperatorForm({
                        ...operatorForm,
                        serviceAreaCodes: Array.from(e.target.selectedOptions).map((o) => o.value),
                      })
                    }
                  >
                    {serviceAreas.map((a) => (
                      <option key={a.code} value={a.code}>{a.name}</option>
                    ))}
                  </select>
                  <button onClick={createOperator} disabled={busy}>
                    {busy ? "Working…" : "Create operator profile"}
                  </button>
                </div>
              ) : (
                <>
                  <div className="card">
                    <div className="item-head">
                      <div>
                        <strong>{operator.fullName}</strong>
                        <div className="muted">
                          {operator.phoneE164} · {naira(operator.rates[0]?.dailyRateMinor)}/day
                        </div>
                      </div>
                      <StatusBadge status={operator.status} category="verification" />
                    </div>
                    {operator.competencies.length > 0 ? (
                      <div style={{ marginTop: 10 }}>
                        {operator.competencies.map((c) => (
                          <span className="pill" key={c.class.code}>{c.class.name}</span>
                        ))}
                        {operator.serviceAreas.map((s) => (
                          <span className="pill" key={s.serviceArea.code}>{s.serviceArea.name}</span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <div className="card">
                    <h2>Operator KYC</h2>
                    {operatorKyc ? <Checklist kyc={operatorKyc} /> : null}
                    {operator.credentials.length > 0 ? (
                      <div style={{ marginTop: 12 }}>
                        {operator.credentials.map((c) => (
                          <div className="row" key={c.id}>
                            <span className="k">
                              {operatorReqs.find((r) => r.code === c.credentialType)?.name ?? c.credentialType}
                            </span>
                            <StatusBadge status={c.status} category="document" />
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {operator.status === "DRAFT" || operator.status === "REJECTED" ? (
                      <>
                        <div className="field-row">
                          <div>
                            <label htmlFor="cred-type">Credential</label>
                            <select
                              id="cred-type"
                              value={credentialForm.credentialType}
                              onChange={(e) => setCredentialForm({ ...credentialForm, credentialType: e.target.value })}
                            >
                              <option value="">Select…</option>
                              {operatorReqs.map((r) => (
                                <option key={r.code} value={r.code}>{r.name}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label htmlFor="cred-number">Number / reference</label>
                            <input
                              id="cred-number"
                              value={credentialForm.number}
                              onChange={(e) => setCredentialForm({ ...credentialForm, number: e.target.value })}
                            />
                          </div>
                        </div>
                        <button className="ghost" onClick={addCredential} disabled={busy}>
                          Record credential
                        </button>
                        <button onClick={submitOperator} disabled={busy || !operatorKyc?.complete}>
                          {operatorKyc?.complete ? "Submit for verification" : "Complete KYC to submit"}
                        </button>
                      </>
                    ) : (
                      <p className="hint">Submitted — the compliance team will verify your KYC.</p>
                    )}
                  </div>

                  <div className="card">
                    <h2>Professional profile</h2>
                    <p className="muted">
                      This is what customers see when they compare operators. Complete it, then submit for
                      verification; once verified you can publish it to the directory.
                    </p>

                    <div className="field-row">
                      <div>
                        <label>Profile status</label>
                        <div>
                          <StatusBadge status={operator.status} category="verification" />{" "}
                          {operator.isPublic ? (
                            <span className="badge-verified">✓ Published</span>
                          ) : (
                            <span className="badge-status">Not published</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <label htmlFor="op-availability">Availability</label>
                        <select
                          id="op-availability"
                          value={profileForm.availabilityStatus}
                          onChange={(e) => setProfileForm({ ...profileForm, availabilityStatus: e.target.value })}
                        >
                          <option value="AVAILABLE">Available</option>
                          <option value="BUSY">Busy</option>
                          <option value="UNAVAILABLE">Unavailable</option>
                        </select>
                      </div>
                    </div>

                    <div className="op-head" style={{ marginTop: 14 }}>
                      <div className="avatar">
                        {operator.photoAssetId ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={assetUrl(`/v1/assets/${operator.photoAssetId}/content`)} alt="" />
                        ) : (
                          <span>{operator.fullName.slice(0, 2).toUpperCase()}</span>
                        )}
                      </div>
                      <div style={{ flex: 1 }}>
                        <label htmlFor="op-photo">Profile photo</label>
                        {isPresentationMode ? (
                          DEMO_UPLOAD_NOTICE
                        ) : (
                          <input
                            id="op-photo"
                            type="file"
                            accept="image/*"
                            disabled={busy}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void uploadOperatorPhoto(file);
                              e.target.value = "";
                            }}
                          />
                        )}
                      </div>
                    </div>

                    <label htmlFor="op-headline">Professional headline</label>
                    <input
                      id="op-headline"
                      value={profileForm.headline}
                      onChange={(e) => setProfileForm({ ...profileForm, headline: e.target.value })}
                      placeholder="e.g. 15 years on 20–30t excavators"
                    />

                    <div className="field-row">
                      <div>
                        <label htmlFor="op-years">Years of experience</label>
                        <input
                          id="op-years"
                          type="number"
                          min="0"
                          value={profileForm.yearsExperience}
                          onChange={(e) => setProfileForm({ ...profileForm, yearsExperience: e.target.value })}
                        />
                      </div>
                      <div>
                        <label htmlFor="op-langs">Languages (comma separated)</label>
                        <input
                          id="op-langs"
                          value={profileForm.languages}
                          onChange={(e) => setProfileForm({ ...profileForm, languages: e.target.value })}
                          placeholder="English, Hausa"
                        />
                      </div>
                    </div>

                    <label htmlFor="op-summary">Professional summary</label>
                    <textarea
                      id="op-summary"
                      rows={4}
                      value={profileForm.summary}
                      onChange={(e) => setProfileForm({ ...profileForm, summary: e.target.value })}
                      placeholder="Describe your experience, terrain and work-type strengths."
                    />

                    <button onClick={saveProfessionalProfile} disabled={busy}>
                      {busy ? "Working…" : "Save professional profile"}
                    </button>
                  </div>

                  <div className="card">
                    <h2>Work history</h2>
                    {operator.experiences.length === 0 ? (
                      <p className="muted">No experience entries yet.</p>
                    ) : (
                      operator.experiences.map((xp) => (
                        <div className="item" key={xp.id}>
                          <div className="item-head">
                            <div>
                              <strong>{xp.role}</strong>
                              <div className="muted">{xp.projectType}</div>
                            </div>
                            <button className="ghost" onClick={() => removeExperience(xp.id)} disabled={busy}>
                              Remove
                            </button>
                          </div>
                        </div>
                      ))
                    )}

                    <div className="field-row">
                      <div>
                        <label htmlFor="xp-type">Project type</label>
                        <input
                          id="xp-type"
                          value={experienceForm.projectType}
                          onChange={(e) => setExperienceForm({ ...experienceForm, projectType: e.target.value })}
                          placeholder="e.g. Road construction"
                        />
                      </div>
                      <div>
                        <label htmlFor="xp-role">Role</label>
                        <input
                          id="xp-role"
                          value={experienceForm.role}
                          onChange={(e) => setExperienceForm({ ...experienceForm, role: e.target.value })}
                          placeholder="e.g. Lead operator"
                        />
                      </div>
                    </div>
                    <div className="field-row">
                      <div>
                        <label htmlFor="xp-start">Started</label>
                        <input
                          id="xp-start"
                          type="date"
                          value={experienceForm.startedAt}
                          onChange={(e) => setExperienceForm({ ...experienceForm, startedAt: e.target.value })}
                        />
                      </div>
                      <div>
                        <label htmlFor="xp-end">Ended</label>
                        <input
                          id="xp-end"
                          type="date"
                          value={experienceForm.endedAt}
                          onChange={(e) => setExperienceForm({ ...experienceForm, endedAt: e.target.value })}
                        />
                      </div>
                    </div>
                    <label htmlFor="xp-classes">Machine classes (comma separated)</label>
                    <input
                      id="xp-classes"
                      value={experienceForm.machineClasses}
                      onChange={(e) => setExperienceForm({ ...experienceForm, machineClasses: e.target.value })}
                      placeholder="EXCAVATOR_20T, DOZER_D6"
                    />
                    <label htmlFor="xp-desc">Description</label>
                    <textarea
                      id="xp-desc"
                      rows={3}
                      value={experienceForm.description}
                      onChange={(e) => setExperienceForm({ ...experienceForm, description: e.target.value })}
                    />
                    <button onClick={addExperience} disabled={busy}>
                      {busy ? "Working…" : "Add experience"}
                    </button>
                  </div>

                  <div className="card">
                    <h2>Directory visibility</h2>
                    <p className="muted">
                      Your profile must be verified before it can be published. Publishing makes you selectable in the
                      customer order builder.
                    </p>
                    <button
                      onClick={toggleOperatorPublish}
                      disabled={busy || (!operator.isPublic && operator.status !== "VERIFIED")}
                    >
                      {operator.isPublic
                        ? "Unpublish from directory"
                        : operator.status === "VERIFIED"
                          ? "Publish to directory"
                          : "Verify before publishing"}
                    </button>
                    {operator.isPublic ? (
                      <p className="hint">Published — customers can view and select your profile.</p>
                    ) : null}
                  </div>
                </>
              )}
            </>
          ) : null}

          {/* ---------------- Lowbed ---------------- */}
          {tab === "lowbed" ? (
            <>
              <div className="card">
                <h2>Flatbed compliance documents</h2>
                {!supplier ? (
                  <p className="hint">
                    Create your supply profile first (Machinery Owner tab) — flatbed registration and haulage insurance are
                    recorded against it.
                  </p>
                ) : (
                  <>
                    {lowbedKyc ? <Checklist kyc={lowbedKyc} /> : null}
                    {lowbedDocs.length > 0 ? (
                      <div style={{ marginTop: 12 }}>
                        {lowbedDocs.map((d) => (
                          <div className="row" key={d.id}>
                            <span className="k">
                              {lowbedReqs.find((r) => r.code === d.docCode)?.name ?? d.docCode}
                              <span className="muted"> · {d.assetId ? "file attached" : "no file"}</span>
                            </span>
                            <StatusBadge status={d.status} category="document" />
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {supplier.status === "DRAFT" || supplier.status === "REJECTED" ? (
                      <>
                        <div className="field-row" style={{ marginTop: 12 }}>
                          <div>
                            <label htmlFor="lb-doc-code">Document</label>
                            <select
                              id="lb-doc-code"
                              value={docForm.docCode}
                              onChange={(e) => setDocForm({ ...docForm, docCode: e.target.value })}
                            >
                              <option value="">Select…</option>
                              {lowbedReqs.map((r) => (
                                <option key={r.code} value={r.code}>{r.name}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label htmlFor="lb-doc-number">Number / reference</label>
                            <input
                              id="lb-doc-number"
                              value={docForm.number}
                              onChange={(e) => setDocForm({ ...docForm, number: e.target.value })}
                            />
                          </div>
                        </div>
                        <div className="field-row">
                          <div>
                            <label htmlFor="lb-doc-expiry">Expiry date (if it has one)</label>
                            <input
                              id="lb-doc-expiry"
                              type="date"
                              value={docForm.expiresAt}
                              onChange={(e) => setDocForm({ ...docForm, expiresAt: e.target.value })}
                            />
                          </div>
                          <div>
                            <label htmlFor="lb-doc-file">Document file (photo or PDF)</label>
                            {isPresentationMode ? (
                              DEMO_UPLOAD_NOTICE
                            ) : (
                              <input
                                id="lb-doc-file"
                                type="file"
                                accept="image/*,application/pdf"
                                disabled={busy}
                                onChange={(e) => {
                                  setDocFile(e.target.files?.[0] ?? null);
                                  e.target.value = "";
                                }}
                              />
                            )}
                          </div>
                        </div>
                        <p className="hint">
                          {docFile
                            ? `Selected: ${docFile.name}`
                            : "Attach your vehicle registration or haulage insurance — it is stored privately and only you and reviewers can open it."}
                        </p>
                        <button className="ghost" onClick={addSupplierDoc} disabled={busy}>
                          Record document
                        </button>
                      </>
                    ) : (
                      <p className="hint">Under review — contact operations to replace a rejected document.</p>
                    )}
                  </>
                )}
              </div>

              <div className="card">
                <h2>Register a flatbed truck</h2>
                <p className="muted">
                  Flatbeds become selectable during customer checkout and when owners nominate a transport truck for their
                  equipment.
                </p>
                <div className="field-row">
                  <div>
                    <label htmlFor="lb-plate">Plate number</label>
                    <input
                      id="lb-plate"
                      value={lowbedForm.plateNumber}
                      onChange={(e) => setLowbedForm({ ...lowbedForm, plateNumber: e.target.value })}
                      placeholder="ABJ-123-XA"
                    />
                  </div>
                  <div>
                    <label htmlFor="lb-payload">Payload (tonnes)</label>
                    <input
                      id="lb-payload"
                      type="number"
                      value={lowbedForm.payloadTons}
                      onChange={(e) => setLowbedForm({ ...lowbedForm, payloadTons: e.target.value })}
                      placeholder="40"
                    />
                  </div>
                </div>
                <div className="field-row">
                  <div>
                    <label htmlFor="lb-base">Base mobilisation (₦)</label>
                    <input
                      id="lb-base"
                      type="number"
                      value={lowbedForm.baseNaira}
                      onChange={(e) => setLowbedForm({ ...lowbedForm, baseNaira: e.target.value })}
                      placeholder="500000"
                    />
                  </div>
                  <div>
                    <label htmlFor="lb-perton">Per tonne (₦)</label>
                    <input
                      id="lb-perton"
                      type="number"
                      value={lowbedForm.perTonNaira}
                      onChange={(e) => setLowbedForm({ ...lowbedForm, perTonNaira: e.target.value })}
                      placeholder="5000"
                    />
                  </div>
                </div>
                <button onClick={registerLowbed} disabled={busy}>
                  {busy ? "Working…" : "Register flatbed"}
                </button>
              </div>

              <div className="card">
                <h2>My flatbeds ({overview?.lowbeds.length ?? 0})</h2>
                {(overview?.lowbeds.length ?? 0) === 0 ? (
                  <p className="muted">No flatbeds registered yet.</p>
                ) : (
                  overview?.lowbeds.map((l) => (
                    <div className="row" key={l.id}>
                      <span className="k">
                        {l.plateNumber} · {l.payloadTons}t · base {naira(l.rates[0]?.baseMinor)}
                      </span>
                      <StatusBadge status={l.status} category="machine" />
                    </div>
                  ))
                )}
              </div>
            </>
          ) : null}
        </>
      ) : null}
    </RoleCommandShell>
  );
}
