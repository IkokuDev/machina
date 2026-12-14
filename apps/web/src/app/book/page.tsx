"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  api,
  ApiError,
  clearTokens,
  getAccessToken,
  type BookingView,
  type DirectoryLowbed,
  type DirectoryOperator,
  type Machine,
  type QuoteView,
} from "@/lib/api";
import { OperatorCard } from "@/components/OperatorCard";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";
import PresentationNotice from "@/components/PresentationNotice";
import { MobilisationStepper, type MobilisationStep, type StepState } from "@/components/MobilisationStepper";
import { PersistentOrderSummary } from "@/components/PersistentOrderSummary";
import { StatusBadge } from "@/components/StatusBadge";
import { RoleCommandShell } from "@/components/RoleCommandShell";
import { isPresentationMode } from "@/lib/mode";

type OperatorSource = "PLATFORM" | "OWNER_MANDATED" | "CUSTOMER_PROVIDED";

const DRAFT_KEY = "abuja.orderDraft";

/** Customer-facing step names. The internal five-step workflow is unchanged. */
const STEPS = [
  { n: 1, title: "Choose your machine", short: "Machine" },
  { n: 2, title: "Choose your operator", short: "Operator" },
  { n: 3, title: "Add inspection", short: "Inspection" },
  { n: 4, title: "Arrange delivery", short: "Delivery" },
  { n: 5, title: "Review your final price", short: "Final price" },
] as const;

interface Draft {
  machineId: string;
  startDate: string;
  endDate: string;
  operatorSource: OperatorSource;
  platformOperatorId: string;
  customerOperator: { fullName: string; phone: string; licenceNumber: string };
  siteQuery: string;
  site: { latitude: number; longitude: number; label: string; serviceArea: string | null } | null;
  manualDistanceKm: string;
  includeLowbed: boolean;
  lowbedVehicleId: string;
  includePdi: boolean;
  step: number;
}

function naira(minor: string | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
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

/** Which operator sources a machine permits, mirroring the quote policy. */
function allowedSources(machine: Machine | undefined): OperatorSource[] {
  if (!machine) return [];
  if (machine.operatorLockRule === "OWNER_MANDATED") return ["OWNER_MANDATED"];
  if (machine.operatorLockRule === "PLATFORM_REQUIRED") return ["PLATFORM"];
  const out: OperatorSource[] = [];
  if (machine.ownerOperator) out.push("OWNER_MANDATED");
  out.push("PLATFORM", "CUSTOMER_PROVIDED");
  return out;
}

const SOURCE_LABEL: Record<OperatorSource, string> = {
  OWNER_MANDATED: "Owner's operator (included with the machine)",
  PLATFORM: "Choose an operator from the platform",
  CUSTOMER_PROVIDED: "I'll bring my own operator",
};

const DEFAULT_START = addDays(new Date().toISOString().slice(0, 10), 3);

function loadDraft(): Partial<Draft> | null {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(DRAFT_KEY) : null;
    return raw ? (JSON.parse(raw) as Partial<Draft>) : null;
  } catch {
    return null;
  }
}

export default function BookPage() {
  const router = useRouter();
  const [machines, setMachines] = useState<Machine[]>([]);
  const [cities, setCities] = useState<{ id: string; code: string; name: string }[]>([]);
  const [operators, setOperators] = useState<DirectoryOperator[]>([]);
  const [lowbeds, setLowbeds] = useState<DirectoryLowbed[]>([]);

  const [step, setStep] = useState(1);
  const [machineId, setMachineId] = useState("");
  const [startDate, setStartDate] = useState(DEFAULT_START);
  const [endDate, setEndDate] = useState(addDays(DEFAULT_START, 2));

  const [operatorSource, setOperatorSource] = useState<OperatorSource>("OWNER_MANDATED");
  const [platformOperatorId, setPlatformOperatorId] = useState("");
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [customerOperator, setCustomerOperator] = useState({ fullName: "", phone: "", licenceNumber: "" });

  const [siteQuery, setSiteQuery] = useState("");
  const [site, setSite] = useState<Draft["site"]>(null);
  const [manualDistanceKm, setManualDistanceKm] = useState("");

  const [includeLowbed, setIncludeLowbed] = useState(false);
  const [lowbedVehicleId, setLowbedVehicleId] = useState("");
  const [includePdi, setIncludePdi] = useState(false);

  const [quote, setQuote] = useState<QuoteView | null>(null);
  const [quoteStale, setQuoteStale] = useState(false);
  const [booking, setBooking] = useState<BookingView | null>(null);
  const [intentId, setIntentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [draftResumed, setDraftResumed] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const hydrated = useRef(false);

  const selected = machines.find((m) => m.id === machineId);
  const sources = useMemo(() => allowedSources(selected), [selected]);
  const defaultCityCode = cities[0]?.code;
  const days = dayCount(startDate, endDate);

  const ownerOperator = selected?.ownerOperator ?? null;
  const effectiveOperatorId =
    operatorSource === "OWNER_MANDATED"
      ? ownerOperator?.id ?? null
      : operatorSource === "PLATFORM"
        ? platformOperatorId || operators[0]?.id || null
        : null;
  const selectedOperator = operators.find((o) => o.id === effectiveOperatorId) ?? null;
  const selectedLowbed = lowbeds.find((l) => l.id === lowbedVehicleId) ?? null;
  const compareOperators = useMemo(
    () => compareIds.map((id) => operators.find((o) => o.id === id)).filter((o): o is DirectoryOperator => !!o),
    [compareIds, operators],
  );

  function toggleCompare(id: string) {
    const next = compareIds.includes(id)
      ? compareIds.filter((x) => x !== id)
      : compareIds.length >= 3
        ? [...compareIds.slice(1), id]
        : [...compareIds, id];
    setCompareIds(next);
    if (next.length >= 2) api.track("operator_comparison_used", { count: next.length });
  }

  function selectOperator(id: string) {
    setPlatformOperatorId(id);
    invalidateQuote();
    api.track("operator_selected", { operatorProfileId: id });
  }

  function selectMachine(id: string) {
    setMachineId(id);
    invalidateQuote();
    api.track("machine_selected", { machineId: id });
  }

  // Load any saved draft, then the reference data. Unauthenticated visitors are
  // sent to sign-up and returned to this same draft (the brief's "preserve the
  // order across authentication" requirement).
  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/signup?next=%2Fbook");
      return;
    }
    void (async () => {
      const draft = loadDraft();
      if (draft) {
        if (draft.machineId) setMachineId(draft.machineId);
        if (draft.startDate) setStartDate(draft.startDate);
        if (draft.endDate) setEndDate(draft.endDate);
        if (draft.operatorSource) setOperatorSource(draft.operatorSource);
        if (draft.platformOperatorId) setPlatformOperatorId(draft.platformOperatorId);
        if (draft.customerOperator) setCustomerOperator(draft.customerOperator);
        if (draft.siteQuery) setSiteQuery(draft.siteQuery);
        if (draft.site) setSite(draft.site);
        if (draft.manualDistanceKm) setManualDistanceKm(draft.manualDistanceKm);
        if (draft.includeLowbed) setIncludeLowbed(draft.includeLowbed);
        if (draft.lowbedVehicleId) setLowbedVehicleId(draft.lowbedVehicleId);
        if (draft.includePdi) setIncludePdi(draft.includePdi);
        if (draft.step && draft.step >= 1 && draft.step <= 5) setStep(draft.step);
        setDraftResumed(true);
      }
      try {
        const [machinesRes, citiesRes, opsRes, lbsRes] = await Promise.all([
          api.machines(),
          api.cities(),
          api.directoryOperators(),
          api.directoryLowbeds(),
        ]);
        setMachines(machinesRes.items);
        setCities(citiesRes.items);
        setOperators(opsRes.items);
        setLowbeds(lbsRes.items);
        if (!draft?.machineId && machinesRes.items[0]) setMachineId(machinesRes.items[0].id);
        if (!draft?.platformOperatorId && opsRes.items[0]) setPlatformOperatorId(opsRes.items[0].id);
        if (!draft?.lowbedVehicleId && lbsRes.items[0]) setLowbedVehicleId(lbsRes.items[0].id);

        // Funnel (§8): entering the builder, and — when we restored a saved
        // order — proof the draft survived the trip through authentication.
        api.track("order_builder_started", { resumed: !!draft });
        if (draft) api.track("draft_resumed_after_auth");
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          clearTokens();
          router.replace("/login?next=%2Fbook");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load the order builder");
      } finally {
        hydrated.current = true;
        setLoading(false);
      }
    })();
  }, [router]);

  // Keep the operator choice valid whenever the machine (and its lock rule) changes.
  useEffect(() => {
    if (sources.length === 0) return;
    if (!sources.includes(operatorSource)) setOperatorSource(sources[0]);
  }, [sources, operatorSource]);

  // Persist the draft on every change so progress survives navigation, a lost
  // connection or a trip through authentication.
  useEffect(() => {
    if (!hydrated.current) return;
    const draft: Draft = {
      machineId,
      startDate,
      endDate,
      operatorSource,
      platformOperatorId,
      customerOperator,
      siteQuery,
      site,
      manualDistanceKm,
      includeLowbed,
      lowbedVehicleId,
      includePdi,
      step,
    };
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      setSavedAt(Date.now());
    } catch {
      /* storage unavailable — the order still works in-memory */
    }
  }, [
    machineId,
    startDate,
    endDate,
    operatorSource,
    platformOperatorId,
    customerOperator,
    siteQuery,
    site,
    manualDistanceKm,
    includeLowbed,
    lowbedVehicleId,
    includePdi,
    step,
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
        router.replace("/login?next=%2Fbook");
        return undefined;
      }
      setError(e instanceof ApiError ? `${e.message}${e.code ? ` (${e.code})` : ""}` : "Something went wrong");
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  /** Blocking problems for the step the customer is trying to leave. */
  function stepProblem(current: number): string | null {
    if (current === 1) {
      if (!selected) return "Choose a machine to get started";
      if (days < 1) return "Pick a valid rental window";
      if (selected.minRentalDays && days < selected.minRentalDays)
        return `This machine has a minimum rental of ${selected.minRentalDays} days`;
    }
    if (current === 2) {
      if (operatorSource === "PLATFORM" && !effectiveOperatorId) return "Pick a platform operator";
      if (operatorSource === "OWNER_MANDATED" && !ownerOperator) return "This machine has no bundled operator — choose another option";
      if (operatorSource === "CUSTOMER_PROVIDED") {
        if (customerOperator.fullName.trim().length < 2) return "Enter your operator's full name";
        if (customerOperator.phone.trim().length < 7) return "Enter your operator's phone number";
      }
    }
    if (current === 4) {
      if (includeLowbed && !lowbedVehicleId) return "Pick a flatbed truck for mobilisation";
    }
    return null;
  }

  function goNext() {
    const problem = stepProblem(step);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    if (step < 5) {
      const next = step + 1;
      api.track("builder_step_completed", { step });
      if (next === 5) void computeQuote(next);
      else setStep(next);
    }
  }

  function goBack() {
    setError(null);
    if (step > 1) setStep(step - 1);
  }

  function jumpTo(target: number) {
    if (target > step) {
      // Only allow moving forward through valid steps.
      for (let s = step; s < target; s += 1) {
        const problem = stepProblem(s);
        if (problem) {
          setError(problem);
          return;
        }
      }
    }
    setError(null);
    if (target === 5) void computeQuote(5);
    else setStep(target);
  }

  async function locateSite() {
    const query = siteQuery.trim();
    if (query.length < 3) {
      setError("Enter a delivery address to locate (at least 3 characters)");
      return;
    }
    await run(async () => {
      const res = await api.geocode(query, defaultCityCode);
      if (!res.match) {
        setSite(null);
        setError("Could not locate that address — check the spelling or enter a manual distance at the delivery step.");
        return;
      }
      const pinned = {
        latitude: res.match.latitude,
        longitude: res.match.longitude,
        label: res.match.name,
        serviceArea: res.serviceArea?.area.name ?? null,
      };
      setSite(pinned);
      invalidateQuote();
    });
  }

  async function computeQuote(targetStep: number) {
    await run(async () => {
      const created = await api.createQuote(defaultCityCode);
      const updated = await api.updateQuote(created.id, {
        currentStep: 5,
        machineId,
        startAt: iso(startDate),
        endAt: iso(endDate),
        operatorSource,
        operatorProfileId: operatorSource === "CUSTOMER_PROVIDED" ? null : effectiveOperatorId,
        customerOperator: operatorSource === "CUSTOMER_PROVIDED" ? customerOperator : null,
        fuelMode: "DRY",
        includeLowbed,
        lowbedVehicleId: includeLowbed ? lowbedVehicleId || null : null,
        includePdi,
        // Site pinning drives the mobilisation distance + distance zone; a manual
        // distance overrides the provider estimate.
        siteAddress: siteQuery.trim() || (site?.label ?? null),
        siteLatitude: site?.latitude ?? null,
        siteLongitude: site?.longitude ?? null,
        manualDistanceKm: manualDistanceKm.trim() ? Number(manualDistanceKm) : null,
      });
      setQuote(updated);
      setQuoteStale(false);
      setBooking(null);
      setIntentId(null);
      setStep(targetStep);
      if (targetStep === 5) api.track("final_price_viewed", { totalMinor: updated.pricing?.customerTotalMinor ?? null });
    });
  }

  async function reserve() {
    if (!quote) return;
    await run(async () => {
      await api.createHold(quote.id);
      setQuote(await api.getQuote(quote.id));
      api.track("quote_requested", { quoteId: quote.id });
    });
  }

  async function confirmBooking() {
    if (!quote) return;
    await run(async () => {
      setBooking(await api.createBooking(quote.id));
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
      setBooking(await api.getBooking(booking.id));
    });
  }

  const operatorSummary = (() => {
    if (operatorSource === "OWNER_MANDATED")
      return ownerOperator ? `${ownerOperator.fullName} · included` : "Not chosen";
    if (operatorSource === "PLATFORM")
      return selectedOperator
        ? `${selectedOperator.fullName}${selectedOperator.dailyRateMinor ? ` · ${naira(selectedOperator.dailyRateMinor)}/day` : ""}`
        : "Not chosen";
    return customerOperator.fullName ? `${customerOperator.fullName} · your operator` : "Not chosen";
  })();

  const estimatedTotal = quote && !quoteStale ? quote.pricing?.customerTotalMinor ?? null : null;

  if (loading) {
    return <RoleCommandShell><p className="muted">Loading your order…</p></RoleCommandShell>;
  }

  const currentMeta = STEPS[step - 1];

  // Derive visual step states from the existing order-builder logic. This does
  // NOT invent a new state machine — it maps the existing stepProblem() result
  // and current step position to presentation-only states.
  const mobilisationSteps: MobilisationStep[] = STEPS.map((s) => {
    let state: StepState = "upcoming";
    if (step > s.n) {
      state = "completed";
    } else if (step === s.n) {
      const problem = stepProblem(s.n);
      if (problem) {
        state = s.n === 5 && quote?.issues.length ? "error" : "missing";
      } else {
        state = "current";
      }
    }
    return { n: s.n, short: s.short, title: s.title, state };
  });

  return (
    <RoleCommandShell>
      <div className="brand">
        <h1>Build your equipment package</h1>
        <span>machine → operator → inspection → delivery → final price</span>
      </div>

      <PlatformDisclaimer variant="booking" />

      <p className="muted">
        <Link href="/dashboard">← Dashboard</Link> · <Link href="/directory">Browse the directory</Link>
      </p>

      <MobilisationStepper
        steps={mobilisationSteps}
        onNavigate={jumpTo}
        busy={busy}
      />

      {draftResumed ? (
        <div className="devcode">We restored your saved order — you&apos;re continuing where you left off.</div>
      ) : null}
      {error ? <div className="card"><div className="error">{error}</div></div> : null}

      <div className="builder">
        <div className="builder-main">
          {step === 1 ? (
            <div className="card">
              <span className="eyebrow">Step 1 of 5</span>
              <h2>Choose your machine</h2>
              <p className="muted">The machine is the foundation of your package. Availability is confirmed when you request the order.</p>

              {machines.length === 0 ? (
                <p className="hint">No machines are listed yet.</p>
              ) : (
                <div className="grid">
                  {machines.map((m) => (
                    <div
                      key={m.id}
                      className={`machine-card ${machineId === m.id ? "selected" : ""}`}
                      onClick={() => selectMachine(m.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => { if (e.key === "Enter") { selectMachine(m.id); } }}
                    >
                      <div className="machine-media" aria-hidden>
  <img 
    src="https://images.unsplash.com/photo-1541596107154-6386b1a1b7d9?w=144&h=144&fit=crop&crop=center" 
    alt={m.title}
    style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '8px' }}
  />
</div>
                      <div className="machine-body">
                        <div className="item-head">
                          <strong>{m.title}</strong>
                          <StatusBadge status={m.status} category="machine" />
                        </div>
                        <p className="hint" style={{ marginTop: 4 }}>
                          {m.category.name} · {m.class.name} · supplied by {m.supplier.displayName}
                        </p>
                        <div className="row" style={{ borderBottom: "none", paddingBottom: 0 }}>
                          <span className="k">Daily rate</span>
                          <span>
                            {naira(m.rate?.dailyRateMinor)}/day · min {m.minRentalDays}d
                          </span>
                        </div>
                        <div className="row" style={{ borderBottom: "none", paddingTop: 2 }}>
                          <span className="k">Operator</span>
                          <span>
                            {m.operatorLockRule === "OWNER_MANDATED"
                              ? "Owner's operator required"
                              : m.operatorLockRule === "PLATFORM_REQUIRED"
                                ? "Platform operator required"
                                : m.ownerOperator
                                  ? "Owner's operator available"
                                  : "Your choice of operator"}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="field-row" style={{ marginTop: 14 }}>
                <div>
                  <label htmlFor="start">Start date</label>
                  <input id="start" type="date" value={startDate} onChange={(e) => { setStartDate(e.target.value); invalidateQuote(); }} />
                </div>
                <div>
                  <label htmlFor="end">End date</label>
                  <input id="end" type="date" value={endDate} onChange={(e) => { setEndDate(e.target.value); invalidateQuote(); }} />
                </div>
              </div>
              <p className="hint">{days} day{days === 1 ? "" : "s"} on hire{selected?.minRentalDays ? ` · minimum ${selected.minRentalDays}` : ""}.</p>

              <label htmlFor="site">Project / site location</label>
              <div className="field-row">
                <div>
                  <input
                    id="site"
                    value={siteQuery}
                    onChange={(e) => setSiteQuery(e.target.value)}
                    placeholder="e.g. Idu Industrial District, Abuja"
                  />
                </div>
                <div style={{ alignSelf: "flex-end" }}>
                  <button type="button" onClick={locateSite} disabled={busy}>
                    {busy ? "Working…" : "Locate"}
                  </button>
                </div>
              </div>
              <p className="hint">
                {site
                  ? `Pinned ${site.label}${site.serviceArea ? ` · service area: ${site.serviceArea}` : ""}.`
                  : "Pin your worksite so mobilisation distance can be calculated."}
              </p>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="card">
              <span className="eyebrow">Step 2 of 5</span>
              <h2>Choose your operator</h2>
              <p className="muted">Pick the professional who will run the machine, or bring your own.</p>

              <label htmlFor="operator">Who operates the machine?</label>
              <select
                id="operator"
                value={operatorSource}
                onChange={(e) => { setOperatorSource(e.target.value as OperatorSource); invalidateQuote(); }}
              >
                {sources.map((s) => (
                  <option key={s} value={s}>{SOURCE_LABEL[s]}</option>
                ))}
              </select>

              {operatorSource === "OWNER_MANDATED" ? (
                <p className="hint">
                  {ownerOperator
                    ? `This machine is served by its owner's operator: ${ownerOperator.fullName}. No separate operator fee.`
                    : "This machine has no bundled operator — choose another option."}
                </p>
              ) : null}

              {operatorSource === "PLATFORM" ? (
                operators.length === 0 ? (
                  <p className="hint">No verified operators are listed yet.</p>
                ) : (
                  <>
                    <p className="hint" style={{ marginTop: 12 }}>
                      Every operator below has cleared document checks. Compare a few, then pick who runs your machine.
                    </p>
                    <div className="grid" style={{ marginTop: 12 }}>
                      {operators.map((o) => (
                        <OperatorCard
                          key={o.id}
                          operator={o}
                          selected={effectiveOperatorId === o.id}
                          compareSelected={compareIds.includes(o.id)}
                          onSelect={() => selectOperator(o.id)}
                          onToggleCompare={() => toggleCompare(o.id)}
                        />
                      ))}
                    </div>

                    {compareOperators.length >= 2 ? (
                      <div className="compare-table-wrap">
                        <table className="compare-table">
                          <thead>
                            <tr>
                              <th>Compare</th>
                              {compareOperators.map((o) => <th key={o.id}>{o.fullName}</th>)}
                            </tr>
                          </thead>
                          <tbody>
                            <tr>
                              <th>Daily rate</th>
                              {compareOperators.map((o) => <td key={o.id}>{naira(o.dailyRateMinor)}/day</td>)}
                            </tr>
                            <tr>
                              <th>Experience</th>
                              {compareOperators.map((o) => <td key={o.id}>{o.yearsExperience ? `${o.yearsExperience} yrs` : "—"}</td>)}
                            </tr>
                            <tr>
                              <th>Rating</th>
                              {compareOperators.map((o) => (
                                <td key={o.id}>{o.rating !== null ? `★ ${o.rating.toFixed(1)} (${o.reviewCount})` : o.ratingLabel ?? "Not yet rated"}</td>
                              ))}
                            </tr>
                            <tr>
                              <th>Availability</th>
                              {compareOperators.map((o) => <td key={o.id}>{o.availabilityStatus}</td>)}
                            </tr>
                            <tr>
                              <th>Service area</th>
                              {compareOperators.map((o) => (
                                <td key={o.id}>{o.serviceAreas.map((s) => s.name).join(", ") || "—"}</td>
                              ))}
                            </tr>
                            <tr>
                              <th>Competencies</th>
                              {compareOperators.map((o) => (
                                <td key={o.id}>{o.competencies.map((c) => c.name).join(", ") || "—"}</td>
                              ))}
                            </tr>
                            <tr>
                              <th />
                              {compareOperators.map((o) => (
                                <td key={o.id}>
                                  <button type="button" className="btn sm" onClick={() => selectOperator(o.id)}>
                                    Select
                                  </button>
                                </td>
                              ))}
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                  </>
                )
              ) : null}

              {operatorSource === "CUSTOMER_PROVIDED" ? (
                <div className="field-row" style={{ marginTop: 12 }}>
                  <div>
                    <label htmlFor="co-name">Operator full name</label>
                    <input
                      id="co-name"
                      value={customerOperator.fullName}
                      onChange={(e) => { setCustomerOperator({ ...customerOperator, fullName: e.target.value }); invalidateQuote(); }}
                    />
                  </div>
                  <div>
                    <label htmlFor="co-phone">Operator phone</label>
                    <input
                      id="co-phone"
                      value={customerOperator.phone}
                      onChange={(e) => { setCustomerOperator({ ...customerOperator, phone: e.target.value }); invalidateQuote(); }}
                      placeholder="+234…"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {step === 3 ? (
            <div className="card">
              <span className="eyebrow">Step 3 of 5</span>
              <h2>Add inspection</h2>
              <p className="muted">
                A pre-delivery inspection (PDI) is an independent check of the machine before it is
                mobilised. It protects you from inheriting someone else&apos;s fault.
              </p>

              <ul className="checklist">
                <li><span>Hydraulics, engine, undercarriage and safety systems checked</span><span className="done">by a technician</span></li>
                <li><span>A timestamped inspection report with photo evidence</span><span className="done">to you</span></li>
                <li><span>If the machine fails, it is not dispatched to you</span><span className="done">protected</span></li>
                <li><span>Inspection happens before the lowbed leaves the yard</span><span className="done">sequenced</span></li>
              </ul>

              <label htmlFor="pdi-toggle" className="inline" style={{ gap: 8, marginTop: 14 }}>
                <input
                  id="pdi-toggle"
                  type="checkbox"
                  style={{ width: "auto" }}
                  checked={includePdi}
                  onChange={(e) => { setIncludePdi(e.target.checked); invalidateQuote(); api.track("pdi_selected", { includePdi: e.target.checked }); }}
                />
                <span>Add pre-delivery inspection (PDI) — {naira("3500000")}</span>
              </label>
              <p className="hint">
                Recommended for most jobs. Some machines or pilot policies require PDI — if so, we
                will flag it before you can confirm dispatch.
              </p>
            </div>
          ) : null}

          {step === 4 ? (
            <div className="card">
              <PlatformDisclaimer variant="dispatch" />

              <span className="eyebrow">Step 4 of 5</span>
              <h2>Arrange delivery</h2>
              <p className="muted">
                Mobilisation moves the machine from its yard to your site. It is part of your order,
                not a hidden back-office cost.
              </p>

              <div className="journey">
                <span className="journey-node">Yard</span>
                <span className="journey-arrow">→</span>
                <span className="journey-node">Lowbed</span>
                <span className="journey-arrow">→</span>
                <span className="journey-node">Project site</span>
                <span className="journey-arrow">→</span>
                <span className="journey-node">Handover</span>
              </div>

              <label htmlFor="lowbed-toggle" className="inline" style={{ gap: 8, marginTop: 14 }}>
                <input
                  id="lowbed-toggle"
                  type="checkbox"
                  style={{ width: "auto" }}
                  checked={includeLowbed}
                  onChange={(e) => { setIncludeLowbed(e.target.checked); invalidateQuote(); api.track("delivery_selected", { includeLowbed: e.target.checked }); }}
                />
                <span>Add lowbed mobilisation</span>
              </label>

              {includeLowbed ? (
                lowbeds.length === 0 ? (
                  <p className="hint">No verified flatbeds are listed yet.</p>
                ) : (
                  <>
                    <label htmlFor="lowbed">Flatbed truck</label>
                    <select id="lowbed" value={lowbedVehicleId} onChange={(e) => { setLowbedVehicleId(e.target.value); invalidateQuote(); }}>
                      {lowbeds.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.plateNumber} — {l.payloadTons}t ({l.supplier}) · {naira(l.baseMinor)} base
                        </option>
                      ))}
                    </select>
                    <p className="hint">
                      Includes loading, haulage and positioning. Charge depends on distance and
                      payload; the exact figure is confirmed on your quote.
                    </p>
                  </>
                )
              ) : null}

              <label htmlFor="manual-distance" style={{ marginTop: 14 }}>Distance override (km, optional)</label>
              <input
                id="manual-distance"
                type="number"
                min="1"
                step="0.1"
                value={manualDistanceKm}
                onChange={(e) => { setManualDistanceKm(e.target.value); invalidateQuote(); }}
                placeholder="Leave blank to use our distance estimate"
              />
              <p className="hint">
                {site ? "Your site is pinned — we estimate the mobilisation corridor automatically." : "Pin your site in step 1 for an automatic estimate."}
              </p>
            </div>
          ) : null}

          {step === 5 ? (
            <div className="card">
              <PlatformDisclaimer variant="payment" />

              <span className="eyebrow">Step 5 of 5</span>
              <h2>Review your final price</h2>

              {isPresentationMode ? (
                <PresentationNotice title="Demo payment — no money will be charged">
                  This is a simulated payment screen. It can demonstrate payment ready, processing,
                  confirmed (for demonstration) and failed (for demonstration). No card is charged and
                  no payout is released. Prices shown are illustrative, not a live booking.
                </PresentationNotice>
              ) : null}

              {quote && quote.issues.length > 0 ? (
                <div className="error">{quote.issues.join("; ")}</div>
              ) : null}

              {quoteStale ? (
                <div className="devcode">Your order changed since this price was calculated. Recompute to refresh.</div>
              ) : null}

              {quote?.pricing ? (
                <>
                  {quote.pricing.lines.map((l) => (
                    <div className="row" key={l.code}>
                      <span className="k">{l.label}{l.quantity > 1 ? ` × ${l.quantity}` : ""}</span>
                      <span>{naira(l.amountMinor)}</span>
                    </div>
                  ))}
                  <div className="row"><span className="k">Subtotal</span><span>{naira(quote.pricing.subtotalMinor)}</span></div>
                  <div className="row"><span className="k">Service fee</span><span>{naira(quote.pricing.customerFeeMinor)}</span></div>
                  <div className="row"><span className="k"><b>Total customer price</b></span><span><b>{naira(quote.pricing.customerTotalMinor)}</b></span></div>
                  <div className="row"><span className="k">Refundable deposit (held)</span><span>{naira(quote.pricing.depositMinor)}</span></div>
                  {quote.configuration.distanceKm ? (
                    <div className="row">
                      <span className="k">Mobilisation distance</span>
                      <span>
                        {quote.configuration.distanceKm} km
                        {quote.configuration.distanceSource === "MANUAL" ? " (manual)" : ""}
                      </span>
                    </div>
                  ) : null}
                  <p className="hint">
                    Prices are provisional until every party confirms. Availability is not final yet —
                    requesting confirmation places a short hold on the machine.
                  </p>

                  {quoteStale ? (
                    <button onClick={() => computeQuote(5)} disabled={busy}>
                      {busy ? "Working…" : "Recompute price"}
                    </button>
                  ) : !quote.hold ? (
                    <button onClick={reserve} disabled={busy || quote.issues.length > 0}>
                      {busy ? "Working…" : "Request confirmation (hold the machine)"}
                    </button>
                  ) : (
                    <>
                      <div className="devcode">
                        Held until {new Date(quote.hold.expiresAt).toLocaleTimeString()}. Availability
                        is confirmed while the hold is active.
                      </div>
                      {!booking ? (
                        <button onClick={confirmBooking} disabled={busy}>
                          {busy ? "Working…" : "Confirm order with suppliers"}
                        </button>
                      ) : null}
                    </>
                  )}
                </>
              ) : (
                <p className="muted">Pricing unavailable — resolve the issues above before continuing.</p>
              )}

              {booking ? (
                <div className="item" style={{ marginTop: 16 }}>
                  <h3 style={{ marginTop: 0 }}>Order {booking.reference}</h3>
                  <div className="row"><span className="k">Status</span><StatusBadge status={booking.status} category="booking" /></div>
                  <div className="row"><span className="k">Total</span><span>{naira(booking.totals.customerTotalMinor)}</span></div>
                  <div className="row">
                    <span className="k">Window</span>
                    <span>{new Date(booking.startAt).toLocaleDateString()} → {new Date(booking.endAt).toLocaleDateString()}</span>
                  </div>
                  {booking.participants.map((p) => (
                    <div className="row" key={p.id}>
                      <span className="k">{p.partyType} · {p.displayName}</span>
                      <StatusBadge status={p.status} category="participant" />
                    </div>
                  ))}
                  {booking.status === "AWAITING_PAYMENT" ? (
                    <>
                      <button onClick={payNow} disabled={busy || !!intentId}>
                        {busy ? "Working…" : intentId ? "Payment started" : "Pay deposit (escrow)"}
                      </button>
                      {intentId ? (
                        <button onClick={verifyPayment} disabled={busy}>
                          {busy ? "Working…" : "I've paid — verify"}
                        </button>
                      ) : null}
                    </>
                  ) : null}
                  {booking.status === "PAID" || booking.invoices.length > 0 ? (
                    <div className="devcode">Paid into escrow. {booking.invoices[0] ? `Invoice ${booking.invoices[0].number}.` : ""}</div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="card">
            <div className="inline" style={{ justifyContent: "space-between" }}>
              <button className="ghost" style={{ width: "auto" }} onClick={goBack} disabled={busy || step === 1}>
                ← Back
              </button>
              {step < 5 ? (
                <button style={{ width: "auto" }} onClick={goNext} disabled={busy}>
                  {busy ? "Working…" : `Continue to ${STEPS[step].short}`}
                </button>
              ) : null}
            </div>
          </div>
        </div>

        <PersistentOrderSummary
          currentStep={step}
          stepLabel={currentMeta.short}
          machine={selected?.title ?? null}
          hireWindow={`${formatDate(startDate)} → ${formatDate(endDate)}`}
          operator={operatorSummary}
          pdiAdded={includePdi}
          delivery={includeLowbed ? (selectedLowbed ? `${selectedLowbed.plateNumber} (${selectedLowbed.payloadTons}t)` : "Lowbed added") : null}
          site={site ? site.label : siteQuery || null}
          quote={quote}
          stale={quoteStale}
          savedAt={savedAt}
        />
      </div>
      <p className="hint" style={{ marginTop: 12 }}><Link href="/dashboard">Save &amp; leave</Link></p>
    </RoleCommandShell>
  );
}
