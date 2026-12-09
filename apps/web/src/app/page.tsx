"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getAccessToken } from "@/lib/api";
import PlatformDisclaimer from "@/components/PlatformDisclaimer";

const HERO_IMG =
  "https://coresg-normal.trae.ai/api/ide/v1/tool_text_to_image?prompt=" +
  "Cinematic%20photo%20of%20a%20yellow%20hydraulic%20excavator%20and%20a%20lowbed%20trailer%20truck%20on%20a%20dusty%20construction%20site%20at%20golden%20hour%20in%20Abuja%20Nigeria,%20warm%20sunlight,%20modern%20city%20skyline%20in%20the%20distance,%20professional%20heavy%20machinery%20rental%20fleet,%20ultra%20detailed" +
  "&image_size=landscape_4_3";

const STEPS = [
  {
    title: "Configure",
    body: "Pick your machine, dates, operator, lowbed mobilisation and site. Five quick steps — no phone calls.",
  },
  {
    title: "Instant itemised quote",
    body: "See a transparent price with every line broken out and the exact rate rules that produced it.",
  },
  {
    title: "Reserve & confirm",
    body: "We hold the machine while the supplier, operator and technician ping-confirm. Nobody is left guessing.",
  },
  {
    title: "Mobilise & inspect",
    body: "Pre-delivery inspection, then lowbed dispatch with live milestones from yard release to on-site arrival.",
  },
  {
    title: "Operate & settle",
    body: "Daily check-ins, breakdown pauses and one escrow ledger. Payouts release only after verified delivery.",
  },
];

const FEATURES = [
  {
    ico: "🧭",
    title: "One orchestration engine",
    body: "Availability, operators, lowbed logistics, inspection and confirmation coordinated in one place — not a listings directory.",
  },
  {
    ico: "🔒",
    title: "Escrowed payments",
    body: "Funds are held in a ledger and released to suppliers only after verified delivery. Refunds and payouts are auditable to the kobo.",
  },
  {
    ico: "🪪",
    title: "Verified supply",
    body: "Every supplier, operator, lowbed and technician clears document checks before they can be booked.",
  },
  {
    ico: "📸",
    title: "Evidence & audit",
    body: "PDI reports, dispatch milestones, daily meter readings and breakdown logs — captured, timestamped and dispute-ready.",
  },
];

const AREAS = [
  "Idu Industrial District",
  "Karmo",
  "Gudu",
  "Kugbo",
  "Airport Road",
  "Lugbe",
  "Sabon Lugbe",
  "Kubwa",
  "Kuje",
  "Bwari",
  "Gwagwalada",
];

const MINING_CAPABILITIES = [
  {
    ico: "⛏️",
    title: "Mining & quarry equipment",
    body: "Excavators, loaders, graders, dump trucks, drill rigs, crushers, bowsers and generators — classified and filtered for mine and quarry work.",
  },
  {
    ico: "🧑‍🏭",
    title: "Vetted operators & crew",
    body: "Match operators on equipment, mining experience, induction status and remote-site availability — with the reason each one is eligible.",
  },
  {
    ico: "🪪",
    title: "Site compliance & induction",
    body: "Induction, safety, medical, PPE and permit requirements captured as structured, verifiable records with expiry tracking.",
  },
  {
    ico: "📸",
    title: "PDI & inspection evidence",
    body: "Configurable pre-delivery checklists with photo evidence and approval. Nothing dispatches to a mine site until the inspection clears.",
  },
  {
    ico: "🚚",
    title: "Lowbed & remote-site mobilisation",
    body: "Mobilisation and demobilisation legs, capacity checks, access constraints and remote-site surcharges — all itemised on the quote.",
  },
  {
    ico: "📈",
    title: "Shifts, production & reporting",
    body: "Shift logs, check-ins, production with explicit units, downtime and utilisation — recorded on the platform, never only in WhatsApp.",
  },
];

export default function HomePage() {
  const [authed, setAuthed] = useState(false);

  useEffect(() => {
    setAuthed(!!getAccessToken());
  }, []);

  return (
    <main className="site">
      <nav className="nav">
        <div className="brand">
          <h1>Groundline</h1>
          <span>mobilisation, connected</span>
        </div>
        <div className="nav-links">
          <a href="#how">How it works</a>
          <a href="#mining">Mining</a>
          <a href="#pricing">Pricing</a>
          <Link href="/directory">Directory</Link>
          <a href="#partners">Partners</a>
          <a href="#coverage">Coverage</a>
          {authed ? (
            <Link href="/dashboard" className="btn sm">Go to console</Link>
          ) : (
            <>
              <Link href="/login" className="btn ghost sm">Sign in</Link>
              <Link href="/signup" className="btn sm">Create account</Link>
            </>
          )}
        </div>
      </nav>

      <section className="hero">
        <div>
          <span className="eyebrow">Abuja FCT &amp; corridors</span>
          <h1>Heavy machinery, on site and on time.</h1>
          <p className="lede">
            <strong>From machine to mobilisation.</strong> We don&apos;t just list excavators and
            loaders. We orchestrate the whole job — machine availability, certified operators, lowbed
            mobilisation, pre-delivery inspection and confirmation — with one transparent price and
            escrowed payment.
          </p>
          <div className="cta-row">
            <Link href="/book" className="btn">
              Build your equipment package
            </Link>
            {authed ? (
              <Link href="/dashboard" className="btn ghost">Open the console</Link>
            ) : (
              <>
                <Link href="/signup" className="btn ghost">Create an account</Link>
                <Link href="/login" className="btn ghost">Sign in</Link>
              </>
            )}
          </div>
          <div className="trust">
            <span className="chip">Verified suppliers</span>
            <span className="chip">PDI inspected</span>
            <span className="chip">Escrowed payments</span>
            <span className="chip">Operator included</span>
            <span className="chip">Lowbed mobilisation</span>
          </div>
        </div>
        <div className="hero-media">
          <img src={HERO_IMG} alt="Excavator and lowbed truck on an Abuja construction site" />
          <div className="badge">
            <strong>One booking.</strong> Machine, operator, lowbed, inspection and settlement — coordinated end to end.
          </div>
        </div>
      </section>

      <section className="section">
        <span className="eyebrow">Why teams book here</span>
        <h2 className="heading">Built for jobs that can&apos;t slip</h2>
        <p className="sub">
          Contractors, developers and suppliers use the platform to move heavy equipment across the
          FCT without the guesswork, the phone tag or the surprise invoices.
        </p>
        <div className="grid cols-4">
          {FEATURES.map((f) => (
            <div className="feature" key={f.title}>
              <span className="ico" aria-hidden>{f.ico}</span>
              <h3>{f.title}</h3>
              <p>{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section mining-band" id="mining">
        <span className="eyebrow">Mining &amp; quarry mobilisation</span>
        <h2 className="heading">Mining equipment and site mobilisation</h2>
        <p className="sub">
          Source verified heavy equipment, capable operators, inspection and lowbed mobilisation for
          demanding mine and quarry sites. Build the complete requirement in one request and keep
          project operations, shifts, breakdowns and completion records in one place.
        </p>
        <div className="grid cols-3">
          {MINING_CAPABILITIES.map((c) => (
            <div className="feature" key={c.title}>
              <span className="ico" aria-hidden>{c.ico}</span>
              <h3>{c.title}</h3>
              <p>{c.body}</p>
            </div>
          ))}
        </div>
        <div className="cta-row" style={{ marginTop: 20 }}>
          <Link href="/mining/request" className="btn">
            Plan a mining mobilisation
          </Link>
          <Link href="/mining" className="btn ghost">
            Open the mining console
          </Link>
        </div>
        <p className="hint">
          Already have a construction order? <Link href="/book">Build your equipment package</Link>{" "}
          works exactly as before — mining is a separate, optional path.
        </p>
      </section>

      <section className="section" id="how">
        <span className="eyebrow">How it works</span>
        <h2 className="heading">From request to settlement in five steps</h2>
        <p className="sub">
          Every booking follows the same disciplined path, so a chef, a contractor and a finance
          officer all see the same truth.
        </p>
        <div className="steps">
          {STEPS.map((s, i) => (
            <div className="step" key={s.title}>
              <span className="num">{i + 1}</span>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section" id="pricing">
        <span className="eyebrow">Pricing</span>
        <h2 className="heading">Clear rates, itemised to the kobo</h2>
        <p className="sub">
          Rates below are indicative for the Abuja pilot and are always confirmed on your
          itemised quote before you commit. No hidden charges — ever.
        </p>
        <div className="grid cols-4">
          <div className="price-card featured">
            <span className="tag">Excavator · CAT 320 class</span>
            <span className="amount">₦350,000</span>
            <span className="unit">per day · min. 3 days</span>
            <ul>
              <li>20-tonne hydraulic excavator</li>
              <li>₦2,100,000 per week</li>
              <li>₦8,000,000 per month</li>
            </ul>
          </div>
          <div className="price-card">
            <span className="tag">Wheel loader</span>
            <span className="amount">₦220,000</span>
            <span className="unit">per day · min. 2 days</span>
            <ul>
              <li>Site clearing &amp; material handling</li>
              <li>Dry-lease or with operator</li>
              <li>PDI included on request</li>
            </ul>
          </div>
          <div className="price-card">
            <span className="tag">Certified operator</span>
            <span className="amount">₦30,000</span>
            <span className="unit">per day</span>
            <ul>
              <li>Vetted, class-matched operators</li>
              <li>Owner-mandated or on request</li>
              <li>Daily check-ins &amp; hour-meter logs</li>
            </ul>
          </div>
          <div className="price-card">
            <span className="tag">Lowbed mobilisation</span>
            <span className="amount">₦500,000</span>
            <span className="unit">round trip · from</span>
            <ul>
              <li>+ ₦5,000 per tonne hauled</li>
              <li>Yard release → on-site milestones</li>
              <li>Return leg tracked &amp; evidenced</li>
            </ul>
          </div>
        </div>

        <div className="grid cols-2" style={{ marginTop: 16 }}>
          <div className="price-card">
            <span className="tag">Every quote can include</span>
            <ul style={{ paddingLeft: 18 }}>
              <li>Pre-delivery inspection (PDI) — ₦35,000 per machine</li>
              <li>Wet-lease fuel (marked up at the daily diesel reference)</li>
              <li>Standby / client-delay billing at 50% of the daily rate</li>
            </ul>
          </div>
          <div className="price-card">
            <span className="tag">Fair, disclosed terms</span>
            <ul style={{ paddingLeft: 18 }}>
              <li>Customer convenience fee: 4% of the rental subtotal</li>
              <li>Refundable security deposit: 30%, held in escrow</li>
              <li>Free cancellation up to 48 hours before start (20% after)</li>
              <li>Quotes valid 72 hours; machines held 45 min while parties confirm</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="section" id="coverage">
        <span className="eyebrow">Coverage</span>
        <h2 className="heading">Serving Abuja and its corridors</h2>
        <p className="sub">
          Pickup, mobilisation and return across the Federal Capital Territory — with new
          neighbourhoods and corridors added as configurable data, not code.
        </p>
        <div className="chips">
          {AREAS.map((a) => (
            <span className="chip" key={a}>{a}</span>
          ))}
        </div>
      </section>

      <section className="section" id="partners">
        <span className="eyebrow">Suppliers &amp; operators</span>
        <h2 className="heading">Supply the fleet, or operate it</h2>
        <p className="sub">
          Machine owners, lowbed providers and certified operators join the platform to win work.
          Build a professional profile, submit your credentials, and get paid through escrow.
        </p>
        <div className="grid cols-2">
          <div className="feature">
            <span className="ico" aria-hidden>🚜</span>
            <h3>List equipment / join as a supplier</h3>
            <p>
              Add your machines, attachments and mobilisation capacity. Verified suppliers can be
              booked and receive escrow-released payouts after delivery.
            </p>
            <div className="cta-row" style={{ marginTop: 16 }}>
              <Link href="/signup" className="btn">Join as a supplier</Link>
            </div>
          </div>
          <div className="feature">
            <span className="ico" aria-hidden>🧑‍🔧</span>
            <h3>Join as an operator</h3>
            <p>
              Create a professional profile with your machine competencies, experience, credentials
              and availability — and get matched to operating work on your terms.
            </p>
            <div className="cta-row" style={{ marginTop: 16 }}>
              <Link href="/signup" className="btn">Join as an operator</Link>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="band">
          <div>
            <h2>Ready to mobilise?</h2>
            <p>Configure a job in minutes and get an itemised, escrow-backed quote today.</p>
          </div>
          <div className="cta-row">
            <Link href="/book" className="btn">
              Build your equipment package
            </Link>
            {authed ? (
              <Link href="/dashboard" className="btn ghost">Open the console</Link>
            ) : (
              <>
                <Link href="/signup" className="btn ghost">Create an account</Link>
                <Link href="/login" className="btn ghost">Sign in</Link>
              </>
            )}
          </div>
        </div>
      </section>

      <footer className="site-footer">
        <span>© {new Date().getFullYear()} Groundline — heavy machinery mobilisation, connected.</span>
        <span className="inline">
          <Link href="/book">Build a package</Link>
          <Link href="/signup">Create an account</Link>
          <Link href="/login">Sign in</Link>
          <Link href="/directory">Directory</Link>
        </span>
        <span>Pilot coverage: Abuja FCT. Rates shown are indicative and confirmed on your quote.</span>
      <PlatformDisclaimer variant="platform" />
      </footer>
    </main>
  );
}
