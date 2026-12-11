import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { access, constants, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { badRequest } from "@abuja/shared";
import { env, storageKeyPrefix } from "../../env.js";
import type { PutObjectInput, SignedUrlOptions, StorageHealth, StorageProvider } from "./types.js";

/**
 * Filesystem-backed provider for local development. It mirrors the S3 contract
 * exactly, including signed URLs: because a local disk has no presigning, we
 * mint an HMAC-signed, expiring token and serve it from
 * `GET /v1/storage/objects/:key`. The download route verifies the token, so
 * access control behaves the same as a presigned S3 URL.
 */

const TOKEN_CONTEXT = "abuja-storage-url";
const MAX_KEY_LENGTH = 512;
/** One path segment: starts with an alphanumeric and carries no separators. */
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function uploadsRoot(): string {
  return path.resolve(process.cwd(), env.UPLOADS_DIR);
}

/**
 * Validate a storage key. A key is a relative object path built from safe
 * segments — it can never be absolute, contain traversal (`..`), a backslash,
 * a NUL byte, an empty segment or a leading dot, so it cannot escape the
 * uploads root or reach an unintended bucket. A flat single-segment key (the
 * historical format) remains valid.
 */
export function safeStorageKey(storageKey: string): string {
  if (
    typeof storageKey !== "string" ||
    storageKey.length === 0 ||
    storageKey.length > MAX_KEY_LENGTH ||
    storageKey.startsWith("/") ||
    storageKey.includes("\\") ||
    storageKey.includes("\0")
  ) {
    throw badRequest("Invalid storage key");
  }
  const segments = storageKey.split("/");
  for (const segment of segments) {
    // Rejects "", ".", ".." and any segment with an unexpected character.
    if (!SAFE_SEGMENT.test(segment) || segment === "." || segment === "..") {
      throw badRequest("Invalid storage key");
    }
  }
  return storageKey;
}

function sign(storageKey: string, expiresAt: number, contentType: string): string {
  return createHmac("sha256", env.JWT_SECRET)
    .update(`${TOKEN_CONTEXT}\n${storageKey}\n${expiresAt}\n${contentType}`)
    .digest("hex");
}

/** Verify a local signed-URL token. Returns true only when the signature and
 * expiry both check out. */
export function verifyLocalToken(
  storageKey: string,
  expiresAt: number,
  signature: string,
  contentType = "",
): boolean {
  if (!Number.isFinite(expiresAt) || expiresAt * 1000 < Date.now()) return false;
  const expected = sign(storageKey, expiresAt, contentType);
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function localSignedUrl(
  storageKey: string,
  opts?: SignedUrlOptions,
): string {
  const ttlSeconds = opts?.ttlSeconds ?? env.STORAGE_SIGNED_URL_TTL_SECONDS;
  const contentType = opts?.contentType ?? "";
  const expiresAt = Math.floor((Date.now() + ttlSeconds * 1000) / 1000);
  const signature = sign(storageKey, expiresAt, contentType);
  const base = env.API_PUBLIC_URL.replace(/\/$/, "");
  const params = new URLSearchParams({ exp: String(expiresAt), sig: signature });
  if (contentType) params.set("ct", contentType);
  return `${base}/v1/storage/objects/${encodeURIComponent(storageKey)}?${params.toString()}`;
}

export class LocalStorageProvider implements StorageProvider {
  readonly driver = "local" as const;

  async put(input: PutObjectInput): Promise<void> {
    // A key may be a nested object path (env-prefixed), so create its parent
    // directory before writing. The key is validated first, so `join` cannot
    // escape the uploads root.
    const target = path.join(uploadsRoot(), safeStorageKey(input.storageKey));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, input.data);
  }

  async get(storageKey: string): Promise<Buffer> {
    return readFile(path.join(uploadsRoot(), safeStorageKey(storageKey)));
  }

  async delete(storageKey: string): Promise<void> {
    await rm(path.join(uploadsRoot(), safeStorageKey(storageKey)), { force: true });
  }

  async signedUrl(storageKey: string, opts?: SignedUrlOptions): Promise<string> {
    return localSignedUrl(storageKey, opts);
  }

  async check(): Promise<StorageHealth> {
    try {
      await mkdir(uploadsRoot(), { recursive: true });
      await access(uploadsRoot(), constants.W_OK);
      return { driver: this.driver, ok: true, detail: uploadsRoot() };
    } catch (err) {
      return { driver: this.driver, ok: false, detail: (err as Error).message };
    }
  }
}

/** A collision-resistant, flat storage key that preserves a safe extension. */
export function newStorageKey(fileName: string): string {
  const ext = path.extname(fileName).slice(0, 12).replace(/[^.\w]/g, "").toLowerCase();
  return `${randomUUID()}${ext}`;
}

/**
 * Build a storage key for a new object, applying the configured environment
 * prefix and a category segment so one bucket can hold several environments and
 * document classes without collisions:
 *
 *   <STORAGE_KEY_PREFIX><category>/<uuid><ext>
 *   e.g. production/document/3f2b…-….pdf
 *
 * The prefix defaults to empty (flat keys, the historical format). `category`
 * is the upload `kind` lower-cased; an empty category is omitted.
 */
export function buildStorageKey(fileName: string, category?: string): string {
  const leaf = newStorageKey(fileName);
  const categorySegment =
    category && SAFE_SEGMENT.test(category.toLowerCase()) ? `${category.toLowerCase()}/` : "";
  return `${storageKeyPrefix}${categorySegment}${leaf}`;
}
