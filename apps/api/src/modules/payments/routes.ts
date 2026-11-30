import type { FastifyInstance } from "fastify";
import { badRequest, newId, notFound } from "@abuja/shared";
import { env } from "../../env.js";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { getPaymentProvider } from "../../integrations/payments/index.js";
import { loadBooking } from "../bookings/service.js";
import { createRefundSchema, createPaymentIntentSchema, releasePayoutSchema } from "./schemas.js";
import {
  applyPaymentSuccess,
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

/**
 * Payments module (Phase 5b): payment intents, escrow ledger, invoices, payouts
 * and refunds. The public surface is the webhook; everything else is
 * authenticated and permission-gated (brief §5.5, §5.7, §9).
 */
export async function paymentRoutes(app: FastifyInstance) {
  // --- Provider webhook (unauthenticated, signature-verified) ---------------
  app.post("/webhooks/paystack", async (request, reply) => {
    const provider = getPaymentProvider();
    const signature = request.headers["x-paystack-signature"];
    const rawBody = typeof request.rawBody === "string" ? request.rawBody : "";

    if (!provider.verifyWebhookSignature(rawBody, typeof signature === "string" ? signature : undefined)) {
      throw badRequest("Invalid webhook signature");
    }

    const body = (request.body ?? {}) as PaystackWebhookBody;
    const reference = body.data?.reference ?? body.data?.id?.toString();
    if (!reference) throw badRequest("Webhook missing a payment reference");

    const idempotencyKey = `${body.event ?? "unknown"}:${reference}`;

    try {
      await app.prisma.idempotencyKey.create({
        data: { scope: "paystack.webhook", key: idempotencyKey },
      });
    } catch {
      // Unique violation => already processed. Acknowledge without side effects.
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

    let applied: string | null = null;
    if (body.event === "charge.success") {
      const intent = await app.prisma.paymentIntent.findFirst({
        where: { reference },
        orderBy: { createdAt: "desc" },
      });
      if (intent) {
        // Idempotent: a replayed webhook cannot double-post to the ledger.
        await applyPaymentSuccess(app, intent.id, {
          amountMinor: body.data?.amount ?? 0,
          providerRef: body.data?.reference,
        });
        applied = intent.id;
      }
    }

    await app.prisma.idempotencyKey.update({
      where: { scope_key: { scope: "paystack.webhook", key: idempotencyKey } },
      data: { responseJson: { received: true, event: body.event ?? null, applied } },
    });

    return reply.send({ ok: true });
  });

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
    const query = request.query as { status?: string };
    const payouts = await app.prisma.payout.findMany({
      where: query.status ? { status: query.status as never } : undefined,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return reply.send(jsonSafe({ items: payouts }));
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

  // Development helper so the mock provider's redirect target resolves.
  if (env.PAYMENTS_PROVIDER !== "paystack") {
    app.get("/v1/payments/mock-checkout", async (request, reply) => {
      const query = request.query as { reference?: string };
      const reference = query.reference ?? newId("mockref");
      return reply
        .type("text/html")
        .send(
          `<!doctype html><html><body style="font-family:sans-serif;padding:2rem">` +
            `<h2>Mock checkout</h2><p>Provider: <b>mock</b>. No money moves here.</p>` +
            `<p>Reference: <code>${reference}</code></p>` +
            `<p>Payment provider is set to <code>mock</code>. Set <code>PAYMENTS_PROVIDER=paystack</code> to go live.</p>` +
            `</body></html>`,
        );
    });
  }
}
