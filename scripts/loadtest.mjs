#!/usr/bin/env node
/**
 * Dependency-free load / performance harness (Workstream L).
 *
 * Fires a fixed number of requests per scenario with bounded concurrency, then
 * reports p50/p95/p99 latency, throughput and error rate. It enforces the
 * per-endpoint-class ceilings in scripts/perf-targets.json and detects
 * regressions versus a previously recorded baseline (scripts/perf-baseline.json).
 *
 * Usage:
 *   pnpm loadtest                                   # measure + regression check (informational targets)
 *   LOAD_ENFORCE_TARGETS=1 pnpm loadtest            # strict: fail when a p95 target is breached
 *   pnpm perf:check                                 # alias of the strict run, for CI/scheduled gates
 *   LOAD_BASE_URL=https://api.example.com LOAD_TOKEN=$JWT pnpm loadtest
 *   pnpm loadtest:baseline                          # refresh the recorded baseline
 *
 * Exit code: 0 = within bounds (or skipped because the API is unreachable and
 * LOAD_REQUIRE is unset); 1 = a regression/error was detected (always) or a p95
 * target was breached (only when LOAD_ENFORCE_TARGETS=1), or the API is
 * unreachable while LOAD_REQUIRE=1.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const base = (process.env.LOAD_BASE_URL ?? "http://localhost:4000").replace(/\/+$/, "");
const token = process.env.LOAD_TOKEN ?? "";
const record = process.argv.includes("--record");
const strict = process.env.LOAD_REQUIRE === "1";
// Absolute per-class targets are a production contract; they are only expected to
// hold on a production-like host. Enforce them explicitly so an informational run
// on a constrained dev box still exits 0.
const enforceTargets = process.env.LOAD_ENFORCE_TARGETS === "1";

const config = JSON.parse(readFileSync(join(here, "perf-targets.json"), "utf8"));
const concurrency = Number(process.env.LOAD_CONCURRENCY ?? config.concurrency ?? 10);
const perScenario = Number(process.env.LOAD_REQUESTS ?? config.requestsPerScenario ?? 200);
const regressionFactor = Number(process.env.LOAD_REGRESSION_FACTOR ?? config.regressionFactor ?? 1.5);
const baselinePath = join(here, "perf-baseline.json");

function quantile(sorted, q) {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

async function fire(scenario) {
  const headers = {};
  if (scenario.auth === "bearer") headers.authorization = `Bearer ${token}`;
  const started = performance.now();
  const res = await fetch(`${base}${scenario.path}`, {
    method: scenario.method ?? "GET",
    headers,
  });
  await res.arrayBuffer(); // fully drain so the socket is reusable
  return { ms: performance.now() - started, status: res.status };
}

async function runScenario(scenario) {
  const latencies = [];
  let errors = 0;
  let next = 0;

  const worker = async () => {
    for (;;) {
      const index = next++;
      if (index >= perScenario) return;
      try {
        const { ms, status } = await fire(scenario);
        if (status >= 500) errors++;
        latencies.push(ms);
      } catch {
        errors++;
      }
    }
  };

  const started = performance.now();
  await Promise.all(Array.from({ length: Math.min(concurrency, perScenario) }, worker));
  const elapsedMs = performance.now() - started;

  latencies.sort((a, b) => a - b);
  return {
    name: scenario.name,
    targetP95: scenario.p95Ms ?? null,
    samples: latencies.length,
    errors,
    p50: quantile(latencies, 0.5),
    p95: quantile(latencies, 0.95),
    p99: quantile(latencies, 0.99),
    rps: elapsedMs > 0 ? (latencies.length / elapsedMs) * 1000 : 0,
  };
}

// --- Preflight: skip cleanly (or fail hard) when the API is not reachable -----
const reachable = await fetch(`${base}/health`)
  .then((r) => r.ok)
  .catch(() => false);

if (!reachable) {
  const message = `API not reachable at ${base}`;
  if (strict) {
    console.error(`FAIL  ${message} (LOAD_REQUIRE=1)`);
    process.exit(1);
  }
  console.log(`SKIP  ${message}. Set LOAD_BASE_URL (and LOAD_REQUIRE=1 to enforce) to run.`);
  process.exit(0);
}

const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : null;

const results = [];
for (const scenario of config.scenarios) {
  if (scenario.auth === "bearer" && token === "") {
    console.log(`SKIP  ${scenario.name}  —  needs LOAD_TOKEN`);
    continue;
  }
  results.push(await runScenario(scenario));
}

const pad = (s, n) => String(s).padEnd(n);
console.log(`\nbase=${base}  concurrency=${concurrency}  requests/scenario=${perScenario}\n`);
console.log(`${pad("scenario", 16)}${pad("p50", 9)}${pad("p95", 9)}${pad("p99", 9)}${pad("rps", 10)}${pad("errors", 8)}target`);
console.log("-".repeat(74));

let breached = false;
for (const r of results) {
  const targetFail = r.targetP95 !== null && r.p95 > r.targetP95;
  const baseP95 = baseline?.results?.[r.name]?.p95;
  const regressionFail = typeof baseP95 === "number" && r.p95 > baseP95 * regressionFactor;
  const errorFail = r.errors > 0;
  if (regressionFail || errorFail || (targetFail && enforceTargets)) breached = true;

  const flag = targetFail || regressionFail || errorFail ? "  <== FAIL" : "";
  console.log(
    `${pad(r.name, 16)}${pad(r.p50.toFixed(1), 9)}${pad(r.p95.toFixed(1), 9)}${pad(r.p99.toFixed(1), 9)}${pad(r.rps.toFixed(0), 10)}${pad(r.errors, 8)}${r.targetP95 ?? "-"}${flag}`,
  );
  if (targetFail) {
    console.log(
      `    p95 ${r.p95.toFixed(1)}ms exceeds target ${r.targetP95}ms${enforceTargets ? "" : " (informational: LOAD_ENFORCE_TARGETS is unset)"}`,
    );
  }
  if (regressionFail) console.log(`    p95 ${r.p95.toFixed(1)}ms regressed >${regressionFactor}x baseline ${baseP95.toFixed(1)}ms`);
  if (errorFail) console.log(`    ${r.errors} request(s) failed`);
}

if (record) {
  const payload = {
    generatedAt: new Date().toISOString(),
    base,
    concurrency,
    requestsPerScenario: perScenario,
    results: Object.fromEntries(
      results.map((r) => [r.name, { p50: r.p50, p95: r.p95, p99: r.p99, rps: r.rps }]),
    ),
  };
  writeFileSync(baselinePath, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(`\nBaseline written to ${baselinePath}`);
  process.exit(0);
}

console.log(`\n${breached ? "FAIL" : "PASS"}  —  ${results.length} scenario(s) measured`);
process.exit(breached ? 1 : 0);
