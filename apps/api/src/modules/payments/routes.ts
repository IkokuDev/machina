import type { FastifyInstance } from "fastify";
import { badRequest, newId } from "@abuja/shared";
import { getPaymentProvider } from "../../integrations/payments/index.js";
import { env } from "../../env.js";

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
 * Payment provider webhooks. Two non-negotiables (brief §9):
 *   1. Signature is validated against the raw request body.
 *   2. Processing is idempotent — replays never double-apply effects.
 */
export async function paymentRoutes(app: FastifyInstance) {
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

    // Phase 5 will route this into the escrow ledger; the foundation records and
    // de-duplicates, leaving the booking state machine to the transaction track.
    await app.prisma.idempotencyKey.update({
      where: { scope_key: { scope: "paystack.webhook", key: idempotencyKey } },
      data: { responseJson: { received: true, event: body.event ?? null } },
    });

    return reply.send({ ok: true });
  });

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
