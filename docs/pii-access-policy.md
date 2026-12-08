# PII Access Policy

A single, shared masking policy — not per-page logic — governs how personal data
is displayed, and a privileged, audited flow governs how it is revealed.

## Principles

1. **Masked by default.** Lists and detail responses carry the masked form; the
   complete value never leaves the server unless a privileged user explicitly
   reveals it.
2. **Reveal is a separate, permission-gated, audited action**, scoped to one
   resource and requiring a reason.
3. **No full PII in HTML, broad API payloads, logs, analytics or errors.**
4. **Synthetic data only in this phase.** No real KYC deployment, no real
   documents, no real bank/payment details.

## Masking rules

Implemented as pure functions in
[`packages/shared/src/admin-controls.ts`](../packages/shared/src/admin-controls.ts)
(`maskPii`, `maskRecord`) and re-exported by
[`apps/api/src/lib/pii.ts`](../apps/api/src/lib/pii.ts).

| Field | Rule | Example |
| --- | --- | --- |
| Phone | Keep country code + last 4 | `+2348012345678` → `+234•••••5678` |
| Email | Keep first char + full domain | `ada.okafor@example.com` → `a•••••••••@example.com` |
| National ID / passport / licence | Keep only the trailing characters | `A01234567` → `•••••4567` |
| Bank account | Keep only the last digits | `0123456789` → `••••••6789` |
| Address | Keep locality only | `12 Marina St, Lagos` → `••••••, Lagos` |
| KYC document images/PDFs | No automatic full preview in list screens | — |
| Provider details | Provider reference only; never secrets or full card data | — |

Unrecognised shapes fall back to a wholesale mask so a partial value is never
leaked by accident. The rules are pinned by unit tests.

## Resources covered

`loadPiiResource` resolves exactly three resources server-side:
`User` (phone, email), `ComplianceDocument` (document number) and `Organisation`
(registration number, tax id). An unknown resource type or missing row returns
`null` — a reveal can never be fished for a record that does not exist.

## Reveal / download flow

| Step | Requirement |
| --- | --- |
| 1 | Caller holds `pii:reveal` (reveal) or `pii:download` (download) |
| 2 | Caller supplies a `reason` (3–500 chars) |
| 3 | The server writes an audit event **before** returning the value |
| 4 | The UI states that the access is logged (`accessLogged: true`) |
| 5 | The response is limited to the single requested resource |
| 6 | Any URL is short-lived (simulated download TTL is 120 s) |

Endpoints (`apps/api/src/modules/audit/routes.ts`):

| Method | Path | Permission | Behaviour |
| --- | --- | --- | --- |
| `GET` | `/v1/admin/pii/:resourceType/:resourceId` | `audit:read` | Masked view |
| `GET` | `/v1/admin/pii/:resourceType/:resourceId/masked` | `audit:read` | Masked view (explicit) |
| `POST` | `/v1/admin/pii/:resourceType/:resourceId/reveal` | `pii:reveal` | Full value + `pii.revealed` audit event |
| `POST` | `/v1/admin/pii/:resourceType/:resourceId/download` | `pii:download` | Simulated download + `pii.downloaded` audit event |

A failed reveal of a non-existent/ non-PII resource records
`pii.reveal_denied` (DENIED) before returning 404.

## Approvals

Approval snapshots (`request/before/after`) are masked by default and only
unmasked in the approval detail response when the caller holds `pii:reveal`
(`maskApprovalSnapshot`).

## Presentation Mode

Presentation Mode uses synthetic names, phone numbers, documents and financial
references. Every screen containing synthetic KYC/ledger data visibly identifies
it as synthetic (`isPresentationMode` in
[`apps/web/src/lib/mode.ts`](../apps/web/src/lib/mode.ts)). No fake-but-realistic
production credentials or real bank/payment information is ever created.

## What the tests prove

- Masking utilities produce the documented shapes and fall back safely.
- PII is masked by default in responses.
- Reveal requires a reason and is audited; download is an elevated permission.
- A non-privileged admin cannot reveal or download.
