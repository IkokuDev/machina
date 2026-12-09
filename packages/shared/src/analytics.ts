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
  "pdi_auto_created",
  "pdi_waived",
  "pdi_started",
  "document_expiry_swept",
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
  "pilot_digest_generated",
  // Sign-up / account entry and the custom order-builder funnel (UX correction).
  "sign_up_viewed",
  "sign_up_completed",
  "sign_up_abandoned",
  "order_builder_started",
  "builder_step_completed",
  "draft_resumed_after_auth",
  "machine_selected",
  "operator_profile_viewed",
  "operator_selected",
  "operator_comparison_used",
  "pdi_selected",
  "delivery_selected",
  "final_price_viewed",
  "quote_requested",
  "operator_profile_completed",
  "operator_credential_submitted",
  "operator_profile_published",
  // Mining operating vertical (additive; construction events above untouched).
  "mining_request_started",
  "mining_booking_created",
  "mining_shift_logged",
  "mining_production_recorded",
  "mining_breakdown_reported",
  "mining_change_order_created",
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
