# Object Storage

Workstream C. Every uploaded binary — machine photos, KYC documents, PDI
evidence, invoices — lives in an object store, never in Postgres (brief §8). The
backend is a deployment choice, not a code change: business code talks to the
`objectstore` facade and never to a bucket directly.

## Drivers

| Driver | Used for | Bytes | Signed URLs |
| --- | --- | --- | --- |
| `local` | developer machines, tests | `UPLOADS_DIR` on disk | HMAC-signed, expiring token served by the API |
| `s3` | staging & production | any S3-compatible bucket (AWS S3, Cloudflare R2, MinIO) | native presigned URLs (private bucket) |

Both implement the same `StorageProvider` contract
([types.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/objectstore/types.ts)
→ [local.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/objectstore/local.ts),
[s3.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/objectstore/s3.ts)).
Each `Asset` row records the provider that holds it, so a deployment can read
objects written by a previous driver (mixed state) and migrate lazily.

## Upload pipeline

`persistUpload()` ([index.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/objectstore/index.ts))
runs four gates before anything is stored:

1. **Size** — decoded bytes must be non-empty and ≤ `MAX_UPLOAD_BYTES`.
2. **Type allow-list** — the declared MIME must be in the allow-list
   ([validate.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/objectstore/validate.ts));
   the declared type must also match the asset `kind` (PHOTO→image/*, VIDEO→video/*,
   DOCUMENT→application/pdf).
3. **Content sniffing** — the leading magic bytes must agree with the declared
   type (JPEG/PNG/WebP/HEIC/PDF/MP4/QuickTime). A mislabelled file is rejected, so
   an executable cannot ride in as an "image".
4. **Malware scan** — the scanner
   ([scan.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/objectstore/scan.ts))
   flags the EICAR test string and native-executable magic (PE/ELF/Mach-O). An
   infected file is **rejected outright and never written**.

Only then is the object written, a SHA-256 checksum computed, and the `Asset`
row created with `provider`, `scanStatus` and `scanDetail`. Uploads and document
downloads are written to the audit trail (`asset.uploaded` / `asset.downloaded`).

## Serving objects

Objects are **private by default**. Nothing is served from a public bucket path;
callers request a signed, expiring URL:

- `s3`: the bucket stays private and the API returns a presigned URL that expires
  after `STORAGE_SIGNED_URL_TTL_SECONDS`.
- `local`: the API returns a self-hosted URL carrying an HMAC token
  (`?exp&sig&ct`); `GET /v1/storage/objects/:key` verifies the signature and expiry
  before streaming, so the token — not a session — is the authorisation.

Access rules
([onboarding/routes.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/modules/onboarding/routes.ts)):

- **Documents (KYC, PII)** — only the uploader and platform staff.
- **Photos/video** — readable without a session, but only once the file scanned
  `CLEAN`/`SKIPPED`; anything `INFECTED`/`FAILED`/`PENDING` is staff-only.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/v1/assets` | Validate, scan and store an upload |
| `GET` | `/v1/assets/:id/url` | Mint an expiring signed URL (privacy-checked) |
| `GET` | `/v1/assets/:id/content` | Stream the bytes (privacy + scan checked) |
| `GET` | `/v1/storage/objects/:key` | Local-driver signed download (token-authenticated) |

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `OBJECT_STORAGE_DRIVER` | `local` | `local` or `s3` |
| `UPLOADS_DIR` | `./uploads` | Local-driver directory |
| `MAX_UPLOAD_BYTES` | `8388608` | Hard upload ceiling |
| `STORAGE_SIGNED_URL_TTL_SECONDS` | `900` | Signed-URL lifetime |
| `STORAGE_ALLOWED_MIME` | *(built-in list)* | Comma-separated allow-list override |
| `STORAGE_SCANNER` | `signature` | `signature` or `none` |
| `S3_BUCKET` | — | Required when driver is `s3` |
| `S3_REGION` | `auto` | `auto` for R2; the bucket region for AWS |
| `S3_ENDPOINT` | — | Custom endpoint (R2/MinIO); omit for AWS |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | — | Credentials; omit to use an instance role |
| `S3_FORCE_PATH_STYLE` | `true` | `true` for R2/MinIO, `false` for AWS virtual-host style |
| `STORAGE_KEY_PREFIX` | *(empty)* | Environment prefix for new object keys, e.g. `production/` |

Guard rails: production refuses `OBJECT_STORAGE_DRIVER=local`; the driver is
refused if `s3` and `S3_BUCKET` is missing; a malformed `STORAGE_KEY_PREFIX`
(path traversal, leading/empty slash) is refused at boot (all profiles);
`STORAGE_SCANNER=none` warns in deployed profiles. See
[environment-matrix.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/environment-matrix.md).

### Environment separation in one bucket

`STORAGE_KEY_PREFIX` lets several environments share a single private bucket
without collisions and makes an object's origin obvious from its key. Newly
written objects are keyed `<prefix><category>/<uuid><ext>` — for example:

```
production/document/<uuid>.png     # KYC / supplier compliance documents
production/photo/<uuid>.jpg        # machine photos
production/video/<uuid>.mp4        # PDI evidence video
```

Existing keys are never rewritten, so the prefix can be added to a live
deployment without touching stored objects. The prefix must be slash-separated
segments of `[A-Za-z0-9][A-Za-z0-9._-]`; `.`/`..`/absolute segments are refused.

## Readiness check

`pnpm storage:check` runs the exact facade the upload route uses, so a pass
means the configured driver really works — not merely that variables are set.
It never prints secret values.

```bash
pnpm storage:check                        # read-only: config + bucket reachability
pnpm storage:check --write-test-object    # also put → get → signed-URL → delete one disposable object
```

- **Read-only by default.** It classifies the driver, checks `S3_BUCKET` /
  credentials, probes the bucket (`HeadBucket`) and verifies the scanner. It
  writes nothing, so it is safe to point at a real bucket.
- **`--write-test-object`** additionally writes *one* clearly-marked, disposable
  1×1 PNG, reads it back, mints a signed URL (and proves expiry), confirms the
  object is **not** anonymously reachable, then deletes it. It never uploads
  real KYC data.
- Exit code `0` = ready (warnings allowed), `1` = a blocking `FAIL` row.

Run it against the deployed bucket from a machine with the same
`OBJECT_STORAGE_DRIVER=s3` variables before trusting storage with real KYC.

## Health

`GET /health/ready` reports a `storage` component: `up` when writable/reachable,
`down` otherwise. For `s3` this is a `HeadBucket` probe.

## Retention & versioning

`Asset` carries `retentionUntil` and `deletedAt` for lifecycle management:
superseding a document or purging evidence sets `deletedAt` (soft delete) and
schedules physical removal after `retentionUntil`. The purge job that acts on
`retentionUntil` is a tracked follow-up (Workstream F/K); today the fields are
recorded but no background purge runs.

## Migration & rollback

- **Migration** `20261201110000_add_asset_storage_metadata` — additive columns
  (`provider`, `scanStatus`, `scanDetail`, `retentionUntil`, `deletedAt`) + two
  indexes. Existing rows are grandfathered to `SKIPPED` so they remain servable.
- **Rollback** — the columns are additive; dropping them loses only the scan
  verdict and retention metadata, never the object. Objects themselves are on
  disk/bucket, unaffected by the schema.

## Operator validation required

The `s3` driver uses the official AWS SDK but has **not been exercised against a
live bucket in this environment**. Before enabling it in staging, validate:
`HeadBucket` succeeds, a real upload round-trips, and presigned URLs open from a
browser. R2/MinIO require `S3_FORCE_PATH_STYLE=true`.

## Gaps (tracked)

- **Thumbnails** — needs an image pipeline (e.g. `sharp`); deferred until media
  volume justifies the native dependency.
- **Asynchronous/AV-provider scanning** — the built-in scanner is a heuristic
  seam; wire ClamAV or a cloud AV via the `Scanner` interface for full coverage.
- **Lifecycle purge job** — acting on `retentionUntil` (Workstream F/K).
