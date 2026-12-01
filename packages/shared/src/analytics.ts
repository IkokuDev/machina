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
  "check_in_sync_batch",
  "check_in_sms_fallback",
  "breakdown_reported",
  "booking_completed",
  "dispute_opened",
  "feature_flag_changed",
  "pilot_config_changed",
  "pilot_intervention_logged",
  "pilot_debrief_recorded",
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
