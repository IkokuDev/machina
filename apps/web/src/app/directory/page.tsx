"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  api,
  ApiError,
  getAccessToken,
  type DirectoryLowbed,
  type DirectoryOperator,
} from "@/lib/api";

type City = { id: string; code: string; name: string };
type Category = { code: string; name: string; classes: { code: string; name: string }[] };

function naira(minor: string | null | undefined): string {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(
    Number(minor) / 100,
  );
}

export default function DirectoryPage() {
  const [authed, setAuthed] = useState(false);
  const [cities, setCities] = useState<City[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [operators, setOperators] = useState<DirectoryOperator[]>([]);
  const [lowbeds, setLowbeds] = useState<DirectoryLowbed[]>([]);
  const [cityCode, setCityCode] = useState("");
  const [classCode, setClassCode] = useState("");
  const [minPayload, setMinPayload] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setAuthed(!!getAccessToken());
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [c, cat] = await Promise.all([api.cities(), api.categories()]);
        setCities(c.items);
        setCategories(cat.items);
      } catch {
        // Reference data failure is non-fatal — filters simply stay empty.
      }
    })();
  }, []);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const [ops, lbs] = await Promise.all([
          api.directoryOperators({ cityCode: cityCode || undefined, classCode: classCode || undefined }),
          api.directoryLowbeds({
            cityCode: cityCode || undefined,
            minPayloadTons: minPayload ? Number(minPayload) : undefined,
          }),
        ]);
        setOperators(ops.items);
        setLowbeds(lbs.items);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "Failed to load the directory");
      } finally {
        setLoading(false);
      }
    })();
  }, [cityCode, classCode, minPayload]);

  const classOptions = useMemo(
    () => categories.flatMap((c) => c.classes.map((k) => ({ code: k.code, name: `${c.name} · ${k.name}` }))),
    [categories],
  );

  return (
    <main className="site">
      <nav className="nav">
        <div className="brand">
          <h1>Abuja Machinery</h1>
          <span>supply directory</span>
        </div>
        <div className="nav-links">
          <Link href="/">Home</Link>
          <Link href="/book" className="btn sm">
            Build a job
          </Link>
          <Link href={authed ? "/partners" : "/login"} className="btn ghost sm">
            {authed ? "List your supply" : "Sign in"}
          </Link>
        </div>
      </nav>

      <section className="section" style={{ paddingTop: 8 }}>
        <span className="eyebrow">Verified supply</span>
        <h2 className="heading">Build your perfect job, ingredient by ingredient</h2>
        <p className="sub">
          Every operator and flatbed below has cleared document checks. Pick the operator who knows your
          equipment and the lowbed that will move it — exactly like building a sandwich, but for heavy machinery
          in Abuja.
        </p>

        <div className="grid cols-3">
          <div>
            <label htmlFor="d-city">City</label>
            <select id="d-city" value={cityCode} onChange={(e) => setCityCode(e.target.value)}>
              <option value="">All cities</option>
              {cities.map((c) => (
                <option key={c.code} value={c.code}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="d-class">Machine class</label>
            <select id="d-class" value={classCode} onChange={(e) => setClassCode(e.target.value)}>
              <option value="">Any class</option>
              {classOptions.map((k) => (
                <option key={k.code} value={k.code}>{k.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="d-payload">Flatbed payload (min tonnes)</label>
            <input
              id="d-payload"
              type="number"
              value={minPayload}
              onChange={(e) => setMinPayload(e.target.value)}
              placeholder="e.g. 30"
            />
          </div>
        </div>
      </section>

      {error ? (
        <div className="card">
          <div className="error">{error}</div>
        </div>
      ) : null}

      <section className="section">
        <span className="eyebrow">Operators</span>
        <h2 className="heading">Certified machine operators ({operators.length})</h2>
        {loading ? (
          <p className="muted">Loading…</p>
        ) : operators.length === 0 ? (
          <p className="muted">No verified operators match your filters yet.</p>
        ) : (
          <div className="grid cols-3">
            {operators.map((o) => (
              <div className="feature" key={o.id}>
                <h3>{o.fullName}</h3>
                <p>{o.supplier ? `via ${o.supplier}` : "Independent operator"}</p>
                <div className="amount" style={{ fontSize: "1.1rem", fontWeight: 700, marginTop: 8 }}>
                  {naira(o.dailyRateMinor)} <span className="unit">/ day</span>
                </div>
                <div className="chips" style={{ marginTop: 12 }}>
                  {o.competencies.map((c) => (
                    <span className="chip" key={c.code}>{c.name}</span>
                  ))}
                  {o.serviceAreas.map((s) => (
                    <span className="chip" key={s.code}>{s.name}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <span className="eyebrow">Flatbed mobilisation</span>
        <h2 className="heading">Lowbed trucks ready to haul ({lowbeds.length})</h2>
        {loading ? (
          <p className="muted">Loading…</p>
        ) : lowbeds.length === 0 ? (
          <p className="muted">No verified flatbeds match your filters yet.</p>
        ) : (
          <div className="grid cols-3">
            {lowbeds.map((l) => (
              <div className="feature" key={l.id}>
                <h3>{l.plateNumber}</h3>
                <p>{l.supplier} · up to {l.payloadTons}t</p>
                <div className="amount" style={{ fontSize: "1.1rem", fontWeight: 700, marginTop: 8 }}>
                  {naira(l.baseMinor)} <span className="unit">base</span>
                </div>
                <div className="muted" style={{ marginTop: 6, fontSize: "0.82rem" }}>
                  {l.perTonMinor ? `+ ${naira(l.perTonMinor)} per tonne hauled` : "Flat rate mobilisation"}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <div className="band">
          <div>
            <h2>Found your match?</h2>
            <p>Take a machine, an operator and a flatbed through the configurator for an itemised quote.</p>
          </div>
          <div className="cta-row">
            <Link href="/book" className="btn">Build a job</Link>
            <Link href={authed ? "/partners" : "/login"} className="btn ghost">
              {authed ? "List your supply" : "Become a partner"}
            </Link>
          </div>
        </div>
      </section>

      <footer className="site-footer">
        <span>© {new Date().getFullYear()} Abuja Machinery — supply directory.</span>
        <span>Only verified, document-checked supply is listed.</span>
      </footer>
    </main>
  );
}
