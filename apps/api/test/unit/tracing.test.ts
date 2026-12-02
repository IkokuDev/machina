import test from "node:test";
import assert from "node:assert/strict";

/**
 * Distributed tracing (§7). Two layers are covered:
 *  - the pure W3C Trace Context helpers (parse/derive/format), and
 *  - the Fastify plugin end-to-end via `app.inject`, proving an inbound
 *    `traceparent` is continued and echoed and that the request carries the ids.
 *
 * `plugins/tracing.ts` imports `src/env.ts` (parsed at import), so the minimum
 * configuration must be present before the dynamic imports below.
 */
process.env.DATABASE_URL ??= "postgresql://abuja:abuja@localhost:5433/abuja_mvp?schema=public";
process.env.JWT_SECRET ??= "unit-test-secret-value-0123456789";
process.env.API_PUBLIC_URL ??= "http://localhost:4000";

const {
  deriveTraceContext,
  formatTraceparent,
  isValidSpanId,
  isValidTraceId,
  newSpanId,
  newTraceId,
  parseTraceparent,
} = await import("../../src/lib/tracing/index.js");

const HEADER = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";
const TRACE_ID = "4bf92f3577b34da6a3ce929d0e0e4736";

test("parseTraceparent accepts a valid W3C header", () => {
  assert.deepEqual(parseTraceparent(HEADER), {
    traceId: TRACE_ID,
    parentSpanId: "00f067aa0ba902b7",
    sampled: true,
  });
});

test("parseTraceparent reads the sampled flag", () => {
  assert.equal(parseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-00")?.sampled, false);
});

test("parseTraceparent rejects malformed, all-zero and unknown-version headers", () => {
  assert.equal(parseTraceparent(undefined), null);
  assert.equal(parseTraceparent(""), null);
  assert.equal(parseTraceparent("not-a-traceparent"), null);
  assert.equal(parseTraceparent("00-1234-00f067aa0ba902b7-01"), null);
  assert.equal(parseTraceparent("ff-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"), null);
  assert.equal(parseTraceparent("00-00000000000000000000000000000000-00f067aa0ba902b7-01"), null);
  assert.equal(parseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000000-01"), null);
});

test("deriveTraceContext continues an inbound trace but mints a new span", () => {
  const ctx = deriveTraceContext(HEADER);
  assert.equal(ctx.traceId, TRACE_ID);
  assert.notEqual(ctx.spanId, "00f067aa0ba902b7");
  assert.equal(ctx.sampled, true);
  assert.equal(ctx.traceparent, formatTraceparent(ctx.traceId, ctx.spanId, true));
});

test("deriveTraceContext starts a fresh trace when the header is absent or junk", () => {
  const a = deriveTraceContext(undefined);
  const b = deriveTraceContext(undefined);
  assert.ok(isValidTraceId(a.traceId));
  assert.ok(isValidSpanId(a.spanId));
  assert.equal(a.sampled, true);
  assert.notEqual(a.traceId, b.traceId);
  assert.equal(deriveTraceContext("garbage").sampled, true);
});

test("minted ids have the W3C width", () => {
  assert.match(newTraceId(), /^[0-9a-f]{32}$/);
  assert.match(newSpanId(), /^[0-9a-f]{16}$/);
});

test("the tracing plugin continues and echoes an inbound traceparent", async () => {
  const Fastify = (await import("fastify")).default;
  const { tracingPlugin } = await import("../../src/plugins/tracing.js");
  const app = Fastify();
  await app.register(tracingPlugin);
  let seen = { traceId: "", spanId: "" };
  app.get("/ping", async (request) => {
    seen = { traceId: request.traceId, spanId: request.spanId };
    return { ok: true };
  });
  await app.ready();

  const res = await app.inject({ method: "GET", url: "/ping", headers: { traceparent: HEADER } });
  assert.equal(res.statusCode, 200);
  assert.equal(seen.traceId, TRACE_ID);
  assert.match(seen.spanId, /^[0-9a-f]{16}$/);
  assert.equal(res.headers["x-trace-id"], TRACE_ID);
  assert.equal(res.headers.traceparent, formatTraceparent(TRACE_ID, seen.spanId, true));
  await app.close();
});

test("the tracing plugin mints a trace when no traceparent is sent", async () => {
  const Fastify = (await import("fastify")).default;
  const { tracingPlugin } = await import("../../src/plugins/tracing.js");
  const app = Fastify();
  await app.register(tracingPlugin);
  app.get("/ping", async () => ({ ok: true }));
  await app.ready();

  const res = await app.inject({ method: "GET", url: "/ping" });
  assert.match(String(res.headers["x-trace-id"]), /^[0-9a-f]{32}$/);
  assert.match(String(res.headers.traceparent), /^00-[0-9a-f]{32}-[0-9a-f]{16}-\d{2}$/);
  await app.close();
});
