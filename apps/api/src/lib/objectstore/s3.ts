import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../../env.js";
import type { PutObjectInput, SignedUrlOptions, StorageHealth, StorageProvider } from "./types.js";

/**
 * S3-compatible provider (Workstream C) for AWS S3, Cloudflare R2 and MinIO.
 * All reads are served through expiring presigned URLs so the bucket stays
 * private and no long-lived object URL ever leaks.
 */

function clientConfig(): S3ClientConfig {
  const config: S3ClientConfig = {
    region: env.S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
  };
  if (env.S3_ENDPOINT) config.endpoint = env.S3_ENDPOINT;
  if (env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY) {
    config.credentials = {
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    };
  }
  return config;
}

function bucket(): string {
  if (!env.S3_BUCKET) throw new Error("S3_BUCKET is not configured");
  return env.S3_BUCKET;
}

export class S3StorageProvider implements StorageProvider {
  readonly driver = "s3" as const;
  private readonly client: S3Client;

  constructor(client: S3Client = new S3Client(clientConfig())) {
    this.client = client;
  }

  async put(input: PutObjectInput): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: bucket(),
        Key: input.storageKey,
        Body: input.data,
        ContentType: input.contentType,
        // SSE-S3 by default; a bucket policy can enforce stricter KMS keys.
        ServerSideEncryption: "AES256",
      }),
    );
  }

  async get(storageKey: string): Promise<Buffer> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: bucket(), Key: storageKey }));
    if (!res.Body) throw new Error(`Object ${storageKey} has no body`);
    const bytes = await res.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  async delete(storageKey: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: bucket(), Key: storageKey }));
  }

  async signedUrl(storageKey: string, opts?: SignedUrlOptions): Promise<string> {
    const expiresIn = opts?.ttlSeconds ?? env.STORAGE_SIGNED_URL_TTL_SECONDS;
    const command =
      opts?.method === "PUT"
        ? new PutObjectCommand({
            Bucket: bucket(),
            Key: storageKey,
            ContentType: opts?.contentType,
          })
        : new GetObjectCommand({ Bucket: bucket(), Key: storageKey });
    return getSignedUrl(this.client, command, { expiresIn });
  }

  async check(): Promise<StorageHealth> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: bucket() }));
      // Deliberately omits the bucket name from the (publicly reachable) ready
      // detail — region alone is not sensitive infrastructure detail.
      return { driver: this.driver, ok: true, detail: `s3 bucket reachable (${env.S3_REGION})` };
    } catch (err) {
      return { driver: this.driver, ok: false, detail: (err as Error).message };
    }
  }
}
