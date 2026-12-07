import { createHmac, timingSafeEqual } from "node:crypto";
import { newId } from "@abuja/shared";
import { env, isPresentation } from "../../env.js";

export interface InitializePaymentInput {
  email: string;
  amountMinor: number;
  currency: string;
  reference: string;
  callbackUrl?: string;
  metadata?: Record<string, unknown>;
}

export interface InitializePaymentResult {
  providerRef: string;
  authorizationUrl: string;
  accessCode?: string;
}

export interface VerifiedPayment {
  status: "success" | "failed" | "pending";
  amountMinor: number;
  currency: string;
  reference: string;
  raw: unknown;
}

export interface RefundInput {
  reference: string;
  amountMinor: number;
}

export interface RefundResult {
  status: "success" | "failed";
  providerRef?: string;
  error?: string;
}

export interface PaymentProvider {
  readonly name: string;
  initialize(input: InitializePaymentInput): Promise<InitializePaymentResult>;
  verify(reference: string): Promise<VerifiedPayment>;
  refund(input: RefundInput): Promise<RefundResult>;
  /** Validate an inbound webhook signature against the raw request body. */
  verifyWebhookSignature(rawBody: string, signature: string | undefined): boolean;
}

/**
 * Self-contained provider for local development and tests. Produces a fake
 * checkout URL and reports success on verify — no network, no keys.
 */
class MockPaymentProvider implements PaymentProvider {
  readonly name = "mock";

  async initialize(input: InitializePaymentInput): Promise<InitializePaymentResult> {
    const ref = `mock_${input.reference}_${newId().slice(0, 8)}`;
    return {
      providerRef: ref,
      authorizationUrl: `${env.API_PUBLIC_URL}/v1/payments/mock-checkout?reference=${encodeURIComponent(ref)}`,
    };
  }

  async verify(reference: string): Promise<VerifiedPayment> {
    return { status: "success", amountMinor: 0, currency: "NGN", reference, raw: { mock: true } };
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    return { status: "success", providerRef: `mock_refund_${input.reference}_${newId().slice(0, 8)}` };
  }

  verifyWebhookSignature(): boolean {
    return true;
  }
}

/**
 * Network budget for a single provider call. A hung provider must fail fast
 * rather than pin a request handler (verify) or a worker slot (webhook apply)
 * indefinitely; the caller then retries on the durable queue.
 */
export const DEFAULT_PROVIDER_TIMEOUT_MS = 15_000;

/**
 * Live Paystack adapter (NGN collections, refunds, webhooks). `baseUrl` and
 * `timeoutMs` are injectable so the sandbox suite can point the *real* adapter
 * at a local fake Paystack (see `test/unit/provider-sandbox.test.ts`) without a
 * network or a live key.
 */
export class PaystackPaymentProvider implements PaymentProvider {
  readonly name = "paystack";
  private readonly secretKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(secretKey: string, baseUrl = "https://api.paystack.co", timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS) {
    this.secretKey = secretKey;
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.timeoutMs = timeoutMs;
  }

  async initialize(input: InitializePaymentInput): Promise<InitializePaymentResult> {
    const res = await fetch(`${this.baseUrl}/transaction/initialize`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: input.email,
        amount: input.amountMinor,
        currency: input.currency,
        reference: input.reference,
        callback_url: input.callbackUrl,
        metadata: input.metadata,
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    const json = (await res.json()) as {
      status: boolean;
      message: string;
      data?: { reference: string; authorization_url: string; access_code: string };
    };
    if (!res.ok || !json.status || !json.data) {
      throw new Error(`Paystack initialize failed: ${json.message ?? res.status}`);
    }
    return {
      providerRef: json.data.reference,
      authorizationUrl: json.data.authorization_url,
      accessCode: json.data.access_code,
    };
  }

  async verify(reference: string): Promise<VerifiedPayment> {
    const res = await fetch(`${this.baseUrl}/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${this.secretKey}` },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const json = (await res.json()) as {
      status: boolean;
      data?: { status: string; amount: number; currency: string; reference: string };
    };
    if (!res.ok || !json.status || !json.data) {
      throw new Error(`Paystack verify failed for ${reference}`);
    }
    const status: VerifiedPayment["status"] =
      json.data.status === "success" ? "success" : json.data.status === "failed" ? "failed" : "pending";
    return {
      status,
      amountMinor: json.data.amount,
      currency: json.data.currency,
      reference: json.data.reference,
      raw: json.data,
    };
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    try {
      const res = await fetch(`${this.baseUrl}/refund`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.secretKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ transaction: input.reference, amount: input.amountMinor }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      const json = (await res.json()) as { status: boolean; data?: { id?: number }; message?: string };
      if (!res.ok || !json.status) return { status: "failed", error: json.message ?? `HTTP ${res.status}` };
      return { status: "success", providerRef: json.data?.id ? String(json.data.id) : undefined };
    } catch (err) {
      return { status: "failed", error: err instanceof Error ? err.message : String(err) };
    }
  }

  verifyWebhookSignature(rawBody: string, signature: string | undefined): boolean {
    if (!signature) return false;
    const secret = env.PAYSTACK_WEBHOOK_SECRET || this.secretKey;
    const expected = createHmac("sha512", secret).update(rawBody).digest("hex");
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }
}

let provider: PaymentProvider | null = null;

export function getPaymentProvider(): PaymentProvider {
  if (provider) return provider;

  // Presentation Mode never touches a live gateway or a real charge, even if
  // live credentials happen to be present in the environment.
  if (isPresentation) {
    provider = new MockPaymentProvider();
    return provider;
  }

  if (env.PAYMENTS_PROVIDER === "paystack") {
    if (!env.PAYSTACK_SECRET_KEY) {
      // eslint-disable-next-line no-console
      console.warn("[payments] Paystack selected but PAYSTACK_SECRET_KEY missing — falling back to mock");
      provider = new MockPaymentProvider();
    } else {
      provider = new PaystackPaymentProvider(env.PAYSTACK_SECRET_KEY);
    }
  } else {
    provider = new MockPaymentProvider();
  }
  return provider;
}
