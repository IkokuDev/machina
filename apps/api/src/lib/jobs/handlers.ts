import type { OutboundChannel } from "../../integrations/notifications/index.js";
import { getNotificationProvider } from "../../integrations/notifications/index.js";
import { dispatchNotification } from "../notifications.js";
import { jsonSafe } from "../json.js";
import { env } from "../../env.js";
import { applyPaymentSuccess } from "../../modules/payments/service.js";
import { reconciliationFindings } from "../../modules/reporting/service.js";
import { pilotDigest } from "../../modules/pilot/service.js";
import { evaluateAndDispatchAlerts } from "../../modules/observability/service.js";
import { collectExpiringDocuments, type ExpiringDocument, type ExpiryWindow } from "../expiry.js";
import type { JobContext, JobRegistry, JobResult } from "./types.js";
import { enqueueJob } from "./queue.js";

/**
 * Job handlers (Workstream B). Every handler is idempotent because the queue is
 * at-least-once: a locked job whose worker died is reclaimed and re-run.
 *
 * Recurring handlers must NOT schedule their own next occurrence — the worker
 * re-enqueues after a successful run, which keeps the scheduling logic in one
 * place and survives a crash between "job finished" and "next job queued".
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// --- Expiry sweeps ---------------------------------------------------------

/** Expire overdue availability holds and the quotes they were reserving. */
async function sweepHoldExpiry({ app, log }: JobContext): Promise<JobResult> {
  const now = new Date();
  const overdue = await app.prisma.availabilityHold.findMany({
    where: { status: "ACTIVE", expiresAt: { lte: now } },
    take: 500,
  });

  let expired = 0;
  for (const hold of overdue) {
    const res = await app.prisma.availabilityHold.updateMany({
      where: { id: hold.id, status: "ACTIVE" },
      data: { status: "EXPIRED", reason: hold.reason ?? "hold window elapsed" },
    });
    if (res.count !== 1) continue;

    if (hold.quoteSessionId) {
      await app.prisma.quoteSession.updateMany({
        where: { id: hold.quoteSessionId, status: { in: ["HOLD_CREATED", "QUOTED"] } },
        data: { status: "EXPIRED" },
      });
    }

    await app.audit.record({
      actorUserId: hold.createdById,
      action: "hold.expired",
      entityType: "AvailabilityHold",
      entityId: hold.id,
      after: { expiresAt: hold.expiresAt },
      reason: "expiry sweep",
      sourceChannel: "SYSTEM",
    });
    await app.track.event({
      event: "quote_abandoned",
      cityId: hold.cityId,
      properties: { quoteId: hold.quoteSessionId, reason: "hold_expired" },
    });
    expired++;
  }

  log.info({ expired }, "hold expiry sweep");
  return { expiredHolds: expired };
}

/** Expire quotes whose hold/quote window has passed without conversion. */
async function sweepQuoteExpiry({ app, log }: JobContext): Promise<JobResult> {
  const res = await app.prisma.quoteSession.updateMany({
    where: {
      status: { in: ["HOLD_CREATED", "QUOTED"] },
      expiryAt: { lte: new Date() },
    },
    data: { status: "EXPIRED" },
  });
  if (res.count > 0) log.info({ expiredQuotes: res.count }, "quote expiry sweep");
  return { expiredQuotes: res.count };
}

// --- Reminders -------------------------------------------------------------

const REMINDER_INTERVAL_MS = 30 * MINUTE;
const REMINDER_MAX_AGE_MS = 24 * HOUR;

/**
 * Re-ping parties who have not answered a confirmation request. Stops after
 * 24h so an unreachable phone number cannot be pinged forever.
 */
async function sweepBookingReminders({ app, log }: JobContext): Promise<JobResult> {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - REMINDER_INTERVAL_MS);
  const createdAfter = new Date(now.getTime() - REMINDER_MAX_AGE_MS);

  const bookings = await app.prisma.booking.findMany({
    where: { status: "PENDING_CONFIRMATION", createdAt: { gte: createdAfter } },
    include: { participants: { where: { status: "PENDING" } } },
    take: 200,
  });

  let reminded = 0;
  for (const booking of bookings) {
    for (const participant of booking.participants) {
      if (!participant.phoneE164) continue;
      if (participant.notifiedAt && participant.notifiedAt > staleBefore) continue;

      await dispatchNotification(app, {
        channel: "SMS",
        to: participant.phoneE164,
        body: `Reminder: booking ${booking.reference} is still awaiting your confirmation.`,
        templateKey: "booking.confirm.reminder",
        relatedType: "Booking",
        relatedId: booking.id,
      });
      await app.prisma.bookingParticipant.update({
        where: { id: participant.id },
        data: { notifiedAt: now },
      });
      await app.track.event({
        event: "supplier_pinged",
        cityId: booking.cityId,
        properties: { bookingId: booking.id, partyType: participant.partyType, reminder: true },
      });
      reminded++;
    }
  }

  if (reminded > 0) log.info({ reminded }, "booking reminder sweep");
  return { reminded };
}

// --- Provider retries ------------------------------------------------------

const NOTIFICATION_RETRY_MAX_AGE_MS = 24 * HOUR;

/** Queue a redelivery for recently-failed notifications. */
async function sweepNotificationRetry({ app, log }: JobContext): Promise<JobResult> {
  const candidates = await app.prisma.notification.findMany({
    where: {
      status: "FAILED",
      createdAt: { gte: new Date(Date.now() - NOTIFICATION_RETRY_MAX_AGE_MS) },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  let queued = 0;
  for (const notification of candidates) {
    // The idempotency key means a notification is redelivered at most once,
    // even if the sweep runs repeatedly or on several workers.
    await enqueueJob(app, {
      type: "notification.redeliver",
      payload: { notificationId: notification.id },
      idempotencyKey: `notification.redeliver:${notification.id}`,
      maxAttempts: 3,
    });
    queued++;
  }

  if (queued > 0) log.info({ queued }, "notification retry sweep");
  return { queued };
}

/** Re-send a single failed notification. Throws on failure so the job retries. */
async function redeliverNotification({ app, payload }: JobContext): Promise<JobResult> {
  const notificationId = String(payload.notificationId ?? "");
  const notification = await app.prisma.notification.findUnique({ where: { id: notificationId } });
  if (!notification) return { skipped: "notification_not_found" };
  if (notification.status === "SENT" || notification.status === "DELIVERED") {
    return { skipped: "already_delivered" };
  }

  const result = await getNotificationProvider().send({
    channel: notification.channel as OutboundChannel,
    to: notification.toAddress,
    body: notification.body,
    subject: notification.subject ?? undefined,
  });

  if (result.status === "SENT") {
    await app.prisma.notification.update({
      where: { id: notification.id },
      data: {
        status: "SENT",
        sentAt: new Date(),
        failureReason: null,
        payloadJson: { providerRef: result.providerRef, redelivered: true },
      },
    });
    return { status: "SENT" };
  }

  await app.prisma.notification.update({
    where: { id: notification.id },
    data: { status: "FAILED", failureReason: result.error },
  });
  throw new Error(result.error ?? "notification redelivery failed");
}

// --- Payment webhook processing -------------------------------------------

/**
 * Apply a provider payment webhook to its payment intent. The webhook route
 * persists the event + idempotency record synchronously (so duplicate
 * deliveries are still recognised instantly) and enqueues this job to do the
 * escrow work — the provider gets a fast 200, and a crash can never lose the
 * payment because the intent is reconciled on the next run.
 */
async function applyWebhookPayment({ app, payload }: JobContext): Promise<JobResult> {
  const reference = String(payload.reference ?? "");
  const amountMinor = Number(payload.amountMinor ?? 0);
  const providerRef = payload.providerRef ? String(payload.providerRef) : undefined;

  const intent = await app.prisma.paymentIntent.findFirst({
    where: { reference },
    orderBy: { createdAt: "desc" },
  });
  if (!intent) return { skipped: "no_intent_for_reference", reference };

  const result = await applyPaymentSuccess(app, intent.id, { amountMinor, providerRef });
  return { intentId: intent.id, alreadyApplied: (result as { alreadyApplied?: boolean }).alreadyApplied ?? false };
}

// --- Finance reconciliation ------------------------------------------------

/**
 * Reconcile the internal ledger against settled payments, paid payouts and paid
 * refunds (Workstream F). Discrepancies are recorded as an audit event so a
 * missing or duplicated posting is a durable, reviewable fact rather than
 * something a human has to notice. Derived on read — nothing is cached.
 */
async function reconcileLedger({ app, log }: JobContext): Promise<JobResult> {
  const { findings } = await reconciliationFindings(app);
  if (findings.length > 0) {
    await app.audit.record({
      action: "finance.reconciliation_discrepancy",
      entityType: "LedgerReconciliation",
      entityId: "ledger",
      after: { count: findings.length, kinds: [...new Set(findings.map((f) => f.kind))] },
      sourceChannel: "SYSTEM",
    });
    log.warn({ findings: findings.length }, "ledger reconciliation found discrepancies");
  } else {
    log.info("ledger reconciliation clean");
  }
  return { findings: findings.length };
}

// --- Pilot scorecard digest ------------------------------------------------

const DIGEST_INTERVAL_MS = 24 * HOUR;

/**
 * Generate the daily pilot scorecard digest (brief §4) and deliver it. The
 * digest is computed from live rows, written to the audit trail so a figure can
 * always be traced back to the bookings and ledger entries that produced it, and
 * POSTed to the on-call webhook when one is configured. Runs on the durable
 * queue, so a missed day is retried rather than silently skipped.
 */
async function digestPilotScorecard({ app, log }: JobContext): Promise<JobResult> {
  const to = new Date();
  const digest = await pilotDigest(app, { from: new Date(to.getTime() - DIGEST_INTERVAL_MS), to });

  await app.audit.record({
    action: "pilot.digest_generated",
    entityType: "PilotDigest",
    entityId: "daily",
    after: jsonSafe(digest),
    sourceChannel: "SYSTEM",
  });
  await app.track.event({
    event: "pilot_digest_generated",
    properties: { bookings: digest.bookings, gmvMinor: digest.gmvMinor.toString() },
  });

  if (env.ALERT_WEBHOOK_URL) {
    const body = JSON.stringify({ source: env.SERVICE_NAME, appEnv: env.APP_ENV, kind: "pilot_digest", digest: jsonSafe(digest) });
    try {
      const res = await fetch(env.ALERT_WEBHOOK_URL, { method: "POST", headers: { "content-type": "application/json" }, body });
      if (!res.ok) log.error({ status: res.status }, "pilot digest webhook responded with an error");
    } catch (err) {
      log.error({ err }, "failed to deliver pilot digest webhook");
    }
  }

  log.info({ bookings: digest.bookings, gmvMinor: digest.gmvMinor.toString() }, "pilot scorecard digest generated");
  return { bookings: digest.bookings, gmvMinor: digest.gmvMinor.toString() };
}

// --- Observability ---------------------------------------------------------

/**
 * Evaluate the operational alert board (Workstream H) and, when anything is
 * critical, record it as an audit event and notify the on-call webhook. Runs on
 * the durable queue so a missed evaluation is retried, not silently skipped.
 */
async function evaluateAlerts({ app, log }: JobContext): Promise<JobResult> {
  const { critical, dispatched } = await evaluateAndDispatchAlerts(app);
  if (critical > 0) log.warn({ critical, dispatched }, "observability alerts fired");
  return { critical, dispatched };
}

// --- Document expiry sweep -------------------------------------------------

const EXPIRY_ALERT_ACTION = "document.expiry_alerted";
const EXPIRY_DEDUPE_LOOKBACK_MS = 400 * 24 * HOUR;
const EXPIRY_DEDUPE_MAX_ROWS = 5000;
const EXPIRY_SWEEP_INTERVAL_MS = 6 * HOUR;

/**
 * Surface expiring and already-expired compliance paperwork to operations
 * (pilot hardening, Part 5 #7/#8). Covers every document type that carries an
 * expiry date in this schema — supplier compliance documents and operator
 * credentials — and classifies each into a named warning window (30/14/7 days
 * or already expired).
 *
 * Idempotent: an append-only audit event is written per (document, window) and
 * a prior alert for the same pair suppresses a repeat, so a re-run on a
 * reclaimed job, a second worker, or an hourly sweep never double-alerts. A
 * document only re-alerts when it crosses into a tighter window. The payload
 * carries no document contents, number or URL — just the code, the owning
 * party's name and the expiry date — so it is safe on a shared ops screen.
 */
async function sweepDocumentExpiry({ app, log }: JobContext): Promise<JobResult> {
  const now = new Date();
  const windows = {
    d30: env.DOCUMENT_EXPIRY_WARN_DAYS_30,
    d14: env.DOCUMENT_EXPIRY_WARN_DAYS_14,
    d7: env.DOCUMENT_EXPIRY_WARN_DAYS_7,
  };
  const expiring = await collectExpiringDocuments(app, now, windows);

  // One alert per (document, window). A tight look-back over the alert history
  // means a document only re-alerts when it crosses into a tighter window.
  const priorAlerts = await app.prisma.auditEvent.findMany({
    where: { action: EXPIRY_ALERT_ACTION, createdAt: { gte: new Date(now.getTime() - EXPIRY_DEDUPE_LOOKBACK_MS) } },
    select: { entityType: true, entityId: true, afterJson: true },
    take: EXPIRY_DEDUPE_MAX_ROWS,
  });
  const alreadyAlerted = new Set<string>();
  for (const prior of priorAlerts) {
    const window = (prior.afterJson as { window?: string } | null)?.window;
    if (window) alreadyAlerted.add(`${prior.entityType}:${prior.entityId}:${window}`);
  }

  const byWindow: Record<ExpiryWindow, number> = { EXPIRED: 0, D7: 0, D14: 0, D30: 0 };
  const fresh: ExpiringDocument[] = [];
  for (const document of expiring) {
    byWindow[document.window] = (byWindow[document.window] ?? 0) + 1;
    const key = `${document.entityType}:${document.entityId}:${document.window}`;
    if (alreadyAlerted.has(key)) continue;
    alreadyAlerted.add(key);

    await app.audit.record({
      action: EXPIRY_ALERT_ACTION,
      entityType: document.entityType,
      entityId: document.entityId,
      after: {
        window: document.window,
        docCode: document.docCode,
        ownerName: document.ownerName,
        expiresAt: document.expiresAt,
      },
      reason: "document expiry sweep",
      sourceChannel: "SYSTEM",
    });
    fresh.push(document);
  }

  const summary = {
    generatedAt: now.toISOString(),
    windowsDays: windows,
    total: expiring.length,
    newAlerts: fresh.length,
    byWindow,
    documents: fresh.map((d) => ({
      entityType: d.entityType,
      entityId: d.entityId,
      docCode: d.docCode,
      ownerName: d.ownerName,
      expiresAt: d.expiresAt.toISOString(),
      window: d.window,
    })),
  };

  await app.track.event({
    event: "document_expiry_swept",
    properties: { total: summary.total, expired: byWindow.EXPIRED, newAlerts: summary.newAlerts },
  });

  if (summary.newAlerts > 0) {
    log.warn({ newAlerts: summary.newAlerts, byWindow }, "document expiry sweep raised alerts");
  } else {
    log.info({ total: summary.total, byWindow }, "document expiry sweep found nothing new");
  }

  if (env.ALERT_WEBHOOK_URL && fresh.length > 0) {
    const body = JSON.stringify({ source: env.SERVICE_NAME, appEnv: env.APP_ENV, kind: "document_expiry", summary });
    try {
      const res = await fetch(env.ALERT_WEBHOOK_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      if (!res.ok) log.error({ status: res.status }, "document expiry webhook responded with an error");
    } catch (err) {
      log.error({ err }, "failed to deliver document expiry webhook");
    }
  }

  return summary;
}

// --- Registry --------------------------------------------------------------

export const jobRegistry: JobRegistry = {
  "sweep.hold_expiry": {
    label: "Expire overdue availability holds",
    handler: sweepHoldExpiry,
    recurring: { intervalMs: MINUTE },
    defaultMaxAttempts: 3,
  },
  "sweep.quote_expiry": {
    label: "Expire stale quotes",
    handler: sweepQuoteExpiry,
    recurring: { intervalMs: 5 * MINUTE },
    defaultMaxAttempts: 3,
  },
  "sweep.booking_reminders": {
    label: "Remind unconfirmed booking parties",
    handler: sweepBookingReminders,
    recurring: { intervalMs: 5 * MINUTE },
    defaultMaxAttempts: 3,
  },
  "sweep.notification_retry": {
    label: "Retry failed notifications",
    handler: sweepNotificationRetry,
    recurring: { intervalMs: 2 * MINUTE },
    defaultMaxAttempts: 3,
  },
  "notification.redeliver": {
    label: "Redeliver a notification",
    handler: redeliverNotification,
    defaultMaxAttempts: 3,
  },
  "payment.webhook_apply": {
    label: "Apply a payment webhook to its intent",
    handler: applyWebhookPayment,
    defaultMaxAttempts: 8,
  },
  "reconcile.ledger": {
    label: "Reconcile settlements against the ledger",
    handler: reconcileLedger,
    recurring: { intervalMs: 15 * MINUTE },
    defaultMaxAttempts: 3,
  },
  "alerts.evaluate": {
    label: "Evaluate observability alerts",
    handler: evaluateAlerts,
    recurring: { intervalMs: 5 * MINUTE },
    defaultMaxAttempts: 3,
  },
  "digest.pilot_scorecard": {
    label: "Generate the daily pilot scorecard digest",
    handler: digestPilotScorecard,
    recurring: { intervalMs: DIGEST_INTERVAL_MS },
    defaultMaxAttempts: 3,
  },
  "sweep.document_expiry": {
    label: "Alert on expiring and expired supplier / operator documents",
    handler: sweepDocumentExpiry,
    recurring: { intervalMs: EXPIRY_SWEEP_INTERVAL_MS },
    defaultMaxAttempts: 3,
  },
};
