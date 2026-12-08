import { z } from "zod";

/**
 * Environment contract. Fail fast at boot rather than discovering a missing
 * secret halfway through a payment flow.
 *
 * `APP_ENV` selects the deployment profile (local / staging / production) and is
 * deliberately separate from `NODE_ENV`, so a staging deployment can still run
 * optimised (`NODE_ENV=production`) code while remaining clearly "not live".
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ENV: z.enum(["local", "staging", "production"]).default("local"),
  /**
   * Explicit application behaviour switch, deliberately separate from both
   * `APP_ENV` (deployment profile) and `NODE_ENV` (runtime mode).
   *   - `standard`     — the real path (development / staging / production).
   *   - `presentation` — a temporary, clearly-labelled demo mode that disables
   *                      external object storage, real KYC uploads, live
   *                      payments and outbound messaging, and serves synthetic
   *                      demo data. It is never enabled implicitly (a missing
   *                      variable resolves to `standard`), and the fail-closed
   *                      guard below refuses to boot it in production.
   */
  APP_MODE: z.enum(["standard", "presentation"]).default("standard"),
  SERVICE_NAME: z.string().default("abuja-machinery-api"),
  // Build identity, surfaced on /health and the observability board so a running
  // deploy can be matched to the commit that was released (Workstream A / §2).
  APP_VERSION: z.string().default("0.1.0"),
  APP_COMMIT: z.string().default("unknown"),
  APP_BUILD_TIME: z.string().optional(),

  API_HOST: z.string().default("0.0.0.0"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  API_PUBLIC_URL: z.string().url().default("http://localhost:4000"),
  WEB_PUBLIC_URL: z.string().url().default("http://localhost:3000"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),

  // Reverse-proxy posture. Rate-limit keys and client IPs derive from
  // X-Forwarded-For, which a client can forge unless it is set by a trusted hop.
  // `false` when the API is directly internet-facing; `true` behind a single
  // trusted load balancer; otherwise a comma-separated CIDR/IP allow-list that
  // Fastify treats as the trusted hops. Defaults to `true` so the local dev
  // proxy keeps working, but production should pin it to the real topology.
  TRUST_PROXY: z.string().default("true"),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  // Object storage for uploaded photos, KYC documents & evidence (Workstream C).
  // `local` writes to UPLOADS_DIR on disk (dev); `s3` targets any S3-compatible
  // bucket (AWS S3, Cloudflare R2, MinIO) and serves expiring signed URLs.
  OBJECT_STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  UPLOADS_DIR: z.string().default("./uploads"),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(8 * 1024 * 1024),
  /** Lifetime of a signed download URL. Keep short: URLs are bearer tokens. */
  STORAGE_SIGNED_URL_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  /** Comma-separated MIME allow-list override; empty uses the built-in set. */
  STORAGE_ALLOWED_MIME: z.string().optional(),
  /** Malware/file-type scanner: `signature` (built-in) or `none`. */
  STORAGE_SCANNER: z.enum(["signature", "none"]).default("signature"),

  // S3-compatible backend (used when OBJECT_STORAGE_DRIVER=s3).
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default("auto"),
  S3_ENDPOINT: z.string().url().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  /** MinIO/R2 need path-style addressing; AWS S3 uses virtual-host style. */
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),

  JWT_SECRET: z.string().min(16, "JWT_SECRET must be at least 16 characters"),
  JWT_EXPIRES_IN: z.string().default("12h"),
  OTP_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  OTP_LENGTH: z.coerce.number().int().min(4).max(8).default(6),
  OTP_DEV_ECHO: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),

  NOTIFICATIONS_PROVIDER: z.enum(["twilio", "console"]).default("console"),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_WHATSAPP_FROM: z.string().optional(),
  TWILIO_SMS_FROM: z.string().optional(),

  // Low-bandwidth / offline check-in (Workstream J). A synced check-in whose
  // device capture time predates its arrival by more than this window is
  // flagged `lateSync` for review. The inbound SMS webhook is HMAC-SHA256
  // signed over the raw body with this secret when it is set.
  CHECKIN_LATE_SYNC_HOURS: z.coerce.number().int().nonnegative().default(24),
  SMS_WEBHOOK_SECRET: z.string().optional(),

  PAYMENTS_PROVIDER: z.enum(["paystack", "mock"]).default("mock"),
  PAYSTACK_SECRET_KEY: z.string().optional(),
  PAYSTACK_PUBLIC_KEY: z.string().optional(),
  PAYSTACK_WEBHOOK_SECRET: z.string().optional(),
  /**
   * Max bytes accepted on the public payment-webhook body. The provider posts
   * small JSON payloads; a tight cap rejects oversized floods before parsing
   * (the endpoint is unauthenticated and only signature-gated).
   */
  WEBHOOK_MAX_BYTES: z.coerce.number().int().positive().default(64 * 1024),

  // Financial dual control (Workstream F). A payout release or refund at or
  // above this amount (minor units) must be approved by a *different* user
  // before it can be executed. 50_000_000 kobo = ₦500,000.
  FINANCE_APPROVAL_THRESHOLD_MINOR: z.coerce.number().int().nonnegative().default(50_000_000),
  /** Tolerance (minor units) allowed between a provider payment and the amount due. */
  PAYMENT_AMOUNT_TOLERANCE_MINOR: z.coerce.number().int().nonnegative().default(0),
  /**
   * Admin controls. A reconciliation item at or above this amount (minor units)
   * is surfaced as a "high-value exception" on the finance console and feeds the
   * deterministic suspicious-action rules. 20_000_000 kobo = ₦200,000.
   */
  RECONCILIATION_HIGH_VALUE_MINOR: z.coerce.number().int().nonnegative().default(20_000_000),

  ANALYTICS_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),

  // Observability (Workstream H). `GET /metrics` exposes Prometheus text; when
  // METRICS_TOKEN is set the scrape must present it as a bearer token. The alert
  // webhook receives a POST when the operational board has a critical signal.
  METRICS_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  METRICS_TOKEN: z.string().optional(),
  ALERT_WEBHOOK_URL: z.string().url().optional(),
  ALERT_WEBHOOK_SECRET: z.string().optional(),
  // Error tracking (§7). Server errors (5xx) are always logged and counted; when
  // this webhook is set they are also POSTed to a Sentry-class collector. The
  // delivery is signed with ERROR_TRACKING_SECRET (`x-error-signature`) when set.
  ERROR_TRACKING_WEBHOOK_URL: z.string().url().optional(),
  ERROR_TRACKING_SECRET: z.string().optional(),
  /** Max error reports dispatched per rolling minute, per process (outage guard). */
  ERROR_TRACKING_MAX_PER_MIN: z.coerce.number().int().positive().default(60),

  // Geospatial (Workstream E). `manual` is fully offline (database gazetteer +
  // haversine routing); `google`/`mapbox` call a live provider when a key is set
  // and fall back to the offline estimate otherwise. GEO_ROAD_FACTOR scales the
  // straight-line distance to approximate driving distance for the manual driver.
  GEO_PROVIDER: z.enum(["manual", "google", "mapbox"]).default("manual"),
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  MAPBOX_ACCESS_TOKEN: z.string().optional(),
  GEO_ROAD_FACTOR: z.coerce.number().positive().default(1.3),

  // Document-expiry alerting (pilot hardening, Part 5). The recurring sweep
  // classifies every supplier compliance document and operator credential into
  // these named warning windows (in days, plus "already expired"). Widen or
  // narrow them per pilot without touching code.
  DOCUMENT_EXPIRY_WARN_DAYS_30: z.coerce.number().int().positive().default(30),
  DOCUMENT_EXPIRY_WARN_DAYS_14: z.coerce.number().int().positive().default(14),
  DOCUMENT_EXPIRY_WARN_DAYS_7: z.coerce.number().int().positive().default(7),

  // Background jobs (Workstream B). Set JOBS_WORKER_ENABLED=false to run the
  // API without an embedded worker (e.g. when a dedicated worker process runs).
  JOBS_WORKER_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  JOBS_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(2000),
  JOBS_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(5),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("\n");
  // eslint-disable-next-line no-console
  console.error(`Invalid environment configuration:\n${issues}`);
  process.exit(1);
}

export const env = parsed.data;

export const isProduction = env.APP_ENV === "production" || env.NODE_ENV === "production";
export const isStaging = env.APP_ENV === "staging";
export const isTest = env.NODE_ENV === "test";
/** True whenever we are running somewhere other than a developer machine. */
export const isDeployed = isProduction || isStaging;
/**
 * Presentation / demo mode (see `APP_MODE`). Selected only by an explicit
 * flag; a missing variable resolves to `standard`. The guard below refuses to
 * boot it in production, and the storage/payment/notification adapters switch
 * to synthetic, credential-free implementations when it is on.
 */
export const isPresentation = env.APP_MODE === "presentation";

export const corsOrigins = env.CORS_ORIGINS.split(",")
  .map((o) => o.trim())
  .filter(Boolean);

/**
 * Fastify `trustProxy` value. `true`/`false` map to booleans; anything else is
 * passed through verbatim so a comma-separated CIDR/IP allow-list reaches
 * Fastify unchanged. Pinning this to the real topology is what keeps
 * X-Forwarded-For (and therefore rate-limit keys) unspoofable.
 */
export const trustProxy: boolean | string =
  env.TRUST_PROXY === "true" ? true : env.TRUST_PROXY === "false" ? false : env.TRUST_PROXY;

/**
 * Startup guard rails (Workstream A). In production every problem is fatal; in
 * staging provider-credential gaps are fatal but cosmetic drift is a warning; on
 * a local machine everything is a warning so day-to-day development stays easy.
 */
const fatal: string[] = [];
const warnings: string[] = [];

// Presentation Mode is a demo-only capability. Refuse to start if it is ever
// combined with a production environment, so a demo build can never be mistaken
// for — or silently weaken — the live path. This is the single most important
// safety property of the mode (see docs/operations/environment-matrix.md).
if (isPresentation && isProduction) {
  fatal.push(
    "APP_MODE=presentation must never run in production; unset it or set APP_MODE=standard",
  );
}

if (isProduction) {
  if (/change[-_]?me|please[-_]?use/i.test(env.JWT_SECRET)) {
    fatal.push("JWT_SECRET is still the placeholder value");
  }
  if (env.OTP_DEV_ECHO) fatal.push("OTP_DEV_ECHO must be false in production");
  if (corsOrigins.some((o) => /localhost|127\.0\.0\.1/.test(o))) {
    fatal.push("CORS_ORIGINS must not contain localhost in production");
  }
  if (!env.API_PUBLIC_URL.startsWith("https://")) fatal.push("API_PUBLIC_URL must use https in production");
  if (env.PAYMENTS_PROVIDER === "mock") fatal.push("PAYMENTS_PROVIDER must not be 'mock' in production");
  if (env.NOTIFICATIONS_PROVIDER === "console") {
    fatal.push("NOTIFICATIONS_PROVIDER must not be 'console' in production");
  }
  if (env.OBJECT_STORAGE_DRIVER === "local") {
    fatal.push("OBJECT_STORAGE_DRIVER must not be 'local' in production");
  }
}

// Provider credentials: fatal when deployed, warning locally. In Presentation
// Mode the live providers are ignored entirely (synthetic adapters are used),
// so a missing credential is neither fatal nor relevant — never a boot blocker.
const providerTarget = isPresentation ? warnings : isDeployed ? fatal : warnings;

// Surface the fact that Presentation Mode overrides any live provider selection,
// so an operator who set paystack/twilio/s3 by habit sees why nothing changed.
if (isPresentation) {
  if (env.PAYMENTS_PROVIDER !== "mock") {
    warnings.push("APP_MODE=presentation ignores live payments; the simulated provider is used");
  }
  if (env.NOTIFICATIONS_PROVIDER !== "console") {
    warnings.push("APP_MODE=presentation ignores live messaging; the console capture provider is used");
  }
  if (env.OBJECT_STORAGE_DRIVER !== "local") {
    warnings.push("APP_MODE=presentation ignores external object storage; the synthetic provider is used");
  }
}
if (env.PAYMENTS_PROVIDER === "paystack" && !env.PAYSTACK_SECRET_KEY) {
  providerTarget.push("PAYSTACK_SECRET_KEY is required when PAYMENTS_PROVIDER=paystack");
}
if (
  env.NOTIFICATIONS_PROVIDER === "twilio" &&
  (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN)
) {
  providerTarget.push("Twilio credentials are required when NOTIFICATIONS_PROVIDER=twilio");
}
if (env.OBJECT_STORAGE_DRIVER === "s3" && !env.S3_BUCKET) {
  providerTarget.push("S3_BUCKET is required when OBJECT_STORAGE_DRIVER=s3");
}
if (
  env.OBJECT_STORAGE_DRIVER === "s3" &&
  (!env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY)
) {
  // Allowed when the runtime supplies credentials via an instance role; flagged
  // so a misconfigured deployment is visible rather than silently anonymous.
  providerTarget.push(
    "S3_ACCESS_KEY_ID/S3_SECRET_ACCESS_KEY are unset; relying on ambient (instance-role) credentials",
  );
}
if (isDeployed && env.STORAGE_SCANNER === "none") {
  warnings.push("STORAGE_SCANNER=none disables malware scanning; enable it for production");
}
// Geospatial: a selected live provider without its credential silently degrades
// to the offline estimate. Fatal when deployed, a warning locally.
if (env.GEO_PROVIDER === "google" && !env.GOOGLE_MAPS_API_KEY) {
  providerTarget.push("GOOGLE_MAPS_API_KEY is required when GEO_PROVIDER=google");
}
if (env.GEO_PROVIDER === "mapbox" && !env.MAPBOX_ACCESS_TOKEN) {
  providerTarget.push("MAPBOX_ACCESS_TOKEN is required when GEO_PROVIDER=mapbox");
}
// Observability: an unauthenticated `/metrics` is a minor information leak, and
// an unsigned alert webhook can be spoofed. Both are warnings, not fatal, so a
// pilot is not blocked, but they are surfaced loudly.
if (isDeployed && env.METRICS_ENABLED && !env.METRICS_TOKEN) {
  warnings.push("METRICS_TOKEN is unset; /metrics is publicly scrappable when deployed");
}
if (env.ALERT_WEBHOOK_URL && !env.ALERT_WEBHOOK_SECRET) {
  warnings.push("ALERT_WEBHOOK_SECRET is unset; alert deliveries are not signed");
}
// Error tracking (§7). An unsigned error sink can be spoofed, and a deployed
// environment with no sink means server errors never leave the box. Both are
// warnings, not fatal, so a pilot is not blocked but the gap is surfaced loudly.
if (env.ERROR_TRACKING_WEBHOOK_URL && !env.ERROR_TRACKING_SECRET) {
  warnings.push("ERROR_TRACKING_SECRET is unset; error reports are not signed");
}
if (isDeployed && !env.ERROR_TRACKING_WEBHOOK_URL) {
  warnings.push(
    "ERROR_TRACKING_WEBHOOK_URL is unset; server errors are logged but not shipped to an error tracker",
  );
}
// Low-bandwidth SMS fallback writes check-ins from an unauthenticated caller. With
// no secret the route refuses all traffic rather than trust it, so this is a
// "feature off" warning rather than a hole.
if (!env.SMS_WEBHOOK_SECRET) {
  warnings.push("SMS_WEBHOOK_SECRET is unset; the inbound SMS check-in webhook is disabled");
}
// Reverse-proxy posture: trusting every hop lets a client forge its own IP and
// therefore its rate-limit bucket. Fine behind exactly one trusted LB; surfaced
// so an operator pins it to the real topology.
if (isProduction && env.TRUST_PROXY === "true") {
  warnings.push("TRUST_PROXY=true trusts every hop; pin it to the real load balancer / CIDR set");
}

if (warnings.length > 0) {
  // eslint-disable-next-line no-console
  console.warn(`[env] configuration warnings:\n${warnings.map((w) => `  - ${w}`).join("\n")}`);
}

if (fatal.length > 0) {
  // eslint-disable-next-line no-console
  console.error(`Environment configuration refused to start:\n${fatal.map((p) => `  - ${p}`).join("\n")}`);
  process.exit(1);
}

export type Env = typeof env;
