#!/usr/bin/env node
/**
 * Post-deployment smoke suite (P0).
 *
 * Runs a handful of cheap, read-only probes against a deployed API to confirm it
 * is alive, every dependency reports up, and the security posture is intact
 * (a protected admin surface refuses an anonymous caller). It deliberately does
 * not mutate data, so it is safe to run after every release.
 *
 * Usage:
 *   SMOKE_BASE_URL=https://api.example.com node scripts/smoke.mjs
 *   pnpm smoke                       # defaults to http://localhost:4000
 *
 * Exit code 0 = all probes passed; 1 = at least one failed.
 */

const base = (process.env.SMOKE_BASE_URL ?? "http://localhost:4000").replace(/\/$/, "");

/** @type {{name: string, ok: boolean, detail: string}[]} */
const results = [];

async function probe(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail });
  } catch (err) {
    results.push({ name, ok: false, detail: err instanceof Error ? err.message : String(err) });
  }
}

async function getJson(path, expectStatus) {
  const res = await fetch(`${base}${path}`);
  if (res.status !== expectStatus) {
    throw new Error(`expected ${expectStatus}, got ${res.status}`);
  }
  return res.json().catch(() => ({}));
}

await probe("liveness  GET /health", async () => {
  const body = await getJson("/health", 200);
  if (body.status !== "ok") throw new Error(`status=${body.status}`);
  return `ok (appEnv=${body.appEnv})`;
});

await probe("readiness GET /health/ready", async () => {
  const body = await getJson("/health/ready", 200);
  const down = Object.entries(body.components ?? {})
    .filter(([, c]) => c.status === "down")
    .map(([k]) => k);
  if (down.length > 0) throw new Error(`components down: ${down.join(", ")}`);
  const names = Object.keys(body.components ?? {}).sort().join(", ");
  return `ready (${names})`;
});

await probe("root      GET /", async () => {
  const body = await getJson("/", 200);
  if (!body.service) throw new Error("no service field");
  return body.service;
});

await probe("security  GET /v1/admin/overview (anonymous)", async () => {
  const res = await fetch(`${base}/v1/admin/overview`);
  if (res.status !== 401) throw new Error(`expected 401 for anonymous caller, got ${res.status}`);
  return "401 as expected";
});

await probe("catalogue GET /v1/locations/cities", async () => {
  const res = await fetch(`${base}/v1/locations/cities`);
  if (!res.ok) throw new Error(`expected 2xx, got ${res.status}`);
  return `2xx`;
});

const failed = results.filter((r) => !r.ok);
for (const r of results) {
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}  —  ${r.detail}`);
}
console.log(`\n${results.length - failed.length}/${results.length} probes passed against ${base}`);
process.exit(failed.length === 0 ? 0 : 1);
