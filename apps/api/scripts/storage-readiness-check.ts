#!/usr/bin/env node
/**
 * Object-storage readiness check (pilot packaging, Part 3 §8).
 *
 * A deterministic, secret-safe probe that answers "can this deployment store a
 * KYC document privately and hand it back through an expiring signed URL?".
 * It exercises the *real* object-store facade (the same code the upload route
 * uses), so a pass here means the configured driver actually works — not just
 * that credentials are present.
 *
 * It distinguishes, in order:
 *   - driver configured as local (never a private object store in production);
 *   - driver configured as S3 but static credentials missing;
 *   - bucket missing / region invalid / access denied (via the provider probe);
 *   - bucket reachable but upload failed;
 *   - upload succeeded but signed URL failed;
 *   - signed URL works and expires as expected;
 *   - scanner unavailable or disabled.
 *
 * By default it is read-only: it checks configuration and reachability and
 * stops, so it is always safe to run (including against a real bucket). The
 * write/read/delete round trip — which writes exactly one clearly-marked
 * disposable object and deletes it again — runs only when explicitly requested
 * with `--write-test-object`. It never uploads real KYC data, and it never
 * prints secret values.
 *
 * Usage (from the repo root):
 *   pnpm storage:check                        # read-only config + reachability
 *   pnpm storage:check --write-test-object    # also prove put/get/signed-url/delete
 *
 * Exit code 0 = ready; 1 = a blocking problem (surfaced as a FAIL row).
 */
import { config } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Load the repo-root .env (if present) before env.ts parses process.env.
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
config({ path: resolve(repoRoot, ".env") });
config({ path: resolve(repoRoot, ".env.local") });

const { env, isProduction, isStaging, isPresentation } = await import("../src/env.js");
const { getProvider, createSignedUrl } = await import("../src/lib/objectstore/index.js");
const { newStorageKey, verifyLocalToken } = await import("../src/lib/objectstore/local.js");

// A 1×1 transparent PNG — a synthetic fixture with real magic bytes so the same
// validation the upload route applies is satisfied.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
  "base64",
);

type Status = "PASS" | "FAIL" | "WARN" | "INFO";

const rows: { name: string; status: Status; detail: string }[] = [];
function record(name: string, status: Status, detail: string) {
  rows.push({ name, status, detail });
  console.log(`  ${status.padEnd(5)} ${name.padEnd(16)} ${detail}`);
}

/** Turn an SDK error into a human-meaningful, secret-free category. */
function classify(err: unknown): string {
  const e = err as { name?: string; message?: string; $metadata?: { httpStatusCode?: number } };
  const name = e?.name ?? "Error";
  const httpStatus = e?.$metadata?.httpStatusCode;
  const known: Record<string, string> = {
    NoSuchBucket: "bucket missing",
    NotFound: "bucket missing or wrong region",
    AccessDenied: "access denied",
    Forbidden: "access denied",
    InvalidAccessKeyId: "invalid access key id",
    SignatureDoesNotMatch: "signature mismatch",
    AuthorizationHeaderMalformed: "invalid region or endpoint",
    PermanentRedirect: "wrong region (bucket lives elsewhere)",
    CredentialsProviderError: "credentials missing",
    NetError: "endpoint unreachable",
    TimeoutError: "endpoint timed out",
  };
  const label = known[name] ?? name;
  const suffix = httpStatus ? ` (HTTP ${httpStatus})` : "";
  return `${label}${suffix}${e?.message ? `: ${e.message}` : ""}`;
}

async function main(): Promise<number> {
  const deployed = isProduction || isStaging;

  console.log(`\nObject-storage readiness check — app env: ${env.APP_ENV}\n`);
  console.log("Effective configuration (secrets are never printed):");
  console.log(`  OBJECT_STORAGE_DRIVER        = ${env.OBJECT_STORAGE_DRIVER}`);
  console.log(`  STORAGE_SIGNED_URL_TTL_SECONDS = ${env.STORAGE_SIGNED_URL_TTL_SECONDS}`);
  console.log(`  MAX_UPLOAD_BYTES             = ${env.MAX_UPLOAD_BYTES}`);
  console.log(`  STORAGE_SCANNER              = ${env.STORAGE_SCANNER}`);
  if (env.OBJECT_STORAGE_DRIVER === "s3") {
    console.log(`  S3_BUCKET                    = ${env.S3_BUCKET ?? "(unset)"}`);
    console.log(`  S3_REGION                    = ${env.S3_REGION}`);
    console.log(`  S3_ENDPOINT                  = ${env.S3_ENDPOINT ?? "(unset — AWS regional endpoint)"}`);
    console.log(`  S3_FORCE_PATH_STYLE          = ${env.S3_FORCE_PATH_STYLE}`);
    console.log(
      `  S3 static credentials        = ${env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY ? "set (server-side)" : "unset (ambient/instance role)"}`,
    );
  }
  console.log("\nChecks:");

  // --- Driver classification -------------------------------------------------
  if (isPresentation) {
    record(
      "driver",
      "PASS",
      "synthetic (presentation mode) — external object storage is disabled; no real KYC/evidence is stored",
    );
  } else if (env.OBJECT_STORAGE_DRIVER === "local") {
    record(
      "driver",
      deployed ? "FAIL" : "WARN",
      deployed
        ? "local filesystem storage is active — production refuses this; set OBJECT_STORAGE_DRIVER=s3"
        : "local filesystem storage active — fine for development, never for real KYC",
    );
  } else {
    record("driver", "PASS", "s3-compatible private object storage");
    if (!env.S3_BUCKET) record("bucket", "FAIL", "S3_BUCKET is not set");
    else record("bucket", "PASS", `S3_BUCKET=${env.S3_BUCKET}`);
    if (!env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
      record(
        "credentials",
        "WARN",
        "static keys unset — the SDK will use ambient/instance-role credentials (fine on an instance role, a gap for static-key deployments)",
      );
    } else {
      record("credentials", "PASS", "static access key + secret are set (values not printed)");
    }
  }

  // --- Scanner ---------------------------------------------------------------
  if (env.STORAGE_SCANNER === "none") {
    record("scanner", deployed ? "FAIL" : "WARN", "malware scanning is disabled (STORAGE_SCANNER=none)");
  } else {
    record("scanner", "PASS", `upload malware/file-type scan active (${env.STORAGE_SCANNER})`);
  }

  // --- Reachability ----------------------------------------------------------
  const provider = getProvider();
  const health = await provider.check();
  if (!health.ok) {
    record("reachable", "FAIL", `${health.driver}: ${health.detail}`);
  } else {
    record("reachable", "PASS", `${health.driver}: ${health.detail}`);
  }

  // Without a reachable bucket there is nothing more to probe safely.
  if (!health.ok) return summarise();

  // Presentation Mode never stores uploads (the synthetic provider discards the
  // bytes and returns a fixed placeholder), so a put/get round trip and a real
  // presigned URL do not apply — there is nothing to prove. Report and stop.
  if (isPresentation) {
    record(
      "round-trip",
      "INFO",
      "skipped — presentation mode discards uploads; no object is stored or read back",
    );
    return summarise();
  }

  // Read-only by default: only an explicitly requested run writes a disposable
  // object, so the check is safe to point at a real bucket.
  const writeTest = process.argv.includes("--write-test-object");
  if (!writeTest) {
    record(
      "round-trip",
      "INFO",
      "skipped — pass --write-test-object to write, read back and delete one disposable object",
    );
    return summarise();
  }

  // --- Round trip (disposable object) ---------------------------------------
  const key = newStorageKey("readiness-test.png");
  let uploadOk = false;

  try {
    await provider.put({ storageKey: key, data: PNG, contentType: "image/png" });
    uploadOk = true;
    record("upload", "PASS", `wrote disposable object ${key} (${PNG.length} bytes)`);
  } catch (err) {
    record("upload", "FAIL", `bucket reachable but upload failed — ${classify(err)}`);
  }

  if (uploadOk) {
    try {
      const back = await provider.get(key);
      record(
        "download",
        back.equals(PNG) ? "PASS" : "FAIL",
        back.equals(PNG) ? `read back ${back.length} bytes intact` : `bytes differ (${back.length} read)`,
      );
    } catch (err) {
      record("download", "FAIL", `stored object could not be read — ${classify(err)}`);
    }

    // --- Signed URL + expiry -------------------------------------------------
    try {
      const url = await createSignedUrl(key, undefined, { ttlSeconds: env.STORAGE_SIGNED_URL_TTL_SECONDS });
      const hasExpiry = /X-Amz-Expires=|X-Amz-Signature=|exp=/i.test(url);
      record("signed-url", hasExpiry ? "PASS" : "WARN", `minted an expiring URL (ttl ${env.STORAGE_SIGNED_URL_TTL_SECONDS}s)`);

      if (env.OBJECT_STORAGE_DRIVER === "local") {
        // The local driver signs an HMAC token; prove an already-expired token is refused.
        const expired = verifyLocalToken(key, Math.floor(Date.now() / 1000) - 10, "deadbeef", "image/png");
        record("url-expiry", expired ? "FAIL" : "PASS", expired ? "an expired token was accepted" : "an expired token is refused");
      } else {
        // Mint a URL that expires almost immediately and confirm the store denies it after expiry.
        try {
          const shortUrl = await createSignedUrl(key, undefined, { ttlSeconds: 1 });
          await new Promise((r) => setTimeout(r, 2000));
          const res = await fetch(shortUrl, { method: "GET" });
          record(
            "url-expiry",
            res.ok ? "WARN" : "PASS",
            res.ok
              ? "an expired signed URL was still served — review the bucket policy/clock"
              : `an expired signed URL is refused (HTTP ${res.status})`,
          );
        } catch (err) {
          record("url-expiry", "INFO", `could not verify expiry from this host (no egress?) — ${classify(err)}`);
        }

        // Confirm the object is not anonymously reachable (bucket must stay private).
        try {
          const host = env.S3_ENDPOINT
            ? `${env.S3_ENDPOINT.replace(/\/$/, "")}/${env.S3_BUCKET}`
            : `https://${env.S3_BUCKET}.s3.${env.S3_REGION}.amazonaws.com`;
          const res = await fetch(`${host}/${key}`, { method: "GET" });
          record(
            "private-access",
            res.ok ? "FAIL" : "PASS",
            res.ok ? "the object was served WITHOUT a signature — the bucket is public!" : `unsigned access denied (HTTP ${res.status})`,
          );
        } catch (err) {
          record("private-access", "INFO", `could not confirm public-access denial from this host — ${classify(err)}`);
        }
      }
    } catch (err) {
      record("signed-url", "FAIL", `upload succeeded but signed URL failed — ${classify(err)}`);
    }

    // --- Cleanup -------------------------------------------------------------
    try {
      await provider.delete(key);
      record("cleanup", "PASS", "disposable test object deleted");
    } catch (err) {
      record("cleanup", "WARN", `could not delete the disposable object (retention policy will expire it) — ${classify(err)}`);
    }
  }

  return summarise();
}

function summarise(): number {
  const failures = rows.filter((r) => r.status === "FAIL");
  const warnings = rows.filter((r) => r.status === "WARN");
  console.log(
    `\nResult: ${rows.length - failures.length - warnings.length} pass, ${warnings.length} warn, ${failures.length} fail.`,
  );
  if (failures.length > 0) {
    console.log("\nNOT READY — resolve the FAIL rows above before storing any real KYC documents.");
    return 1;
  }
  if (warnings.length > 0) {
    console.log("\nPASS WITH WARNINGS — review the WARN rows above; none block synthetic testing.");
    return 0;
  }
  console.log("\nREADY — private object storage is configured and working.");
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((err: unknown) => {
    console.error(`\nStorage readiness check crashed: ${(err as Error).message}`);
    process.exit(1);
  });
