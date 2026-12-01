# Low-bandwidth & Offline Check-in (Workstream J)

Field sites in Abuja routinely lose data coverage, so a daily check-in must be
capturable **with no connectivity at all** and must reach the platform **exactly
once** when the network returns. This workstream adds a local-first capture
path, an idempotent batch sync, and a plain-SMS fallback for feature phones.

## Design principles

- **Local-first.** The device writes the check-in to a durable local queue
  **before** it tries the network, so a capture is never lost to a dropped
  connection or a closed tab.
- **Apply each item at most once.** A device replays its whole queue on every
  reconnect; every replay is idempotent on `clientGeneratedId`, so reconnecting
  twice cannot double-count a day.
- **One record per `(booking, day)`.** Two edits of the same day collapse to a
  single row — the later device capture wins — matching the server's
  `@@unique([bookingId, occurredOn])` upsert.
- **Late is a flag, not a rejection.** A record captured well before it arrived
  is stored with `lateSync = true` for human review; evidence is preserved, not
  discarded.
- **SMS is safe by default.** The inbound webhook refuses **all** traffic until a
  signing secret is configured, then verifies an HMAC-SHA256 signature.

## Capture path (client)

[offline.ts](file:///home/Sarugami/Documents/ProjectX/apps/web/src/lib/offline.ts)
owns a `localStorage` queue (`abuja.checkin.queue`) and a per-booking draft
(`abuja.checkin.draft.<bookingId>`):

- `enqueueCheckIn(bookingId, payload)` — append a capture locally.
- `flushQueue()` — group pending captures by booking and call the sync endpoint;
  **settled** items (applied / updated / duplicate / merged / rejected) are
  dropped, **transport** failures keep the queue for the next attempt.
- `saveDraft` / `loadDraft` / `clearDraft` — persist a half-filled form on every
  edit so a locked screen never loses typing.
- `isOnline` / `onConnectivityChange` — re-sync automatically on `online`.

The page [checkin/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/checkin/page.tsx)
(deep-linked as `/checkin?booking=<id>`) is local-first: a submit enqueues and
immediately attempts a flush, showing *"Saved on this device — it will sync
automatically…"* when offline. It also supports manual booking-id entry and a
**Sync now** button with a live queue count.

## Idempotent batch sync (server)

`POST /v1/bookings/:id/check-ins/sync` (permission `checkpoint:submit`) accepts
`{ items: [...], sourceChannel? }` (1–60 items) and returns a per-item verdict.

The pure core [lib/offline/index.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/offline/index.ts)
runs before any write:

1. `normalizeCheckIn(raw)` — validate + coerce one wire item (date, status,
   hours 0–24, non-negative meter, breakdown requires a note); the day is
   truncated to UTC midnight. Mirrors the online check-in contract, so a replayed
   sync and a live submit accept exactly the same records.
2. `planBatch(items)` — collapse the batch with two ordered rules:
   - an exact replay of a `clientGeneratedId` already seen **in this batch** is
     dropped (`duplicate`);
   - two items for the same day **merge** (`merged`) — the later
     `clientSubmittedAt` wins, ties broken by batch order (last wins).
3. For each survivor the service checks the stored row: if its
   `clientGeneratedId` already matches, it is a `duplicate` with **no write and
   no side effects**; otherwise it is `applied` (new day) or `updated` (superseded
   day).

`isLateSync(clientSubmittedAt, receivedAt, window)` flags a record whose capture
time predates its arrival by more than `CHECKIN_LATE_SYNC_HOURS` (default 24).

Response shape:

| Field | Meaning |
| --- | --- |
| `applied` / `updated` | New days written / existing days superseded. |
| `duplicates` | In-batch replays **and** already-synced records (no write). |
| `merged` | Same-day items collapsed inside the batch. |
| `rejected` | Items that failed validation (with a per-item `reason`). |
| `late` | Applied records flagged `lateSync`. |
| `results[]` | One `{ index, clientGeneratedId, occurredOn, outcome, checkInId, lateSync, reason? }` per input item. |

Every batch also writes a `check_in.synced` audit row and a
`check_in_sync_batch` analytics event.

## SMS fallback

When a site has **no data at all**, an operator can text the check-in from a
feature phone. The grammar is tiny and position-fixed (see
[lib/offline/sms.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/offline/sms.ts)):

```
CI <REF> <YYYY-MM-DD> <ACTIVE|STANDBY|BREAKDOWN> [HOURS] [METER] [note…]
```

Examples:

```
CI ABJ-8F3K2Q 2026-12-01 ACTIVE 8 1234.5
CI ABJ-8F3K2Q 2026-12-01 STANDBY 0
CI ABJ-8F3K2Q 2026-12-01 BREAKDOWN - hydraulic leak on the boom
```

`ACTIVE`/`WORK` → `ACTIVE_WORK`, `STANDBY` → `CLIENT_STANDBY`,
`BREAKDOWN` → `MACHINE_BREAKDOWN` (which requires a free-text note). Everything
after the two optional numbers is the note.

`POST /webhooks/sms` is **public but signed**:

- While `SMS_WEBHOOK_SECRET` is unset the route returns **412** and refuses all
  traffic — the feature is off, not a hole.
- When set, the `x-sms-signature` header must be HMAC-SHA256 (hex) of the **raw
  request body** (compared in constant time), else **400**.
- Providers post form-encoded bodies, so a dedicated content-type parser keeps
  `request.rawBody` for verification and parses the fields.
- The message id (`MessageSid` / `SmsSid` / `messageId`) makes ingestion
  idempotent: the record's `clientGeneratedId` becomes `sms:<messageId>`, so a
  redelivered SMS cannot double-log the day.
- A check-in written this way is stored with `sourceChannel = "SMS_FALLBACK"`
  under the synthetic actor `system:sms`; a `check_in.sms_received` audit row
  (source channel `SMS`) and a `check_in_sms_fallback` analytics event are
  recorded. When the sender looks like E.164, a short confirmation SMS is sent
  back.

## Data model (additive)

Migration `20261201190000_add_offline_check_in_sync` (additive only):

- `daily_check_in.clientSubmittedAt` `TIMESTAMP(3) NULL` — device capture time.
- `daily_check_in.lateSync` `BOOLEAN NOT NULL DEFAULT false`.
- `daily_check_in.sourceChannel` `TEXT NOT NULL DEFAULT 'API'`.
- Indexes on `clientGeneratedId` and `lateSync`.

Rollback: drop the three columns and the two indexes; no existing column or row
is altered and `syncState` / `clientGeneratedId` already existed.

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `CHECKIN_LATE_SYNC_HOURS` | `24` | Capture-to-arrival window before `lateSync`. |
| `SMS_WEBHOOK_SECRET` | — | Enables the signed inbound SMS webhook. Unset ⇒ disabled (boot warning). |

## Verifying the slice

```bash
pnpm generate          # regenerate the Prisma client for the new columns
pnpm db:start          # boot the embedded dev Postgres (port 5433)
pnpm db:migrate        # applies 20261201190000_add_offline_check_in_sync
pnpm typecheck         # 4/4 packages
pnpm --filter @abuja/api test:unit   # includes test/unit/offline.test.ts
pnpm --filter @abuja/api test:e2e    # includes test/e2e/offline-checkin.test.ts
pnpm build             # API bundle + web (includes /checkin)
```

## Gaps (tracked, not yet built)

- **Service-worker / background sync** — the queue lives in `localStorage` and
  flushes on `online` or an explicit tap; it does not yet resume in the
  background after the tab is closed.
- **Photo evidence while offline** — a queued check-in can reference a
  `photoAssetId`, but capturing and queuing the binary itself is not yet built.
- **GPS/coarse-location tagging** — captures are not yet stamped with the device
  location when offline.

## Requires human / field validation

- **Device clock reliability** — `lateSync` compares device capture time to
  server arrival; a wrong device clock (common on cheap phones) can flag a
  record late (or hide a genuinely late one). The flag is advisory and must be
  reviewed by operations, not trusted blindly.
- **SMS provider contract** — the payload field names (`MessageSid`/`SmsSid`/
  `From`/`Body`) and the signing scheme must be confirmed against the chosen
  aggregator before go-live; `x-sms-signature` is our convention.
- **SMS deliverability & cost** — coverage, short-code/long-code behaviour, and
  per-message cost in the pilot corridors are commercial/field questions.
- **Late-sync review policy** — the `CHECKIN_LATE_SYNC_HOURS` threshold and what
  operations should *do* with a flagged record are operational decisions.
