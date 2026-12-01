import test from "node:test";
import assert from "node:assert/strict";
import { MetricsRegistry } from "../../src/lib/metrics/registry.js";
import { histogramQuantile, ratePct } from "../../src/lib/metrics/index.js";
import { roleHasPermission } from "@abuja/shared";

test("counter accumulates per label set and renders the Prometheus counter format", () => {
  const registry = new MetricsRegistry();
  const counter = registry.counter("abuja_http_requests_total", "requests");
  counter.inc({ route: "/a", status: "200" });
  counter.inc({ route: "/a", status: "200" });
  counter.inc({ route: "/b", status: "500" });

  assert.equal(counter.get({ route: "/a", status: "200" }), 2);
  assert.equal(counter.total(), 3);

  const text = registry.render();
  assert.match(text, /# HELP abuja_http_requests_total requests/);
  assert.match(text, /# TYPE abuja_http_requests_total counter/);
  // Labels are sorted for a stable series key.
  assert.match(text, /abuja_http_requests_total\{route="\/a",status="200"\} 2/);
});

test("gauge can be set and moved without accumulating history", () => {
  const registry = new MetricsRegistry();
  const gauge = registry.gauge("abuja_queue_depth", "depth");
  gauge.set({ status: "PENDING" }, 5);
  gauge.set({ status: "PENDING" }, 2);
  gauge.inc({ status: "DEAD_LETTER" });
  assert.equal(gauge.get({ status: "PENDING" }), 2);
  assert.equal(gauge.get({ status: "DEAD_LETTER" }), 1);
});

test("histogram renders cumulative buckets, sum and count", () => {
  const registry = new MetricsRegistry();
  const histogram = registry.histogram("abuja_latency_seconds", "latency", [0.25, 0.5, 1]);
  histogram.observe({ route: "/a" }, 0.1);
  histogram.observe({ route: "/a" }, 0.3);

  const text = registry.render();
  assert.match(text, /abuja_latency_seconds_bucket\{route="\/a",le="0.25"\} 1/);
  assert.match(text, /abuja_latency_seconds_bucket\{route="\/a",le="0.5"\} 2/);
  assert.match(text, /abuja_latency_seconds_bucket\{route="\/a",le="\+Inf"\} 2/);
  assert.match(text, /abuja_latency_seconds_sum\{route="\/a"\} 0\.4/);
  assert.match(text, /abuja_latency_seconds_count\{route="\/a"\} 2/);
});

test("registering the same metric name twice is rejected", () => {
  const registry = new MetricsRegistry();
  registry.counter("dup_total", "one");
  assert.throws(() => registry.counter("dup_total", "two"), /already registered/);
});

test("ratePct distinguishes no-traffic from a real zero", () => {
  assert.equal(ratePct(0, 0), null);
  assert.equal(ratePct(0, 10), 0);
  assert.equal(ratePct(5, 100), 5);
  assert.equal(ratePct(1, 3), 33.3);
});

test("histogramQuantile interpolates within the matching bucket", () => {
  const buckets = [0.25, 0.5, 1];
  const counts = [1, 2, 2];
  assert.equal(histogramQuantile(buckets, counts, 0, 0.5), null);
  assert.equal(histogramQuantile(buckets, counts, 2, 0.5), 0.25);
  // p95 target = 1.9 falls in the [0.25, 0.5) bucket, interpolated to 0.475s.
  assert.equal(histogramQuantile(buckets, counts, 2, 0.95), 0.475);
});

test("observability:read is a platform-staff permission", () => {
  assert.equal(roleHasPermission("OPERATIONS_AGENT", "observability:read"), true);
  assert.equal(roleHasPermission("FINANCE_ADMIN", "observability:read"), true);
  assert.equal(roleHasPermission("COMPLIANCE_ADMIN", "observability:read"), true);
  assert.equal(roleHasPermission("CUSTOMER", "observability:read"), false);
});
