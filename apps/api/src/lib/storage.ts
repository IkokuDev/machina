import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { badRequest } from "@abuja/shared";
import { env } from "../env.js";

/**
 * Local, filesystem-backed object store. It is intentionally a thin stand-in
 * for an S3-compatible bucket so the same `Asset.storageKey` contract holds in
 * every environment (brief §8: never store binaries in Postgres).
 */

function uploadsRoot(): string {
  return path.resolve(process.cwd(), env.UPLOADS_DIR);
}

/** Reject path traversal — a storage key is always a single flat file name. */
function safeKey(storageKey: string): string {
  const base = path.basename(storageKey);
  if (base !== storageKey || base.length === 0 || base === "." || base === "..") {
    throw badRequest("Invalid storage key");
  }
  return base;
}

export interface PersistedUpload {
  storageKey: string;
  sizeBytes: bigint;
  checksum: string;
}

/** Decode a base64 payload, write it to disk and return its storage metadata. */
export async function persistUpload(fileName: string, dataBase64: string): Promise<PersistedUpload> {
  const buffer = Buffer.from(dataBase64, "base64");
  if (buffer.length === 0) throw badRequest("Uploaded file is empty");
  if (buffer.length > env.MAX_UPLOAD_BYTES) {
    throw badRequest(`Uploaded file exceeds the ${Math.round(env.MAX_UPLOAD_BYTES / 1024 / 1024)}MB limit`);
  }

  const ext = path.extname(fileName).slice(0, 12).replace(/[^.\w]/g, "");
  const storageKey = `${randomUUID()}${ext}`;

  await mkdir(uploadsRoot(), { recursive: true });
  await writeFile(path.join(uploadsRoot(), storageKey), buffer);

  return {
    storageKey,
    sizeBytes: BigInt(buffer.length),
    checksum: createHash("sha256").update(buffer).digest("hex"),
  };
}

export async function readUpload(storageKey: string): Promise<Buffer> {
  return readFile(path.join(uploadsRoot(), safeKey(storageKey)));
}
