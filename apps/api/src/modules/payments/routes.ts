import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { badRequest, newId, notFound } from "@abuja/shared";
import { env, isPresentation, isProduction } from "../../env.js";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { cursorArgs, cursorPaginationSchema, toCursorPage } from "../../lib/pagination.js";
import { getPaymentProvider } from "../../integrations/payments/index.js";
import { loadBooking } from "../bookings/service.js";
import { createRefundSchema, createPaymentIntentSchema, approveFinanceSchema, releasePayoutSchema } from "./schemas.js";
import {
  applyPaymentSuccess,
  approvePayout,
  approveRefund,
  createPaymentIntentForBooking,
  createRefund,
  listLedger,
  processRefund,
  releasePayout,
} from "./service.js";

declare module "fastify" {
  interface FastifyRequest {
    /** Populated because the server is created with `rawBody: true`. */
    rawBody?: string;
  }
}

interface PaystackWebhookBody {
  event?: string;
  data?: { id?: number; reference?: string; status?: string; amount?: number; currency?: string };
}

const payoutListQuery = cursorPaginationSchema.extend({
  status: z.string().optional(),
});

/**
 * Payments module (Phase 5b): payment intents, escrow ledger, invoices, payouts
 * and refunds. The public surface is the webhook; everything else is
 * authenticated and permission-gated (brief §5.5, §5.7, §9).
 */
export async function paymentRoutes(app: FastifyInstance) {
  // --- Provider webhook (unauthenticated, signature-verified) ---------------
  // The endpoint is public, so it is defended in depth: a per-IP rate limit
  // (the provider may burst, and duplicate deliveries are already idempotent,
  // but an unbounded public endpoint is a DoS surface), a tight payload cap so
  // an oversized flood is refused before it is parsed, HMAC signature
  // verification over the raw body, and an idempotency key on
  // `event:reference` so a replayed delivery is acknowledged without
  // double-posting. Provider events carry no trusted timestamp, so replay
  // protection is the idempotency record rather than a wall-clock window.
  app.post(
    "/webhooks/paystack",
    {
      bodyLimit: env.WEBHOOK_MAX_BYTES,
      config: { rateLimit: { max: 600, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const provider = getPaymentProvider();
      const signature = request.headers["x-paystack-signature"];
      const rawBody = typeof request.rawBody === "string" ? request.rawBody : "";
      const providerName = provider.name;

      if (!provider.verifyWebhookSignature(rawBody, typeof signature === "string" ? signature : undefined)) {
        app.metrics.webhookEvents.inc({ provider: providerName, event: "unknown", result: "signature_rejected" });
        throw badRequest("Invalid webhook signature");
      }

      const body = (request.body ?? {}) as PaystackWebhookBody;
      const event = body.event ?? "unknown";
      const reference = body.data?.reference ?? body.data?.id?.toString();
      if (!reference) {
        app.metrics.webhookEvents.inc({ provider: providerName, event, result: "no_reference" });
        throw badRequest("Webhook missing a payment reference");
      }

      const idempotencyKey = `${body.event ?? "unknown"}:${reference}`;

      try {
        await app.prisma.idempotencyKey.create({
          data: { scope: "paystack.webhook", key: idempotencyKey },
        });
      } catch {
        // Unique violation => already processed. Acknowledge without side effects.
        app.metrics.webhookEvents.inc({ provider: providerName, event, result: "duplicate" });
        return reply.send({ ok: true, duplicate: true });
      }

      await app.audit.record({
        action: "payment.webhook_received",
        entityType: "PaymentWebhook",
        entityId: reference,
        after: { event: body.event, status: body.data?.status, amount: body.data?.amount },
        sourceChannel: "API",
        requestId: request.id,
      });

      // Acknowledge fast and do the escrow work on the durable queue: the
      // provider gets its 200 immediately, and a crash can never lose the
      // payment because the job is retried until it applies (Workstream B).
      let queued = false;
      if (body.event === "charge.success") {
        await app.jobs.enqueue({
          type: "payment.webhook_apply",
          payload: {
            reference,
            amountMinor: body.data?.amount ?? 0,
            providerRef: body.data?.reference ?? null,
          },
          idempotencyKey: `payment.webhook_apply:${idempotencyKey}`,
          maxAttempts: 8,
        });
        queued = true;
      }
      app.metrics.webhookEvents.inc({ provider: providerName, event, result: queued ? "queued" : "ignored" });

      await app.prisma.idempotencyKey.update({
        where: { scope_key: { scope: "paystack.webhook", key: idempotencyKey } },
        data: { responseJson: { received: true, event: body.event ?? null, queued } },
      });

      return reply.send({ ok: true });
    },
  );

  // --- Payment intents ------------------------------------------------------
  app.post(
    "/v1/bookings/:id/payment-intent",
    { preHandler: app.requirePermission("payment:initiate") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(createPaymentIntentSchema, request.body ?? {});
      const intent = await createPaymentIntentForBooking(app, request.auth!, id, input);
      return reply.code(201).send(
        jsonSafe({
          id: intent.id,
          reference: intent.reference,
          status: intent.status,
          amountMinor: intent.amountMinor,
          currencyCode: intent.currencyCode,
          authorizationUrl: intent.authorizationUrl,
        }),
      );
    },
  );

  /**
   * Verify an intent against the provider and, on success, escrow the funds
   * (also covers the customer returning from the provider's checkout).
   */
  app.post(
    "/v1/payments/intents/:id/verify",
    { preHandler: app.requirePermission("payment:initiate") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const intent = await app.prisma.paymentIntent.findUnique({ where: { id } });
      if (!intent) throw notFound("Payment intent not found");

      const booking = await loadBooking(app, request.auth!, intent.bookingId);
      const provider = getPaymentProvider();
      const verified = await provider.verify(intent.reference);

      if (verified.status === "pending") {
        return reply.send(jsonSafe({ status: "PENDING", intentId: intent.id }));
      }
      if (verified.status === "failed") {
        await app.prisma.paymentIntent.update({ where: { id: intent.id }, data: { status: "FAILED" } });
        return reply.send(jsonSafe({ status: "FAILED", intentId: intent.id }));
      }

      const result = await applyPaymentSuccess(app, intent.id, {
        amountMinor: verified.amountMinor,
        providerRef: verified.reference,
      });
      return reply.send(jsonSafe({ status: "SUCCESS", bookingId: booking.id, ...result }));
    },
  );

  // --- Ledger, invoices and payouts for a booking ---------------------------
  app.get("/v1/bookings/:id/ledger", { preHandler: app.requirePermission("ledger:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await loadBooking(app, request.auth!, id);
    const entries = await listLedger(app, id);
    return reply.send(jsonSafe({ items: entries }));
  });

  app.get("/v1/bookings/:id/invoices", { preHandler: app.requirePermission("payment:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await loadBooking(app, request.auth!, id);
    const invoices = await app.prisma.invoice.findMany({ where: { bookingId: id }, orderBy: { issuedAt: "desc" } });
    return reply.send(jsonSafe({ items: invoices }));
  });

  app.get("/v1/bookings/:id/payouts", { preHandler: app.requirePermission("payout:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await loadBooking(app, request.auth!, id);
    const payouts = await app.prisma.payout.findMany({ where: { bookingId: id }, orderBy: { createdAt: "desc" } });
    return reply.send(jsonSafe({ items: payouts }));
  });

  app.get("/v1/payouts", { preHandler: app.requirePermission("payout:read") }, async (request, reply) => {
    const query = parseOrThrow(payoutListQuery, request.query);
    const payouts = await app.prisma.payout.findMany({
      where: query.status ? { status: query.status as never } : undefined,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...cursorArgs(query),
    });
    const page = toCursorPage(payouts, query.limit);
    return reply.send(jsonSafe({ items: page.items, nextCursor: page.nextCursor }));
  });

  app.post(
    "/v1/payouts/:id/release",
    { preHandler: app.requirePermission("payout:release") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(releasePayoutSchema, request.body ?? {});
      const payout = await releasePayout(app, request.auth!, id, input.reason);
      return reply.send(jsonSafe(payout));
    },
  );

  // Second-approver sign-off for a payout above the approval threshold (Workstream F).
  app.post(
    "/v1/payouts/:id/approve",
    { preHandler: app.requirePermission("payout:approve") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      parseOrThrow(approveFinanceSchema, request.body ?? {});
      const payout = await approvePayout(app, request.auth!, id);
      return reply.send(jsonSafe(payout));
    },
  );

  // --- Refunds --------------------------------------------------------------
  app.post(
    "/v1/bookings/:id/refunds",
    { preHandler: app.requirePermission("refund:manage") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(createRefundSchema, request.body);
      const refund = await createRefund(app, request.auth!, id, input.amountMinor, input.reason);
      return reply.code(201).send(jsonSafe(refund));
    },
  );

  app.post(
    "/v1/refunds/:id/process",
    { preHandler: app.requirePermission("refund:manage") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const refund = await processRefund(app, request.auth!, id);
      return reply.send(jsonSafe(refund));
    },
  );

  // Second-approver sign-off for a refund above the approval threshold (Workstream F).
  app.post(
    "/v1/refunds/:id/approve",
    { preHandler: app.requirePermission("refund:approve") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      parseOrThrow(approveFinanceSchema, request.body ?? {});
      const refund = await approveRefund(app, request.auth!, id);
      return reply.send(jsonSafe(refund));
    },
  );

  // Development helper so the mock provider's redirect target resolves. Two
  // independent gates: the mock provider must be selected *and* we must not be
  // in production, so a route that was accidentally left registered can never
  // serve a fake checkout to a real customer. Presentation Mode forces the mock
  // provider regardless of PAYMENTS_PROVIDER, so it is admitted explicitly here
  // (and can never run in production — the env guard refuses that combination).
  if (!isProduction && (env.PAYMENTS_PROVIDER !== "paystack" || isPresentation)) {
    app.get("/v1/payments/mock-checkout", async (request, reply) => {
      const query = request.query as { reference?: string };
      const reference = query.reference ?? newId("mockref");
      const heading = isPresentation ? "Demo payment — no money will be charged." : "Mock checkout";
      return reply
        .type("text/html")
        .send(
          `<!doctype html><html><body style="font-family:sans-serif;padding:2rem">` +
            `<h2>${heading}</h2>` +
            `<p>Provider: <b>mock</b>. No money moves here and no card is charged.</p>` +
            `<p>Reference: <code>${reference}</code></p>` +
            (isPresentation
              ? `<p>Presentation Mode: this is a simulated payment. Return to the app and choose ` +
                `<b>I've paid — verify</b> to demonstrate a confirmed payment.</p>`
              : `<p>Payment provider is set to <code>mock</code>. Set <code>PAYMENTS_PROVIDER=paystack</code> to go live.</p>`) +
            `</body></html>`,
        );
    });
  }
}
