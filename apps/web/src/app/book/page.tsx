"use client";

import { useEffect, useMemo, useState } from "react";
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

type OperatorSource = "PLATFORM" | "OWNER_MANDATED" | "CUSTOMER_PROVIDED";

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
  OWNER_MANDATED: "Owner's operator (included)",
  PLATFORM: "Platform operator from the directory",
  CUSTOMER_PROVIDED: "I provide my own operator",
};

export default function BookPage() {
  const router = useRouter();
  const [machines, setMachines] = useState<Machine[]>([]);
  const [cities, setCities] = useState<{ id: string; code: string; name: string }[]>([]);
  const [operators, setOperators] = useState<DirectoryOperator[]>([]);
  const [lowbeds, setLowbeds] = useState<DirectoryLowbed[]>([]);

  const [machineId, setMachineId] = useState("");
  const [startDate, setStartDate] = useState(addDays(new Date().toISOString().slice(0, 10), 3));
  const [endDate, setEndDate] = useState(addDays(new Date().toISOString().slice(0, 10), 5));

  const [operatorSource, setOperatorSource] = useState<OperatorSource>("OWNER_MANDATED");
  const [platformOperatorId, setPlatformOperatorId] = useState("");
  const [customerOperator, setCustomerOperator] = useState({ fullName: "", phone: "", licenceNumber: "" });

  const [siteQuery, setSiteQuery] = useState("");
  const [site, setSite] = useState<{
    latitude: number;
    longitude: number;
    label: string;
    serviceArea: string | null;
  } | null>(null);
  const [manualDistanceKm, setManualDistanceKm] = useState("");

  const [includeLowbed, setIncludeLowbed] = useState(false);
  const [lowbedVehicleId, setLowbedVehicleId] = useState("");
  const [includePdi, setIncludePdi] = useState(false);

  const [quote, setQuote] = useState<QuoteView | null>(null);
  const [booking, setBooking] = useState<BookingView | null>(null);
  const [intentId, setIntentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const selected = machines.find((m) => m.id === machineId);
  const sources = useMemo(() => allowedSources(selected), [selected]);
  const defaultCityCode = cities[0]?.code;

  useEffect(() => {
    if (!getAccessToken()) {
      router.replace("/login");
      return;
    }
    void (async () => {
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
        if (machinesRes.items.length > 0) setMachineId(machinesRes.items[0].id);
        if (opsRes.items[0]) setPlatformOperatorId(opsRes.items[0].id);
        if (lbsRes.items[0]) setLowbedVehicleId(lbsRes.items[0].id);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          clearTokens();
          router.replace("/login");
          return;
        }
        setError(e instanceof ApiError ? e.message : "Failed to load the configurator");
      } finally {
        setLoading(false);
      }
    })();
  }, [router]);

  // Keep the operator choice valid whenever the machine (and its lock rule) changes.
  useEffect(() => {
    if (sources.length === 0) return;
    if (!sources.includes(operatorSource)) setOperatorSource(sources[0]);
  }, [sources, operatorSource]);

  const ownerOperator = selected?.ownerOperator ?? null;
  const effectiveOperatorId =
    operatorSource === "OWNER_MANDATED"
      ? ownerOperator?.id ?? null
      : operatorSource === "PLATFORM"
        ? platformOperatorId || operators[0]?.id || null
        : null;

  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setError(null);
    setBusy(true);
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof ApiError ? `${e.message}${e.code ? ` (${e.code})` : ""}` : "Something went wrong");
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  function validate(): string | null {
    if (!selected) return "Choose a machine to get started";
    if (operatorSource === "PLATFORM" && !effectiveOperatorId) return "Pick a platform operator";
    if (operatorSource === "CUSTOMER_PROVIDED") {
      if (customerOperator.fullName.trim().length < 2) return "Enter your operator's full name";
      if (customerOperator.phone.trim().length < 7) return "Enter your operator's phone number";
    }
    if (includeLowbed && !lowbedVehicleId) return "Pick a flatbed truck for mobilisation";
    return null;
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
        setError("Could not locate that address — check the spelling or enter a manual distance below.");
        return;
      }
      setSite({
        latitude: res.match.latitude,
        longitude: res.match.longitude,
        label: res.match.name,
        serviceArea: res.serviceArea?.area.name ?? null,
      });
    });
  }

  async function getQuote() {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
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
        // Site pinning (Workstream E): coordinates drive the mobilisation distance
        // + distance zone; a manual distance overrides the provider estimate.
        siteAddress: siteQuery.trim() || (site?.label ?? null),
        siteLatitude: site?.latitude ?? null,
        siteLongitude: site?.longitude ?? null,
        manualDistanceKm: manualDistanceKm.trim() ? Number(manualDistanceKm) : null,
      });
      setQuote(updated);
      setBooking(null);
      setIntentId(null);
    });
  }

  async function reserve() {
    if (!quote) return;
    await run(async () => {
      await api.createHold(quote.id);
      setQuote(await api.getQuote(quote.id));
    });
  }

  async function confirmBooking() {
    if (!quote) return;
    await run(async () => {
      const created = await api.createBooking(quote.id);
      setBooking(created);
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

  if (loading) {
    return <main className="shell"><p className="muted">Loading…</p></main>;
  }

  return (
    <main className="shell">
      <div className="brand">
        <h1>Configure &amp; book</h1>
        <span>build your job step by step</span>
      </div>
      <p className="muted">
        <Link href="/dashboard">← Back to dashboard</Link> · <Link href="/directory">Browse the directory</Link>
      </p>

      {error ? <div className="card"><div className="error">{error}</div></div> : null}

      <div className="card">
        <h2>1 · Choose machine &amp; window</h2>
        <label htmlFor="machine">Machine</label>
        <select id="machine" value={machineId} onChange={(e) => setMachineId(e.target.value)}>
          {machines.map((m) => (
            <option key={m.id} value={m.id}>
              {m.title} — {naira(m.rate?.dailyRateMinor)}/day (min {m.minRentalDays}d)
            </option>
          ))}
        </select>
        {selected ? (
          <p className="hint">
            {selected.category.name} · {selected.class.name} · supplied by {selected.supplier.displayName}
          </p>
        ) : null}

        <div className="field-row">
          <div>
            <label htmlFor="start">Start date</label>
            <input id="start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div>
            <label htmlFor="end">End date</label>
            <input id="end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
        </div>
      </div>

      <div className="card">
        <h2>1b · Delivery site (optional)</h2>
        <p className="hint">
          Pin the worksite so mobilisation distance (and any distance-based flatbed pricing) can be computed.
        </p>
        <label htmlFor="site">Delivery address</label>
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
        {site ? (
          <p className="hint">
            Pinned {site.label} ({site.latitude.toFixed(5)}, {site.longitude.toFixed(5)})
            {site.serviceArea ? ` · service area: ${site.serviceArea}` : ""}.
          </p>
        ) : (
          <p className="hint">Not pinned yet — leave blank if mobilisation is not distance-priced.</p>
        )}

        <label htmlFor="manual-distance">Manual distance override (km)</label>
        <input
          id="manual-distance"
          type="number"
          min="1"
          step="0.1"
          value={manualDistanceKm}
          onChange={(e) => setManualDistanceKm(e.target.value)}
          placeholder="Leave blank to use the provider estimate"
        />
      </div>

      <div className="card">
        <h2>2 · Pick your operator</h2>
        <label htmlFor="operator">Who operates the machine?</label>
        <select
          id="operator"
          value={operatorSource}
          onChange={(e) => setOperatorSource(e.target.value as OperatorSource)}
        >
          {sources.map((s) => (
            <option key={s} value={s}>{SOURCE_LABEL[s]}</option>
          ))}
        </select>

        {operatorSource === "OWNER_MANDATED" ? (
          <p className="hint">
            {ownerOperator
              ? `This machine is served by its owner's operator: ${ownerOperator.fullName}.`
              : "This machine has no bundled operator — choose another option."}
          </p>
        ) : null}

        {operatorSource === "PLATFORM" ? (
          operators.length === 0 ? (
            <p className="hint">No verified operators are listed in the directory yet.</p>
          ) : (
            <>
              <label htmlFor="platform-op">Platform operator</label>
              <select id="platform-op" value={platformOperatorId} onChange={(e) => setPlatformOperatorId(e.target.value)}>
                {operators.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.fullName}
                    {o.supplier ? ` — ${o.supplier}` : ""} ({naira(o.dailyRateMinor)}/day)
                  </option>
                ))}
              </select>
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
                onChange={(e) => setCustomerOperator({ ...customerOperator, fullName: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="co-phone">Operator phone</label>
              <input
                id="co-phone"
                value={customerOperator.phone}
                onChange={(e) => setCustomerOperator({ ...customerOperator, phone: e.target.value })}
                placeholder="+234…"
              />
            </div>
          </div>
        ) : null}
      </div>

      <div className="card">
        <h2>3 · Mobilisation &amp; extras</h2>
        <label htmlFor="lowbed-toggle" className="inline" style={{ gap: 8 }}>
          <input
            id="lowbed-toggle"
            type="checkbox"
            style={{ width: "auto" }}
            checked={includeLowbed}
            onChange={(e) => setIncludeLowbed(e.target.checked)}
          />
          <span>Add flatbed (lowbed) mobilisation</span>
        </label>
        {includeLowbed ? (
          lowbeds.length === 0 ? (
            <p className="hint">No verified flatbeds are listed in the directory yet.</p>
          ) : (
            <>
              <label htmlFor="lowbed">Flatbed truck</label>
              <select id="lowbed" value={lowbedVehicleId} onChange={(e) => setLowbedVehicleId(e.target.value)}>
                {lowbeds.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.plateNumber} — {l.payloadTons}t ({l.supplier}) · {naira(l.baseMinor)} base
                  </option>
                ))}
              </select>
            </>
          )
        ) : null}

        <label htmlFor="pdi-toggle" className="inline" style={{ gap: 8, marginTop: 14 }}>
          <input
            id="pdi-toggle"
            type="checkbox"
            style={{ width: "auto" }}
            checked={includePdi}
            onChange={(e) => setIncludePdi(e.target.checked)}
          />
          <span>Add pre-delivery inspection (PDI)</span>
        </label>

        <button onClick={getQuote} disabled={busy || !machineId}>
          {busy ? "Working…" : quote ? "Recompute quote" : "Get itemised quote"}
        </button>
      </div>

      {quote ? (
        <div className="card">
          <h2>4 · Itemised quote</h2>
          {quote.issues.length > 0 ? (
            <div className="error">
              {quote.issues.map((i) => i.message).join("; ")}
            </div>
          ) : null}

          {quote.pricing ? (
            <>
              {quote.pricing.lines.map((l) => (
                <div className="row" key={l.code}>
                  <span className="k">{l.label}{l.quantity > 1 ? ` × ${l.quantity}` : ""}</span>
                  <span>{naira(l.amountMinor)}</span>
                </div>
              ))}
              <div className="row"><span className="k">Subtotal</span><span>{naira(quote.pricing.subtotalMinor)}</span></div>
              <div className="row"><span className="k">Convenience fee</span><span>{naira(quote.pricing.customerFeeMinor)}</span></div>
              <div className="row"><span className="k"><b>Total due</b></span><span><b>{naira(quote.pricing.customerTotalMinor)}</b></span></div>
              <div className="row"><span className="k">Security deposit (held)</span><span>{naira(quote.pricing.depositMinor)}</span></div>
              {quote.configuration.distanceKm ? (
                <div className="row">
                  <span className="k">Mobilisation distance</span>
                  <span>
                    {quote.configuration.distanceKm} km
                    {quote.configuration.distanceSource === "MANUAL" ? " (manual)" : ""}
                  </span>
                </div>
              ) : null}
              <p className="hint">Priced with policy version {quote.policyVersion ?? "—"}. No hidden charges.</p>

              {!quote.hold ? (
                <button onClick={reserve} disabled={busy || quote.issues.length > 0}>
                  {busy ? "Working…" : "Reserve machine (temporary hold)"}
                </button>
              ) : (
                <>
                  <div className="devcode">
                    Held until {new Date(quote.hold.expiresAt).toLocaleTimeString()}.
                  </div>
                  {!booking ? (
                    <button onClick={confirmBooking} disabled={busy}>
                      {busy ? "Working…" : "Request confirmation from suppliers"}
                    </button>
                  ) : null}
                </>
              )}
            </>
          ) : (
            <p className="muted">Pricing unavailable — resolve the issues above.</p>
          )}
        </div>
      ) : null}

      {booking ? (
        <div className="card">
          <h2>5 · Booking {booking.reference}</h2>
          <div className="row"><span className="k">Status</span><span>{booking.status}</span></div>
          <div className="row"><span className="k">Total</span><span>{naira(booking.totals.customerTotalMinor)}</span></div>
          <div className="row">
            <span className="k">Window</span>
            <span>{new Date(booking.startAt).toLocaleDateString()} → {new Date(booking.endAt).toLocaleDateString()}</span>
          </div>

          <h2 style={{ marginTop: 16 }}>Confirmations</h2>
          {booking.participants.map((p) => (
            <div className="row" key={p.id}>
              <span className="k">{p.partyType} · {p.displayName}</span>
              <span>{p.status}</span>
            </div>
          ))}

          {booking.status === "AWAITING_PAYMENT" ? (
            <>
              <button onClick={payNow} disabled={busy || !!intentId}>
                {busy ? "Working…" : intentId ? "Payment started" : "Pay now (escrow)"}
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
    </main>
  );
}
