/**
 * Analytics event catalogue (brief §10.7). Capture these from day one so future
 * city / supplier / category / cohort analysis is possible without re-instrumentation.
 * Event names are stable identifiers — never rename in place, add a new one.
 */
export const ANALYTICS_EVENTS = [
  "search_started",
  "machine_viewed",
  "configuration_step_completed",
  "quote_generated",
  "quote_abandoned",
  "hold_created",
  "supplier_pinged",
  "supplier_confirmed",
  "booking_paid",
  "pdi_passed",
  "pdi_failed",
  "dispatch_milestone_completed",
  "daily_check_in_submitted",
  "breakdown_reported",
  "booking_completed",
  "dispute_opened",
] as const;

export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];

export interface AnalyticsPayload {
  event: AnalyticsEvent;
  actorUserId?: string;
  organisationId?: string;
  /** Free-form dimensions: cityId, corridorId, machineCategoryId, bookingId, ... */
  properties?: Record<string, unknown>;
  occurredAt?: string;
}
