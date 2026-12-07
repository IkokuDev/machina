/**
 * Object-storage provider contract (Workstream C).
 *
 * Every uploaded binary (machine photos, KYC documents, PDI evidence) lives in
 * one of these backends — never in Postgres. `local` is the developer-machine
 * stand-in; `s3` targets any S3-compatible bucket (AWS S3, Cloudflare R2,
 * MinIO). The `Asset.storageKey` contract is identical across both so a
 * deployment can switch driver without touching business code.
 */

export type StorageDriver = "local" | "s3" | "demo";

export interface StorageHealth {
  driver: StorageDriver;
  ok: boolean;
  detail: string;
}

export interface PutObjectInput {
  storageKey: string;
  data: Buffer;
  contentType: string;
}

export interface SignedUrlOptions {
  /** A GET (download) URL by default; PUT issues a direct-upload URL. */
  method?: "GET" | "PUT";
  contentType?: string;
  ttlSeconds?: number;
}

export interface StorageProvider {
  readonly driver: StorageDriver;
  put(input: PutObjectInput): Promise<void>;
  get(storageKey: string): Promise<Buffer>;
  delete(storageKey: string): Promise<void>;
  /** Expiring, self-authorising URL for direct object access. */
  signedUrl(storageKey: string, opts?: SignedUrlOptions): Promise<string>;
  check(): Promise<StorageHealth>;
}
