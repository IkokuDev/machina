# Production-Readiness Checklist

Run this before promoting to staging and again before production. Each item maps
to a Workstream A requirement (build-prompt §4).

## Configuration & secrets
- [ ] `APP_ENV`/`NODE_ENV` set correctly for the target profile.
- [ ] `JWT_SECRET` is a unique, random, ≥16-char value (not the placeholder).
- [ ] `PAYMENTS_PROVIDER=paystack` with live/test keys as appropriate.
- [ ] `NOTIFICATIONS_PROVIDER=twilio` with valid credentials.
- [ ] `OBJECT_STORAGE_DRIVER` is not `local` (blocked at boot in prod).
- [ ] `API_PUBLIC_URL` is HTTPS; `CORS_ORIGINS` lists only real origins.
- [ ] `OTP_DEV_ECHO=false`.
- [ ] No `.env` file is committed; secrets come from the secret store.

## Runtime
- [ ] Process boots without the "refused to start" fatal message.
- [ ] `GET /health` returns `ok`.
- [ ] `GET /health/ready` shows every component `up` (no `down`).
- [ ] Graceful shutdown drains in-flight requests (SIGTERM tested).

## Data
- [ ] All migrations applied via `migrate:deploy`; `prisma migrate status` clean.
- [ ] Pre-deploy snapshot taken; restore drill run:
      `./scripts/backup-restore-drill.sh` (see [incident-response.md](./incident-response.md) §7).
- [ ] Seed/demo data is **not** present in production.
- [ ] Database indexes cover the hot query paths (bookings by status,
      ledger by booking, milestones by due date).

## Security
- [ ] All admin/internal routes require auth + permission (`requirePermission`).
- [ ] Rate limits present on auth, quote, hold, upload, confirmation and public
      endpoints (webhook included).
- [ ] Error envelopes never leak internal messages in production.
- [ ] Log redaction verified for auth headers, cookies, tokens, `dataBase64`.
- [ ] `trustProxy` matches the real LB topology (rate-limit key integrity).
- [ ] Mock-only endpoints (e.g. mock checkout) are not reachable in production.
- [ ] `WEBHOOK_MAX_BYTES` set; an oversized webhook body is rejected with 413.

## Payments (with Workstream F)
- [ ] Webhook signature verification tested against the live provider.
- [ ] Duplicate webhook replay is a no-op (idempotency).
- [ ] Under- **and over**-payment bounds enforced.
- [ ] Reconciliation job compares provider settlement to the internal ledger.
- [ ] Payout/refund dual control + approval thresholds enforced.
- [ ] Copy uses "payment held pending fulfilment" (no legal "escrow" claim).

## Observability (with Workstream H)
- [ ] Error tracking wired and verified with a test error.
- [ ] Alerts configured: failed payments, webhook backlog, queue failures,
      SLA breaches, failed uploads, failed payouts, 5xx spikes, DB latency.
- [ ] On-call ownership + severity levels documented.

## Business readiness (with Workstream K)
- [ ] Supply cohort verified/onboarded; pilot controls configured.
- [ ] SOPs and escalation contacts in place.
- [ ] Legal/compliance review of the payment + contracting model completed.

## Release process
- [ ] Change summary, migration notes and feature-flag plan attached.
- [ ] Rollback plan recorded (see [incident-response.md](./incident-response.md) §6).
- [ ] Post-deploy smoke suite passed: `SMOKE_BASE_URL=<url> pnpm smoke`.

## Sign-off

| Gate | Owner | Date | Result |
| --- | --- | --- | --- |
| Staging | | | |
| Production | | | |
