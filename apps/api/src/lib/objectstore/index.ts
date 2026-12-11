import { createHash } from "node:crypto";
import { badRequest } from "@abuja/shared";
import type { StorageDriver, SignedUrlOptions, StorageHealth, StorageProvider } from "./types.js";
import { LocalStorageProvider, buildStorageKey } from "./local.js";
import { S3StorageProvider } from "./s3.js";
import { PresentationStorageProvider } from "./presentation.js";
import { validateUpload } from "./validate.js";
import { getScanner, type ScanStatus } from "./scan.js";
import { env, isPresentation } from "../../env.js";

/**
 * Object-storage facade (Workstream C). Business code calls these functions and
 * never touches a driver directly, so the backend is a deployment decision, not
 * a code change. A mixed state is supported: each `Asset` records the provider
 * it was written to, and reads/deletes honour that per-row provider.
 */

export type { StorageDriver, StorageHealth, StorageProvider, SignedUrlOptions } from "./types.js";
export { localSignedUrl, safeStorageKey, verifyLocalToken } from "./local.js";
export { allowedMimeTypes, sniffMime } from "./validate.js";
export type { ScanStatus } from "./scan.js";

const providers = new Map<StorageDriver, StorageProvider>();
/** Single synthetic provider used whenever Presentation Mode is on. */
const presentationProvider = new PresentationStorageProvider();

export function getProvider(driver: StorageDriver = env.OBJECT_STORAGE_DRIVER): StorageProvider {
  // Presentation Mode always resolves to the synthetic adapter, regardless of
  // the configured driver, so no upload is ever written to disk or a bucket.
  if (isPresentation) return presentationProvider;
  let provider = providers.get(driver);
  if (!provider) {
    provider = driver === "s3" ? new S3StorageProvider() : new LocalStorageProvider();
    providers.set(driver, provider);
  }
  return provider;
}

export interface PersistedUpload {
  storageKey: string;
  sizeBytes: bigint;
  checksum: string;
  provider: StorageDriver;
  mimeType: string;
  scanStatus: ScanStatus;
  scanDetail?: string;
}

/**
 * Validate, scan and persist an upload. The returned metadata is what the
 * caller stores on the `Asset` row: the storage key, the provider that holds
 * it, and the scan verdict (a failed scan should never be served).
 */
export async function persistUpload(input: {
  fileName: string;
  dataBase64: string;
  declaredMime: string;
  kind: string;
}): Promise<PersistedUpload> {
  // Presentation Mode: never decode, hash or store the submitted bytes. The
  // upload-shaped flow still succeeds with a synthetic, metadata-only record so
  // the demo can progress, but no real identity document is retained and no
  // write reaches disk or a bucket.
  if (isPresentation) {
    return {
      storageKey: buildStorageKey(input.fileName, input.kind),
      sizeBytes: 0n,
      checksum: "demo",
      provider: "demo",
      mimeType: input.declaredMime,
      scanStatus: "SKIPPED",
      scanDetail: "Presentation Mode — upload not stored",
    };
  }

  const { buffer, mimeType } = validateUpload(input);
  const scan = await getScanner().scan(buffer, { fileName: input.fileName, mimeType });

  // An infected upload is rejected outright and never written to the bucket.
  if (scan.status === "INFECTED") {
    throw badRequest(`Upload rejected by the malware scanner: ${scan.detail ?? "infected"}`);
  }

  const storageKey = buildStorageKey(input.fileName, input.kind);
  const provider = getProvider();
  await provider.put({ storageKey, data: buffer, contentType: mimeType });

  return {
    storageKey,
    sizeBytes: BigInt(buffer.length),
    checksum: createHash("sha256").update(buffer).digest("hex"),
    provider: provider.driver,
    mimeType,
    scanStatus: scan.status,
    scanDetail: scan.detail,
  };
}

export async function readUpload(storageKey: string, driver?: StorageDriver): Promise<Buffer> {
  return getProvider(driver).get(storageKey);
}

export async function deleteUpload(storageKey: string, driver?: StorageDriver): Promise<void> {
  return getProvider(driver).delete(storageKey);
}

/** An expiring, self-authorising URL for direct object access. */
export async function createSignedUrl(
  storageKey: string,
  driver?: StorageDriver,
  opts?: SignedUrlOptions,
): Promise<string> {
  return getProvider(driver).signedUrl(storageKey, opts);
}

/** Readiness probe for the uploads backend (db/storage/payments health board). */
export async function checkStorage(): Promise<StorageHealth> {
  return getProvider().check();
}
