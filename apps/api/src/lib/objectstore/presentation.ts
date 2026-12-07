import type { PutObjectInput, SignedUrlOptions, StorageHealth, StorageProvider } from "./types.js";

/**
 * Presentation-Mode storage provider (APP_MODE=presentation).
 *
 * It exists so the demo can exercise upload-shaped flows (the KYC step, PDI
 * evidence capture) without an S3 bucket, AWS credentials or any local disk
 * write. Nothing is ever persisted:
 *   - `put` discards the bytes (they are never written anywhere);
 *   - `get` returns a fixed synthetic placeholder so a preview still renders;
 *   - `signedUrl` returns a non-resolvable `demo://` reference that can never be
 *     mistaken for a real presigned S3 URL;
 *   - `check` reports healthy-but-synthetic for the health board.
 *
 * It is selected only when APP_MODE=presentation. `env.ts` refuses to boot that
 * mode in production (including `NODE_ENV=production`), so this adapter is
 * unreachable on the live path.
 */

const PLACEHOLDER = Buffer.from(
  [
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" role="img">',
    '<rect width="640" height="400" fill="#f7f4ec"/>',
    '<rect x="16" y="16" width="608" height="368" fill="none" stroke="#d8d3c7" stroke-width="2" stroke-dasharray="10 8"/>',
    '<text x="320" y="196" text-anchor="middle" font-family="system-ui, sans-serif" font-size="22" fill="#5d615a">Demo asset</text>',
    '<text x="320" y="226" text-anchor="middle" font-family="system-ui, sans-serif" font-size="15" fill="#777a73">Synthetic placeholder — no file stored</text>',
    "</svg>",
  ].join(""),
  "utf8",
);

export class PresentationStorageProvider implements StorageProvider {
  readonly driver = "demo" as const;

  async put(_input: PutObjectInput): Promise<void> {
    // Intentionally discarded: Presentation Mode never stores uploads.
  }

  async get(_storageKey: string): Promise<Buffer> {
    return PLACEHOLDER;
  }

  async delete(_storageKey: string): Promise<void> {
    // Nothing is stored, so there is nothing to delete.
  }

  async signedUrl(storageKey: string, _opts?: SignedUrlOptions): Promise<string> {
    // A non-resolvable, clearly-synthetic reference — never a real presigned URL.
    return `demo://asset/${encodeURIComponent(storageKey)}`;
  }

  async check(): Promise<StorageHealth> {
    return {
      driver: this.driver,
      ok: true,
      detail: "presentation mode — external object storage disabled",
    };
  }
}
