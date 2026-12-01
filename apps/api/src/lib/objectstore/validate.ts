import { badRequest } from "@abuja/shared";
import { env } from "../../env.js";

/**
 * Upload validation (Workstream C). A declared MIME type is a claim, not a
 * fact, so we sniff the leading magic bytes and require the claim to agree.
 * Only a fixed allow-list of media/document types is accepted: this is the
 * first line of defence that stops an "image" from being an executable.
 */

const DEFAULT_ALLOWED_MIME = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
  "video/mp4",
  "video/quicktime",
];

export const allowedMimeTypes: ReadonlySet<string> = new Set(
  env.STORAGE_ALLOWED_MIME
    ? env.STORAGE_ALLOWED_MIME.split(",")
        .map((m) => m.trim().toLowerCase())
        .filter(Boolean)
    : DEFAULT_ALLOWED_MIME,
);

const KIND_PREFIX: Record<string, string> = {
  PHOTO: "image/",
  VIDEO: "video/",
  DOCUMENT: "application/pdf",
};

/** Decode a base64 body, rejecting empty payloads and oversize uploads. */
export function decodeUpload(dataBase64: string, maxBytes = env.MAX_UPLOAD_BYTES): Buffer {
  // Strip an optional data-URL prefix (`data:image/png;base64,...`).
  const comma = dataBase64.indexOf(",");
  const payload = dataBase64.startsWith("data:") && comma >= 0 ? dataBase64.slice(comma + 1) : dataBase64;
  const buffer = Buffer.from(payload, "base64");
  if (buffer.length === 0) throw badRequest("Uploaded file is empty");
  if (buffer.length > maxBytes) {
    throw badRequest(`Uploaded file exceeds the ${Math.round(maxBytes / 1024 / 1024)}MB limit`);
  }
  return buffer;
}

/** Best-effort MIME detection from the leading bytes. `null` when unknown. */
export function sniffMime(buffer: Buffer): string | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer.subarray(1, 4).toString("latin1") === "PNG"
  ) {
    return "image/png";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("latin1") === "RIFF" &&
    buffer.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return "image/webp";
  }
  // ISO-BMFF (mp4/mov/heic/heif) all carry an `ftyp` box at offset 4.
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString("latin1") === "ftyp") {
    const brand = buffer.subarray(8, 12).toString("latin1");
    if (brand.startsWith("qt")) return "video/quicktime";
    if (brand.startsWith("heic") || brand.startsWith("heif") || brand.startsWith("mif1")) return "image/heic";
    return "video/mp4";
  }
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString("latin1") === "%PDF-") {
    return "application/pdf";
  }
  return null;
}

export interface ValidatedUpload {
  buffer: Buffer;
  mimeType: string;
  /** The sniffed type when it could be determined, for the scan record. */
  sniffedMime: string | null;
}

/**
 * Validate an upload against the allow-list, the declared kind and the sniffed
 * content. Throws `badRequest` on any mismatch so the router returns a 400.
 */
export function validateUpload(input: {
  fileName: string;
  declaredMime: string;
  kind: string;
  dataBase64: string;
}): ValidatedUpload {
  const declared = input.declaredMime.trim().toLowerCase();
  if (!allowedMimeTypes.has(declared)) {
    throw badRequest(`Unsupported file type "${input.declaredMime}"`);
  }

  const expectedPrefix = KIND_PREFIX[input.kind];
  if (expectedPrefix && !declared.startsWith(expectedPrefix)) {
    throw badRequest(`A ${input.kind} upload cannot have type "${input.declaredMime}"`);
  }

  const buffer = decodeUpload(input.dataBase64);
  const sniffedMime = sniffMime(buffer);

  // If the bytes carry a recognisable signature it must agree with the claim,
  // otherwise a caller could smuggle a different format past the allow-list.
  if (sniffedMime && sniffedMime !== declared) {
    const compatible =
      (sniffedMime === "image/heic" && declared === "image/heif") ||
      (declared === "image/heif" && sniffedMime === "image/heic");
    if (!compatible) {
      throw badRequest(`File content (${sniffedMime}) does not match the declared type (${declared})`);
    }
  }

  return { buffer, mimeType: declared, sniffedMime };
}
