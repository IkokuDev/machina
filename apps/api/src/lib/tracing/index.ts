import { randomBytes } from "node:crypto";

/**
 * W3C Trace Context (Workstream H / §7).
 *
 * The platform already propagates a correlation id (`x-request-id`) end-to-end.
 * This module adds the *standard* distributed-tracing context on top: it parses
 * an inbound `traceparent` header (W3C Trace Context), derives a trace id and a
 * fresh child span id for the request, and renders the outgoing `traceparent`
 * so an upstream gateway, service mesh or OpenTelemetry collector can stitch a
 * request across hops.
 *
 * It is deliberately dependency-free and export-free: it produces and
 * propagates the *identifiers* (the part that must be shared between services)
 * without shipping a tracing SDK. A collector correlates on these ids today; a
 * full OTel exporter can be added later without changing the wire format.
 */

const TRACEPARENT_RE = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const ZERO_TRACE_ID = "00000000000000000000000000000000";
const ZERO_SPAN_ID = "0000000000000000";

export interface TraceContext {
  /** 16-byte trace id, lowercase hex (32 chars). */
  traceId: string;
  /** The span id for *this* service's handling of the request (16 hex chars). */
  spanId: string;
  /** Whether the trace is sampled, taken from the inbound flags (default true). */
  sampled: boolean;
  /** The value to echo on the response and forward on outbound calls. */
  traceparent: string;
}

/** A trace id is 32 lowercase hex chars and must not be all zeros. */
export function isValidTraceId(id: string): boolean {
  return /^[0-9a-f]{32}$/.test(id) && id !== ZERO_TRACE_ID;
}

/** A span id is 16 lowercase hex chars and must not be all zeros. */
export function isValidSpanId(id: string): boolean {
  return /^[0-9a-f]{16}$/.test(id) && id !== ZERO_SPAN_ID;
}

/** Mint a fresh random trace id (16 bytes). */
export function newTraceId(): string {
  return randomBytes(16).toString("hex");
}

/** Mint a fresh random span id (8 bytes). */
export function newSpanId(): string {
  return randomBytes(8).toString("hex");
}

/** Render a W3C `traceparent` value (version `00`). */
export function formatTraceparent(traceId: string, spanId: string, sampled: boolean): string {
  return `00-${traceId}-${spanId}-${sampled ? "01" : "00"}`;
}

export interface ParsedTraceparent {
  traceId: string;
  parentSpanId: string;
  sampled: boolean;
}

/**
 * Parse a W3C `traceparent`. Returns `null` for a missing, malformed or all-zero
 * header, so a junk value can never poison the trace graph — the caller falls
 * back to a fresh trace. Only the 4-field version `00`/`01` form is accepted; a
 * forward-compatible version with extra fields degrades safely to a new trace.
 */
export function parseTraceparent(header: string | undefined | null): ParsedTraceparent | null {
  if (typeof header !== "string") return null;
  const match = TRACEPARENT_RE.exec(header.trim());
  if (!match) return null;
  const [, version, traceId, parentSpanId, flags] = match;
  if (version !== "00" && version !== "01") return null;
  if (!isValidTraceId(traceId!) || !isValidSpanId(parentSpanId!)) return null;
  return {
    traceId: traceId!,
    parentSpanId: parentSpanId!,
    sampled: (parseInt(flags!, 16) & 0x01) === 1,
  };
}

/**
 * Derive the request's trace context: continue an inbound trace when the
 * `traceparent` is valid, otherwise start a new one. Either way a *new* span id
 * is minted for this service's work.
 */
export function deriveTraceContext(header: string | undefined | null): TraceContext {
  const inbound = parseTraceparent(header);
  const traceId = inbound?.traceId ?? newTraceId();
  const spanId = newSpanId();
  const sampled = inbound?.sampled ?? true;
  return { traceId, spanId, sampled, traceparent: formatTraceparent(traceId, spanId, sampled) };
}
