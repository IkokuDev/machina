import fp from "fastify-plugin";
import { deriveTraceContext } from "../lib/tracing/index.js";

/**
 * W3C Trace Context propagation (Workstream H / §7).
 *
 * Continues an inbound `traceparent` or starts a new trace, exposes
 * `request.traceId`/`request.spanId` so the error handler and error tracker can
 * attach them, binds the trace id into the request-scoped logger (so every log
 * line for the request is greppable by trace), and echoes a `traceparent` header
 * on the response so a caller or service mesh can stitch the hop into a
 * distributed trace.
 */
declare module "fastify" {
  interface FastifyRequest {
    /** 16-byte W3C trace id for the current request (empty until onRequest). */
    traceId: string;
    /** Span id for this service's handling of the request. */
    spanId: string;
  }
}

export const tracingPlugin = fp(async (app) => {
  // Primitives only — Fastify v5 forbids shared reference defaults on request.
  app.decorateRequest("traceId", "");
  app.decorateRequest("spanId", "");

  app.addHook("onRequest", async (request, reply) => {
    const header = request.headers.traceparent;
    const ctx = deriveTraceContext(typeof header === "string" ? header : undefined);
    request.traceId = ctx.traceId;
    request.spanId = ctx.spanId;
    request.log = request.log.child({ traceId: ctx.traceId, spanId: ctx.spanId });
    reply.header("traceparent", ctx.traceparent);
    reply.header("x-trace-id", ctx.traceId);
  });
});
