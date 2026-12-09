"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  api,
  ApiError,
  clearTokens,
  getAccessToken,
  type DirectoryLowbed,
  type MineSiteView,
  type MiningBookingCreatedView,
  type MiningEquipmentView,
  type MiningOperatorOption,
  type MiningProjectView,
  type MiningQuoteView,
  type MiningShiftTemplateView,
} from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";
import PresentationNotice from "@/components/PresentationNotice";
import { MobilisationStepper, type MobilisationStep, type StepState } from "@/components/MobilisationStepper";
import { StatusBadge } from "@/components/StatusBadge";
import { RoleCommandShell } from "@/components/RoleCommandShell";
import { isPresentationMode } from "@/lib/mode";

/**
 * Mining order builder (mining expansion §8).
 *
 * A guided request flow that mirrors the construction builder's conventions —
 * persisted draft, resumable steps, a persistent summary, server-computed
 * pricing — but for project / site / shift-based mining work. Every price,
 * eligibility and compliance decision is enforced in the API; this page only
 * collects the requirement and presents the result. Construction is untouched.
 */

type OperatorSource = "PLATFORM" | "CUSTOMER_PROVIDED";

const DRAFT_KEY = "abuja.miningDraft";

const STEPS = [
  { n: 1, title: "Project", short: "Project" },
  { n: 2, title: "Site", short: "Site" },
  { n: 3, title: "Equipment", short: "Equipment" },
  { n: 4, title: "Operator / crew", short: "Crew" },
  { n: 5, title: "Inspection & mobilisation", short: "Support" },
  { n: 6, title: "Pricing & shifts", short: "Pricing" },
  { n: 7, title: "Review & confirm", short: "Review" },
] as const;

const PRICING_BASES = [
  { code: "HOURLY", label: "Hourly" },
  { code: "DAILY", label: "Daily" },
  { code: "PER_SHIFT", label: "Per shift" },
  { code: "WEEKLY", label: "Weekly" },
  { code: "PROJECT", label: "Project / fixed mobilisation package" },
  { code: "STANDBY", label: "Standby" },
  { code: "OUTPUT_LINKED", label: "Output-linked (per unit produced)" },
] as const;

const PRODUCTION_UNITS = ["TONNES", "CUBIC_METRES", "METRES_DRILLED", "LOADS", "CYCLES"] as const;

interface Draft {
  step: number;
  projectId: string;
  projectMode: "existing" | "new";
  newProjectName: string;
  newProjectReference: string;
  siteId: string;
  siteMode: "existing" | "new";
  newSiteName: string;
  newSiteAddress: string;
  newSiteRegion: string;
  categoryCode: string;
  machineId: string;
  machineCount: number;
  startDate: string;
  endDate: string;
  operatorSource: OperatorSource;
  platformOperatorId: string;
  customerOperator: { fullName: string; phone: string };
  includePdi: boolean;
  includeLowbed: boolean;
  lowbedVehicleId: string;
  mobilisationNaira: string;
  remoteSite: boolean;
  remoteSiteNaira: string;
  pricingBasis: string;
  shiftTemplateId: string;
  shiftsPerDay: number;
  expectedHoursPerDay: number;
  standbyHours: number;
  standbyRateNaira: string;
  overtimeHours: number;
  overtimeRateNaira: string;
  outputUnit: string;
  outputRateNaira: string;
  notes: string;
}

function naira(minor: string | number | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

/** Naira text → integer minor units as a decimal string. */
function toMinor(v: string): string | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return String(BigInt(Math.round(n * 100)));
}

function iso(date: string): string {
  return new Date(`${date}T08:00:00.000Z`).toISOString();
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T08:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function dayCount(start: string, end: string): number {
  const ms = new Date(`${end}T08:00:00.000Z`).getTime() - new Date(`${start}T08:00:00.000Z`).getTime();
  return Math.max(1, Math.round(ms / 86400000));
}

function formatDate(date: string): string {
  return new Date(`${date}T08:00:00.000Z`).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
}

const DEFAULT_START = addDays(new Date().toISOString().slice(0, 10), 3);

function loadDraft(): Partial<Draft> | null {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(DRAFT_KEY) : null;
    return raw ? (JSON.parse(raw) as Partial<Draft>) : null;
  } catch {
    return null;
  }
}

export default function MiningRequestPage() {
  const router = useRouter();

  const [projects, setProjects] = useState<MiningProjectView[]>([]);
  const [sites, setSites] = useState<MineSiteView[]>([]);
  const [machines, setMachines] = useState<MiningEquipmentView[]>([]);
  const [operators, setOperators] = useState<MiningOperatorOption[]>([]);
  const [shiftTemplates, setShiftTemplates] = useState<MiningShiftTemplateView[]>([]);
  const [lowbeds, setLowbeds] = useState<DirectoryLowbed[]>([]);
  const [categories, setCategories] = useState<{ code: string; name: string }[]>([]);

  const [step, setStep] = useState(1);
  const [projectId, setProjectId] = useState("");
  const [projectMode, setProjectMode] = useState<"existing" | "new">("existing");
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectReference, setNewProjectReference] = useState("");

  const [siteId, setSiteId] = useState("");
  const [siteMode, setSiteMode] = useState<"existing" | "new">("existing");
  const [newSite, setNewSite] = useState({ name: "", address: "", region: "" });

  const [categoryCode, setCategoryCode] = useState("");
  const [machineId, setMachineId] = useState("");
  const [machineCount, setMachineCount] = useState(1);
  const [startDate, setStartDate] = useState(DEFAULT_START);
  const [endDate, setEndDate] = useState(addDays(DEFAULT_START, 6));

  const [operatorSource, setOperatorSource] = useState<OperatorSource>("PLATFORM");
  const [platformOperatorId, setPlatformOperatorId] = useState("");
  const [customerOperator, setCustomerOperator] = useState({ fullName: "", phone: "" });

  const [includePdi, setIncludePdi] = useState(true);
  const [includeLowbed, setIncludeLowbed] = useState(false);
  const [lowbedVehicleId, setLowbedVehicleId] = useState("");
  const [mobilisationNaira, setMobilisationNaira] = useState("");
  const [remoteSite, setRemoteSite] = useState(false);
  const [remoteSiteNaira, setRemoteSiteNaira] = useState("");

  const [pricingBasis, setPricingBasis] = useState("PER_SHIFT");
  const [shiftTemplateId, setShiftTemplateId] = useState("");
  const [shiftsPerDay, setShiftsPerDay] = useState(2);
  const [expectedHoursPerDay, setExpectedHoursPerDay] = useState(10);
  const [standbyHours, setStandbyHours] = useState(0);
  const [standbyRateNaira, setStandbyRateNaira] = useState("");
  const [overtimeHours, setOvertimeHours] = useState(0);
  const [overtimeRateNaira, setOvertimeRateNaira] = useState("");
  const [outputUnit, setOutputUnit] = useState<string>("TONNES");
  const [outputRateNaira, setOutputRateNaira] = useState("");
  const [notes, setNotes] = useState("");

  const [quote, setQuote] = useState<MiningQuoteView | null>(null);
  const [quoteStale, setQuoteStale] = useState(false);
  const [booking, setBooking] = useState<MiningBookingCreatedView["booking"] | null>(null);
  const [intentId, setIntentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [draftResumed, setDraftResumed] = useState(false);

  const hydrated = useRef(false);

  const days = dayCount(startDate, endDate);
  const selectedMachine = machines.find((m) => m.id === machineId);
  const selectedLowbed = lowbeds.find((l) => l.id === lowbedVehicleId);
  const selectedOperator = operators.find((o) => o.id === platformOperatorId);
  const eligibleOperators = operators.filter((o) => o.eligible);

  /** The natural quantity for the chosen pricing basis, from dates + shifts. */
  const quantity = useMemo(() => {
    switch (pricingBasis) {
      case "DAILY":
        return days;
      case "HOURLY":
        return days * expectedHoursPerDay;
      case "PER_SHIFT":
        return days * shiftsPerDay;
      case "WEEKLY":
        return Math.max(1, Math.ceil(days / 7));
      case "PROJECT":
        return 1;
      case "STANDBY":
        return Math.max(1, standbyHours);
      case "OUTPUT_LINKED":
        return Math.max(1, days);
      default:
        return days;
    }
  }, [pricingBasis, days, expectedHoursPerDay, shiftsPerDay, standbyHours]);

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/signup?next=%2Fmining%2Frequest");
      return;
    }
    void (async () => {
      const draft = loadDraft();
      if (draft) {
        if (draft.step) setStep(draft.step);
        if (draft.projectId) setProjectId(draft.projectId);
        if (draft.projectMode) setProjectMode(draft.projectMode);
        if (draft.newProjectName) setNewProjectName(draft.newProjectName);
        if (draft.newProjectReference) setNewProjectReference(draft.newProjectReference);
        if (draft.siteId) setSiteId(draft.siteId);
        if (draft.siteMode) setSiteMode(draft.siteMode);
        if (draft.newSiteName) setNewSite({ name: draft.newSiteName, address: draft.newSiteAddress ?? "", region: draft.newSiteRegion ?? "" });
        if (draft.categoryCode) setCategoryCode(draft.categoryCode);
        if (draft.machineId) setMachineId(draft.machineId);
        if (draft.machineCount) setMachineCount(draft.machineCount);
        if (draft.startDate) setStartDate(draft.startDate);
        if (draft.endDate) setEndDate(draft.endDate);
        if (draft.operatorSource) setOperatorSource(draft.operatorSource);
        if (draft.platformOperatorId) setPlatformOperatorId(draft.platformOperatorId);
        if (draft.customerOperator) setCustomerOperator(draft.customerOperator);
        if (draft.includePdi !== undefined) setIncludePdi(draft.includePdi);
        if (draft.includeLowbed !== undefined) setIncludeLowbed(draft.includeLowbed);
        if (draft.lowbedVehicleId) setLowbedVehicleId(draft.lowbedVehicleId);
        if (draft.mobilisationNaira) setMobilisationNaira(draft.mobilisationNaira);
        if (draft.remoteSite !== undefined) setRemoteSite(draft.remoteSite);
        if (draft.remoteSiteNaira) setRemoteSiteNaira(draft.remoteSiteNaira);
        if (draft.pricingBasis) setPricingBasis(draft.pricingBasis);
        if (draft.shiftTemplateId) setShiftTemplateId(draft.shiftTemplateId);
        if (draft.shiftsPerDay) setShiftsPerDay(draft.shiftsPerDay);
        if (draft.expectedHoursPerDay) setExpectedHoursPerDay(draft.expectedHoursPerDay);
        if (draft.standbyHours !== undefined) setStandbyHours(draft.standbyHours);
        if (draft.standbyRateNaira) setStandbyRateNaira(draft.standbyRateNaira);
        if (draft.overtimeHours !== undefined) setOvertimeHours(draft.overtimeHours);
        if (draft.overtimeRateNaira) setOvertimeRateNaira(draft.overtimeRateNaira);
        if (draft.outputUnit) setOutputUnit(draft.outputUnit);
        if (draft.outputRateNaira) setOutputRateNaira(draft.outputRateNaira);
        if (draft.notes) setNotes(draft.notes);
        setDraftResumed(true);
      }
      try {
        const [projectsRes, equipmentRes, opsRes, shiftsRes, lowbedsRes, catsRes] = await Promise.all([
          api.miningProjects(),
          api.miningEquipment({ miningOnly: true }),
          api.miningOperators(),
          api.miningShiftTemplates(),
          api.directoryLowbeds(),
          api.categories(),
        ]);
        setProjects(projectsRes.items);
        setMachines(equipmentRes.items);
        setOperators(opsRes.items);
        setShiftTemplates(shiftsRes.items);
        setLowbeds(lowbedsRes.items);
        setCategories(catsRes.items.map((c) => ({ code: c.code, name: c.name })));

        if (!draft?.projectId && projectsRes.items[0]) setProjectId(projectsRes.items[0].id);
        if (!draft?.machineId && equipmentRes.items[0]) setMachineId(equipmentRes.items[0].id);
        if (!draft?.lowbedVehicleId && lowbedsRes.items[0]) setLowbedVehicleId(lowbedsRes.items[0].id);
        if (!draft?.shiftTemplateId && shiftsRes.items[0]) setShiftTemplateId(shiftsRes.items[0].id);
        if (!draft?.platformOperatorId) {
          const firstEligible = opsRes.items.find((o) => o.eligible);
          if (firstEligible) setPlatformOperatorId(firstEligible.id);
        }
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          clearTokens();
          router.replace("/login?next=%2Fmining%2Frequest");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load the mining builder");
      } finally {
        hydrated.current = true;
        setLoading(false);
      }
    })();
  }, [router]);

  // Load the selected project's sites whenever the project changes.
  useEffect(() => {
    if (!projectId) {
      setSites([]);
      return;
    }
    void (async () => {
      try {
        const res = await api.miningSites(projectId);
        setSites(res.items);
        setSiteId((cur) => (res.items.some((s) => s.id === cur) ? cur : res.items[0]?.id ?? ""));
      } catch {
        setSites([]);
      }
    })();
  }, [projectId]);

  // Persist the draft so progress survives navigation, refresh or re-auth.
  useEffect(() => {
    if (!hydrated.current) return;
    const draft: Draft = {
      step, projectId, projectMode, newProjectName, newProjectReference,
      siteId, siteMode, newSiteName: newSite.name, newSiteAddress: newSite.address, newSiteRegion: newSite.region,
      categoryCode, machineId, machineCount, startDate, endDate,
      operatorSource, platformOperatorId, customerOperator,
      includePdi, includeLowbed, lowbedVehicleId, mobilisationNaira, remoteSite, remoteSiteNaira,
      pricingBasis, shiftTemplateId, shiftsPerDay, expectedHoursPerDay,
      standbyHours, standbyRateNaira, overtimeHours, overtimeRateNaira, outputUnit, outputRateNaira, notes,
    };
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      /* storage unavailable — the request still works in-memory */
    }
  }, [
    step, projectId, projectMode, newProjectName, newProjectReference, siteId, siteMode, newSite,
    categoryCode, machineId, machineCount, startDate, endDate, operatorSource, platformOperatorId,
    customerOperator, includePdi, includeLowbed, lowbedVehicleId, mobilisationNaira, remoteSite,
    remoteSiteNaira, pricingBasis, shiftTemplateId, shiftsPerDay, expectedHoursPerDay, standbyHours,
    standbyRateNaira, overtimeHours, overtimeRateNaira, outputUnit, outputRateNaira, notes,
  ]);

  function invalidateQuote() {
    if (quote) setQuoteStale(true);
    setBooking(null);
    setIntentId(null);
  }

  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setError(null);
    setBusy(true);
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        clearTokens();
        router.replace("/login?next=%2Fmining%2Frequest");
        return undefined;
      }
      setError(e instanceof ApiError ? `${e.message}${e.code ? ` (${e.code})` : ""}` : "Something went wrong");
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  function stepProblem(current: number): string | null {
    if (current === 1) {
      if (projectMode === "new" && newProjectName.trim().length < 2) return "Enter a project name";
      if (projectMode === "existing" && !projectId) return "Select a mining project or create one";
    }
    if (current === 2) {
      if (siteMode === "new") {
        if (newSite.name.trim().length < 2) return "Enter a site name";
        if (newSite.address.trim().length < 2) return "Enter the site address or locality";
      } else if (!siteId) {
        return "Select a mine site or create one";
      }
    }
    if (current === 3) {
      if (!selectedMachine) return "Choose a mining machine";
      if (days < 1) return "Pick a valid operating window";
    }
    if (current === 4) {
      if (operatorSource === "PLATFORM" && !platformOperatorId) return "Choose a vetted operator or provide your own";
      if (operatorSource === "CUSTOMER_PROVIDED") {
        if (customerOperator.fullName.trim().length < 2) return "Enter your operator's full name";
        if (customerOperator.phone.trim().length < 7) return "Enter your operator's phone number";
      }
    }
    if (current === 6) {
      if (pricingBasis === "OUTPUT_LINKED" && !toMinor(outputRateNaira)) return "Enter a rate per production unit";
      if (pricingBasis === "STANDBY" && standbyHours < 1) return "Enter standby hours";
    }
    return null;
  }

  /** Resolve (creating if needed) the project — returns its id or null. */
  async function ensureProject(): Promise<string | null> {
    if (projectMode === "existing") return projectId || null;
    return await run(async () => {
      const created = await api.createMiningProject({
        name: newProjectName.trim(),
        reference: newProjectReference.trim() || undefined,
      });
      setProjects((cur) => [created, ...cur]);
      setProjectId(created.id);
      setProjectMode("existing");
      return created.id;
    }) ?? null;
  }

  /** Resolve (creating if needed) the site under a project. */
  async function ensureSite(forProjectId: string): Promise<string | null> {
    if (siteMode === "existing") return siteId || null;
    return await run(async () => {
      const created = await api.createMineSite(forProjectId, {
        name: newSite.name.trim(),
        addressLine: newSite.address.trim(),
        region: newSite.region.trim() || undefined,
      });
      setSites((cur) => [created, ...cur]);
      setSiteId(created.id);
      setSiteMode("existing");
      return created.id;
    }) ?? null;
  }

  function goNext() {
    const problem = stepProblem(step);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    if (step < 7) {
      const next = step + 1;
      if (next === 7) void computeQuote(7);
      else setStep(next);
    }
  }

  function goBack() {
    setError(null);
    if (step > 1) setStep(step - 1);
  }

  function jumpTo(target: number) {
    if (target > step) {
      for (let s = step; s < target; s += 1) {
        const problem = stepProblem(s);
        if (problem) {
          setError(problem);
          return;
        }
      }
    }
    setError(null);
    if (target === 7) void computeQuote(7);
    else setStep(target);
  }

  /** Advance out of step 1/2, creating the project/site server-side first. */
  async function continueFromSetup() {
    if (step === 1) {
      const id = await ensureProject();
      if (id) setStep(2);
      return;
    }
    if (step === 2) {
      if (!projectId) {
        setError("Create or select a project first");
        return;
      }
      const id = await ensureSite(projectId);
      if (id) setStep(3);
      return;
    }
    goNext();
  }

  /** Fields shared by the quote preview and the booking create. */
  function pricingFields() {
    return {
      pricingBasis,
      quantity,
      machineCount,
      operatorDays: operatorSource === "CUSTOMER_PROVIDED" ? 0 : days,
      operatorSource,
      includePdi,
      mobilisationMinor: includeLowbed ? toMinor(mobilisationNaira) : null,
      remoteSiteSurchargeMinor: remoteSite ? toMinor(remoteSiteNaira) : null,
      standbyHours: standbyHours > 0 ? standbyHours : undefined,
      standbyRateMinorPerHour: standbyRateNaira ? toMinor(standbyRateNaira) : null,
      overtimeHours: overtimeHours > 0 ? overtimeHours : undefined,
      overtimeRateMinorPerHour: overtimeRateNaira ? toMinor(overtimeRateNaira) : null,
      productionUnit: pricingBasis === "OUTPUT_LINKED" ? outputUnit : null,
      outputRateMinorPerUnit: pricingBasis === "OUTPUT_LINKED" ? toMinor(outputRateNaira) : null,
    };
  }

  async function computeQuote(targetStep: number) {
    await run(async () => {
      const updated = await api.miningQuote({ machineId, ...pricingFields() });
      setQuote(updated);
      setQuoteStale(false);
      setBooking(null);
      setIntentId(null);
      setStep(targetStep);
    });
  }

  async function confirmBooking() {
    await run(async () => {
      const fields = pricingFields();
      const created = await api.createMiningBooking({
        miningProjectId: projectId || undefined,
        mineSiteId: siteId || undefined,
        machineId,
        operatorSource,
        operatorProfileId: operatorSource === "PLATFORM" ? platformOperatorId || undefined : undefined,
        customerOperatorJson: operatorSource === "CUSTOMER_PROVIDED" ? customerOperator : undefined,
        lowbedVehicleId: includeLowbed ? lowbedVehicleId || undefined : undefined,
        startAt: iso(startDate),
        endAt: iso(endDate),
        pricingBasis: fields.pricingBasis,
        quantity: fields.quantity,
        machineCount: fields.machineCount,
        operatorDays: fields.operatorDays,
        shiftTemplateId: shiftTemplateId || undefined,
        shiftsPerDay,
        expectedHoursPerDay,
        productionUnit: fields.productionUnit,
        outputRateMinorPerUnit: fields.outputRateMinorPerUnit,
        mobilisationMinor: fields.mobilisationMinor,
        remoteSiteSurchargeMinor: fields.remoteSiteSurchargeMinor,
        standbyRateMinor: fields.standbyRateMinorPerHour,
        overtimeRateMinorPerHour: fields.overtimeRateMinorPerHour,
        includePdi,
        notes: notes.trim() || undefined,
      });
      setBooking(created.booking);
    });
  }

  async function payNow() {
    if (!booking) return;
    await run(async () => {
      const intent = await api.createPaymentIntent(booking.id);
      setIntentId(intent.id);
      if (intent.authorizationUrl) window.open(intent.authorizationUrl, "_blank", "noopener");
    });
  }

  async function verifyPayment() {
    if (!booking || !intentId) return;
    await run(async () => {
      await api.verifyPayment(intentId);
      const refreshed = await api.miningBooking(booking.id);
      setBooking({ ...booking, status: refreshed.status } as MiningBookingCreatedView["booking"]);
    });
  }

  if (loading) {
    return <RoleCommandShell><p className="muted">Loading the mining builder…</p></RoleCommandShell>;
  }

  const currentMeta = STEPS[step - 1];

  const mobilisationSteps: MobilisationStep[] = STEPS.map((s) => {
    let state: StepState = "upcoming";
    if (step > s.n) state = "completed";
    else if (step === s.n) state = stepProblem(s.n) ? "missing" : "current";
    return { n: s.n, short: s.short, title: s.title, state };
  });

  return (
    <RoleCommandShell>
      <div className="brand">
        <h1>Plan a mining mobilisation</h1>
        <span>project → site → equipment → crew → support → pricing → confirm</span>
      </div>

      <PlatformDisclaimer variant="booking" />

      <p className="muted">
        <Link href="/mining">← Mining console</Link> · <Link href="/book">Construction order builder</Link>
      </p>

      <MobilisationStepper steps={mobilisationSteps} onNavigate={jumpTo} busy={busy} />

      {draftResumed ? (
        <div className="devcode">We restored your saved mining request — you&apos;re continuing where you left off.</div>
      ) : null}
      {error ? <div className="card"><div className="error">{error}</div></div> : null}

      <div className="builder">
        <div className="builder-main">
          {step === 1 ? (
            <div className="card">
              <span className="eyebrow">Step 1 of 7</span>
              <h2>Mining project</h2>
              <p className="muted">A project groups your sites, bookings, shifts and reporting for one mining operation.</p>

              <label htmlFor="project-mode">Project</label>
              <select
                id="project-mode"
                value={projectMode}
                onChange={(e) => { setProjectMode(e.target.value as "existing" | "new"); invalidateQuote(); }}
              >
                <option value="existing">Use an existing project</option>
                <option value="new">Create a new project</option>
              </select>

              {projectMode === "existing" ? (
                projects.length === 0 ? (
                  <p className="hint">No mining projects yet — create one to continue.</p>
                ) : (
                  <select value={projectId} onChange={(e) => { setProjectId(e.target.value); invalidateQuote(); }}>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} · {p.reference}</option>
                    ))}
                  </select>
                )
              ) : (
                <div className="field-row" style={{ marginTop: 4 }}>
                  <div>
                    <label htmlFor="np-name">Project name</label>
                    <input id="np-name" value={newProjectName} onChange={(e) => { setNewProjectName(e.target.value); invalidateQuote(); }} placeholder="e.g. Ogbere Quarry Phase 2" />
                  </div>
                  <div>
                    <label htmlFor="np-ref">Internal reference (optional)</label>
                    <input id="np-ref" value={newProjectReference} onChange={(e) => { setNewProjectReference(e.target.value); invalidateQuote(); }} placeholder="e.g. OGQ-2026" />
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {step === 2 ? (
            <div className="card">
              <span className="eyebrow">Step 2 of 7</span>
              <h2>Mine site</h2>
              <p className="muted">Site conditions drive access, induction, PPE and compliance requirements for the mobilisation.</p>

              <label htmlFor="site-mode">Site</label>
              <select
                id="site-mode"
                value={siteMode}
                onChange={(e) => { setSiteMode(e.target.value as "existing" | "new"); invalidateQuote(); }}
              >
                <option value="existing">Use an existing site</option>
                <option value="new">Create a new site</option>
              </select>

              {siteMode === "existing" ? (
                sites.length === 0 ? (
                  <p className="hint">This project has no sites yet — create one to continue.</p>
                ) : (
                  <select value={siteId} onChange={(e) => { setSiteId(e.target.value); invalidateQuote(); }}>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}{s.region ? ` · ${s.region}` : ""}</option>
                    ))}
                  </select>
                )
              ) : (
                <>
                  <label htmlFor="ns-name">Site name</label>
                  <input id="ns-name" value={newSite.name} onChange={(e) => { setNewSite({ ...newSite, name: e.target.value }); invalidateQuote(); }} placeholder="e.g. Ogbere Pit North" />
                  <label htmlFor="ns-address">Address / locality</label>
                  <input id="ns-address" value={newSite.address} onChange={(e) => { setNewSite({ ...newSite, address: e.target.value }); invalidateQuote(); }} placeholder="e.g. Ogbere, Ogun State" />
                  <label htmlFor="ns-region">State / region (optional)</label>
                  <input id="ns-region" value={newSite.region} onChange={(e) => { setNewSite({ ...newSite, region: e.target.value }); invalidateQuote(); }} placeholder="e.g. Ogun" />
                </>
              )}

              {siteMode === "existing" && sites.find((s) => s.id === siteId)?.inductionRequired ? (
                <p className="hint">This site requires a site induction before any machine or operator is accepted.</p>
              ) : null}
            </div>
          ) : null}

          {step === 3 ? (
            <div className="card">
              <span className="eyebrow">Step 3 of 7</span>
              <h2>Equipment</h2>
              <p className="muted">Pick mining-eligible equipment. Only machines published with mining availability are shown.</p>

              <label htmlFor="cat">Category</label>
              <select id="cat" value={categoryCode} onChange={(e) => { setCategoryCode(e.target.value); invalidateQuote(); }}>
                <option value="">All mining categories</option>
                {categories.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
              </select>

              {(() => {
                const shown = machines.filter((m) => !categoryCode || m.category.code === categoryCode);
                if (shown.length === 0) return <p className="hint">No mining machines match this filter yet.</p>;
                return (
                  <div className="grid" style={{ marginTop: 12 }}>
                    {shown.map((m) => (
                      <div
                        key={m.id}
                        className={`machine-card ${machineId === m.id ? "selected" : ""}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => { setMachineId(m.id); invalidateQuote(); }}
                        onKeyDown={(e) => { if (e.key === "Enter") { setMachineId(m.id); invalidateQuote(); } }}
                      >
                        <div className="machine-media" aria-hidden>⛏️</div>
                        <div className="machine-body">
                          <div className="item-head">
                            <strong>{m.title}</strong>
                            <StatusBadge status={m.status} category="machine" />
                          </div>
                          <p className="hint" style={{ marginTop: 4 }}>
                            {m.category.name}{m.class ? ` · ${m.class.name}` : ""} · supplied by {m.supplierProfile.displayName}
                          </p>
                          <div className="row" style={{ borderBottom: "none", paddingBottom: 0 }}>
                            <span className="k">Daily rate</span>
                            <span>{new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(Number(m.rateCards[0]?.dailyRateMinor ?? 0) / 100)}/day</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}

              <div className="field-row" style={{ marginTop: 14 }}>
                <div>
                  <label htmlFor="start">Operating start</label>
                  <input id="start" type="date" value={startDate} onChange={(e) => { setStartDate(e.target.value); invalidateQuote(); }} />
                </div>
                <div>
                  <label htmlFor="end">Operating end</label>
                  <input id="end" type="date" value={endDate} onChange={(e) => { setEndDate(e.target.value); invalidateQuote(); }} />
                </div>
              </div>

              <label htmlFor="count">Number of machines</label>
              <input
                id="count"
                type="number"
                min={1}
                max={50}
                value={machineCount}
                onChange={(e) => { setMachineCount(Math.max(1, Number(e.target.value) || 1)); invalidateQuote(); }}
              />
              <p className="hint">{days} day{days === 1 ? "" : "s"} · {machineCount} machine{machineCount === 1 ? "" : "s"}.</p>
            </div>
          ) : null}

          {step === 4 ? (
            <div className="card">
              <span className="eyebrow">Step 4 of 7</span>
              <h2>Operator / crew</h2>
              <p className="muted">Some sites require a vetted operator. Choose one from the directory or provide your own.</p>

              <label htmlFor="op-source">Who operates the equipment?</label>
              <select id="op-source" value={operatorSource} onChange={(e) => { setOperatorSource(e.target.value as OperatorSource); invalidateQuote(); }}>
                <option value="PLATFORM">Choose a vetted operator from Groundline</option>
                <option value="CUSTOMER_PROVIDED">I&apos;ll bring my own operator</option>
              </select>

              {operatorSource === "PLATFORM" ? (
                operators.length === 0 ? (
                  <p className="hint">No verified mining operators are listed yet.</p>
                ) : (
                  <>
                    <p className="hint" style={{ marginTop: 12 }}>
                      Eligibility is assessed against the machine class, experience and remote-site needs. Blocked
                      operators show the reason.
                    </p>
                    <div className="grid" style={{ marginTop: 12 }}>
                      {operators.map((o) => (
                        <div
                          key={o.id}
                          className={`operator-card ${platformOperatorId === o.id ? "selected" : ""}`}
                          role="button"
                          tabIndex={o.eligible ? 0 : -1}
                          onClick={() => { if (o.eligible) { setPlatformOperatorId(o.id); invalidateQuote(); } }}
                          onKeyDown={(e) => { if (e.key === "Enter" && o.eligible) { setPlatformOperatorId(o.id); invalidateQuote(); } }}
                          style={{ opacity: o.eligible ? 1 : 0.6, cursor: o.eligible ? "pointer" : "not-allowed" }}
                        >
                          <div className="op-head">
                            <div className="op-head-main">
                              <strong>{o.fullName}</strong>
                              <span className="op-meta">
                                {o.headline ?? "Operator"}
                                {o.miningExperienceYears ? ` · ${o.miningExperienceYears} yrs mining` : ""}
                              </span>
                            </div>
                            <StatusBadge status={o.eligible ? "VERIFIED" : "PENDING"} category="verification" label={o.eligible ? "Eligible" : "Blocked"} />
                          </div>
                          <div className="muted" style={{ marginTop: 6 }}>
                            {o.completedJobs} completed · {o.rating !== null ? `★ ${o.rating.toFixed(1)} (${o.ratingCount})` : "not yet rated"}
                            {o.remoteSiteAvailable ? " · remote-site ready" : ""}
                          </div>
                          {o.highlights.length > 0 ? <p className="hint">{o.highlights.join(" · ")}</p> : null}
                          {!o.eligible && o.blockers.length > 0 ? <p className="error" style={{ marginTop: 6 }}>{o.blockers.join("; ")}</p> : null}
                        </div>
                      ))}
                    </div>
                    {eligibleOperators.length === 0 ? (
                      <p className="hint">No operator currently clears this machine and site — provide your own or adjust the requirement.</p>
                    ) : null}
                  </>
                )
              ) : (
                <div className="field-row" style={{ marginTop: 12 }}>
                  <div>
                    <label htmlFor="co-name">Operator full name</label>
                    <input id="co-name" value={customerOperator.fullName} onChange={(e) => { setCustomerOperator({ ...customerOperator, fullName: e.target.value }); invalidateQuote(); }} />
                  </div>
                  <div>
                    <label htmlFor="co-phone">Operator phone</label>
                    <input id="co-phone" value={customerOperator.phone} onChange={(e) => { setCustomerOperator({ ...customerOperator, phone: e.target.value }); invalidateQuote(); }} placeholder="+234…" />
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {step === 5 ? (
            <div className="card">
              <PlatformDisclaimer variant="dispatch" />
              <span className="eyebrow">Step 5 of 7</span>
              <h2>Inspection &amp; mobilisation</h2>

              <label htmlFor="pdi-toggle" className="inline" style={{ gap: 8 }}>
                <input
                  id="pdi-toggle"
                  type="checkbox"
                  style={{ width: "auto" }}
                  checked={includePdi}
                  onChange={(e) => { setIncludePdi(e.target.checked); invalidateQuote(); }}
                />
                <span>Add pre-delivery inspection (PDI) — an independent check before the machine is mobilised</span>
              </label>

              <label htmlFor="lowbed-toggle" className="inline" style={{ gap: 8, marginTop: 12 }}>
                <input
                  id="lowbed-toggle"
                  type="checkbox"
                  style={{ width: "auto" }}
                  checked={includeLowbed}
                  onChange={(e) => { setIncludeLowbed(e.target.checked); invalidateQuote(); }}
                />
                <span>Add lowbed &amp; mobilisation</span>
              </label>

              {includeLowbed ? (
                <>
                  {lowbeds.length === 0 ? (
                    <p className="hint">No verified flatbeds are listed yet.</p>
                  ) : (
                    <>
                      <label htmlFor="lowbed">Flatbed truck</label>
                      <select id="lowbed" value={lowbedVehicleId} onChange={(e) => { setLowbedVehicleId(e.target.value); invalidateQuote(); }}>
                        {lowbeds.map((l) => (
                          <option key={l.id} value={l.id}>{l.plateNumber} — {l.payloadTons}t ({l.supplier})</option>
                        ))}
                      </select>
                    </>
                  )}
                  <label htmlFor="mob-amount">Estimated mobilisation &amp; demobilisation (₦)</label>
                  <input id="mob-amount" type="number" min="0" value={mobilisationNaira} onChange={(e) => { setMobilisationNaira(e.target.value); invalidateQuote(); }} placeholder="e.g. 450000" />
                  <p className="hint">Shown as its own quote line — never folded into the machine rate.</p>
                </>
              ) : null}

              <label htmlFor="remote-toggle" className="inline" style={{ gap: 8, marginTop: 12 }}>
                <input
                  id="remote-toggle"
                  type="checkbox"
                  style={{ width: "auto" }}
                  checked={remoteSite}
                  onChange={(e) => { setRemoteSite(e.target.checked); invalidateQuote(); }}
                />
                <span>Remote-site logistics (travel, accommodation, crew transport)</span>
              </label>
              {remoteSite ? (
                <>
                  <label htmlFor="remote-amount">Remote-site surcharge (₦)</label>
                  <input id="remote-amount" type="number" min="0" value={remoteSiteNaira} onChange={(e) => { setRemoteSiteNaira(e.target.value); invalidateQuote(); }} placeholder="e.g. 120000" />
                </>
              ) : null}
            </div>
          ) : null}

          {step === 6 ? (
            <div className="card">
              <span className="eyebrow">Step 6 of 7</span>
              <h2>Pricing &amp; shifts</h2>
              <p className="muted">Choose how the work is priced. Output-linked pricing is optional — many mining customers price by shift or day.</p>

              <label htmlFor="basis">Pricing basis</label>
              <select id="basis" value={pricingBasis} onChange={(e) => { setPricingBasis(e.target.value); invalidateQuote(); }}>
                {PRICING_BASES.map((b) => <option key={b.code} value={b.code}>{b.label}</option>)}
              </select>

              <div className="field-row" style={{ marginTop: 12 }}>
                <div>
                  <label htmlFor="shift-template">Shift template (optional)</label>
                  <select id="shift-template" value={shiftTemplateId} onChange={(e) => { setShiftTemplateId(e.target.value); invalidateQuote(); }}>
                    <option value="">No named shift</option>
                    {shiftTemplates.map((s) => (
                      <option key={s.id} value={s.id}>{s.name} ({s.startTime}–{s.endTime})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="shifts-per-day">Shifts per day</label>
                  <input id="shifts-per-day" type="number" min={1} max={4} value={shiftsPerDay} onChange={(e) => { setShiftsPerDay(Math.max(1, Number(e.target.value) || 1)); invalidateQuote(); }} />
                </div>
              </div>

              <label htmlFor="hours-per-day">Expected operating hours per day</label>
              <input id="hours-per-day" type="number" min={1} max={24} value={expectedHoursPerDay} onChange={(e) => { setExpectedHoursPerDay(Math.max(1, Number(e.target.value) || 1)); invalidateQuote(); }} />

              <div className="field-row" style={{ marginTop: 12 }}>
                <div>
                  <label htmlFor="standby-hours">Standby hours</label>
                  <input id="standby-hours" type="number" min={0} value={standbyHours} onChange={(e) => { setStandbyHours(Math.max(0, Number(e.target.value) || 0)); invalidateQuote(); }} />
                </div>
                <div>
                  <label htmlFor="standby-rate">Standby rate (₦/hour)</label>
                  <input id="standby-rate" type="number" min="0" value={standbyRateNaira} onChange={(e) => { setStandbyRateNaira(e.target.value); invalidateQuote(); }} />
                </div>
              </div>

              <div className="field-row" style={{ marginTop: 12 }}>
                <div>
                  <label htmlFor="ot-hours">Overtime hours</label>
                  <input id="ot-hours" type="number" min={0} value={overtimeHours} onChange={(e) => { setOvertimeHours(Math.max(0, Number(e.target.value) || 0)); invalidateQuote(); }} />
                </div>
                <div>
                  <label htmlFor="ot-rate">Overtime rate (₦/hour)</label>
                  <input id="ot-rate" type="number" min="0" value={overtimeRateNaira} onChange={(e) => { setOvertimeRateNaira(e.target.value); invalidateQuote(); }} />
                </div>
              </div>

              {pricingBasis === "OUTPUT_LINKED" ? (
                <div className="field-row" style={{ marginTop: 12 }}>
                  <div>
                    <label htmlFor="output-unit">Production unit</label>
                    <select id="output-unit" value={outputUnit} onChange={(e) => { setOutputUnit(e.target.value); invalidateQuote(); }}>
                      {PRODUCTION_UNITS.map((u) => <option key={u} value={u}>{u.replace(/_/g, " ").toLowerCase()}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="output-rate">Rate per unit (₦)</label>
                    <input id="output-rate" type="number" min="0" value={outputRateNaira} onChange={(e) => { setOutputRateNaira(e.target.value); invalidateQuote(); }} placeholder="e.g. 850" />
                  </div>
                </div>
              ) : null}

              <label htmlFor="notes">Operational notes (optional)</label>
              <textarea id="notes" rows={3} value={notes} onChange={(e) => { setNotes(e.target.value); invalidateQuote(); }} placeholder="Access constraints, fuel responsibility, extension or cancellation expectations…" />
              <p className="hint">Quantity priced: {quantity} ({pricingBasis.toLowerCase().replace(/_/g, " ")}).</p>
            </div>
          ) : null}

          {step === 7 ? (
            <div className="card">
              <PlatformDisclaimer variant="payment" />
              <span className="eyebrow">Step 7 of 7</span>
              <h2>Review &amp; confirm</h2>

              {isPresentationMode ? (
                <PresentationNotice title="Demo payment — no money will be charged">
                  This is a simulated booking and payment screen. No card is charged and no payout is released.
                  Prices are illustrative.
                </PresentationNotice>
              ) : null}

              {quoteStale ? (
                <div className="devcode">Your request changed since this price was calculated. Recompute to refresh.</div>
              ) : null}

              {quote ? (
                <>
                  {quote.lines.map((l) => (
                    <div className="row" key={l.code}>
                      <span className="k">{l.label}{l.quantity > 1 ? ` × ${l.quantity}` : ""}</span>
                      <span>{naira(l.amountMinor)}</span>
                    </div>
                  ))}
                  <div className="row"><span className="k">Subtotal</span><span>{naira(quote.subtotalMinor)}</span></div>
                  <div className="row"><span className="k">Customer convenience fee</span><span>{naira(quote.customerFeeMinor)}</span></div>
                  <div className="row"><span className="k"><b>Total customer price</b></span><span><b>{naira(quote.customerTotalMinor)}</b></span></div>
                  <div className="row"><span className="k">Refundable deposit (held)</span><span>{naira(quote.depositMinor)}</span></div>
                  <p className="hint">
                    Prices are provisional until every party confirms. Requesting confirmation places each supplier,
                    operator, lowbed and technician into the platform&apos;s ping-to-confirm loop.
                  </p>

                  {quoteStale ? (
                    <button onClick={() => computeQuote(7)} disabled={busy}>{busy ? "Working…" : "Recompute price"}</button>
                  ) : !booking ? (
                    <button onClick={confirmBooking} disabled={busy}>{busy ? "Working…" : "Request confirmation with suppliers"}</button>
                  ) : null}
                </>
              ) : (
                <p className="muted">Pricing unavailable — go back and resolve any issues.</p>
              )}

              {booking ? (
                <div className="item" style={{ marginTop: 16 }}>
                  <h3 style={{ marginTop: 0 }}>Mining booking {booking.reference}</h3>
                  <div className="row"><span className="k">Status</span><StatusBadge status={booking.status} category="booking" /></div>
                  <div className="row"><span className="k">Total</span><span>{naira(booking.customerTotalMinor)}</span></div>
                  <div className="row"><span className="k">Deposit</span><span>{naira(booking.depositMinor)}</span></div>
                  <div className="row"><span className="k">Window</span><span>{new Date(booking.startAt).toLocaleDateString()} → {new Date(booking.endAt).toLocaleDateString()}</span></div>
                  <p className="hint">
                    <Link href={`/mining/bookings/${booking.id}`}>Open the booking workspace →</Link>
                  </p>
                  {booking.status === "AWAITING_PAYMENT" ? (
                    <>
                      <button onClick={payNow} disabled={busy || !!intentId}>{busy ? "Working…" : intentId ? "Payment started" : "Pay deposit (escrow)"}</button>
                      {intentId ? <button onClick={verifyPayment} disabled={busy}>{busy ? "Working…" : "I've paid — verify"}</button> : null}
                    </>
                  ) : null}
                  {booking.status === "PAID" ? <div className="devcode">Paid into escrow. The platform coordinates fulfilment.</div> : null}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="card">
            <div className="inline" style={{ justifyContent: "space-between" }}>
              <button className="ghost" style={{ width: "auto" }} onClick={goBack} disabled={busy || step === 1}>← Back</button>
              {step === 1 || step === 2 ? (
                <button style={{ width: "auto" }} onClick={continueFromSetup} disabled={busy}>
                  {busy ? "Working…" : step === 1 ? "Continue to Site" : "Continue to Equipment"}
                </button>
              ) : step < 7 ? (
                <button style={{ width: "auto" }} onClick={goNext} disabled={busy}>
                  {busy ? "Working…" : `Continue to ${STEPS[step].short}`}
                </button>
              ) : null}
            </div>
          </div>
        </div>

        <aside className="builder-aside">
          <div className="card">
            <span className="eyebrow">Your mining request</span>
            <div className="summary-line"><span>Step</span><span>{currentMeta.title}</span></div>
            <div className="summary-line"><span>Project</span><span>{projects.find((p) => p.id === projectId)?.name ?? (newProjectName || "—")}</span></div>
            <div className="summary-line"><span>Site</span><span>{sites.find((s) => s.id === siteId)?.name ?? (newSite.name || "—")}</span></div>
            <div className="summary-line"><span>Machine</span><span>{selectedMachine?.title ?? "—"}{machineCount > 1 ? ` ×${machineCount}` : ""}</span></div>
            <div className="summary-line"><span>Window</span><span>{formatDate(startDate)} → {formatDate(endDate)}</span></div>
            <div className="summary-line">
              <span>Operator</span>
              <span>{operatorSource === "PLATFORM" ? (selectedOperator?.fullName ?? "—") : (customerOperator.fullName || "Your operator")}</span>
            </div>
            <div className="summary-line"><span>PDI</span><span>{includePdi ? "Included" : "Not included"}</span></div>
            <div className="summary-line"><span>Mobilisation</span><span>{includeLowbed ? (selectedLowbed?.plateNumber ?? "Added") : "Not included"}</span></div>
            <div className="summary-line"><span>Pricing</span><span>{pricingBasis.replace(/_/g, " ").toLowerCase()}</span></div>
            {quote && !quoteStale ? (
              <div className="summary-total">
                <span>Estimated total</span>
                <strong>{naira(quote.customerTotalMinor)}</strong>
              </div>
            ) : null}
          </div>
        </aside>
      </div>
      <p className="hint" style={{ marginTop: 12 }}><Link href="/mining">Save &amp; leave</Link></p>
    </RoleCommandShell>
  );
}
