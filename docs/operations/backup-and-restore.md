# Database Backup & Restore Procedure

The system of record for bookings, payments, the internal ledger, audit events
and analytics is PostgreSQL. Losing it is unrecoverable, so backups are mandatory
before every schema change and on a schedule thereafter.

## 1. What to back up

| Data | Object | Method |
| --- | --- | --- |
| Relational state | Postgres (all schemas) | `pg_dump` / managed snapshots |
| Uploaded evidence | object storage bucket | bucket versioning + lifecycle snapshots (post-Workstream C) |
| Secrets | secret store | provider-native secret versioning/backup |

## 2. Local (embedded Postgres)

```bash
# Snapshot the local dev DB
pg_dump "postgresql://abuja:abuja@localhost:5433/abuja_mvp" \
  --format=custom --file=backup-abuja-$(date +%Y%m%d%H%M).dump

# Restore into a fresh database
createdb -h localhost -p 5433 -U abuja abuja_restore
pg_restore --dbname="postgresql://abuja:abuja@localhost:5433/abuja_restore" \
  --clean --if-exists backup-abuja-<stamp>.dump
```

## 3. Staging / production (managed Postgres)

- Enable **automated daily snapshots** with point-in-time recovery (PITR).
- Retain ≥ **7 daily**, **4 weekly**, **12 monthly** snapshots.
- Take a **manual pre-deploy snapshot** before every `migrate:deploy`.
- Store snapshots encrypted, in a separate region/account from the primary.

## 4. Restore drill (quarterly)

1. Provision a throwaway instance.
2. Restore the latest snapshot.
3. Run `prisma migrate status` — expect "up to date".
4. Run the smoke tests and the e2e suite against the restored instance.
5. Record recovery time objective (RTO) and recovery point objective (RPO).

## 5. Targets

| Metric | Target |
| --- | --- |
| RPO (max data loss) | ≤ 15 minutes |
| RTO (time to restore) | ≤ 1 hour |
| Backup success alerting | on every failure (Workstream H) |

## 6. Escrow irreversible caution

Refunds and payouts write to the **internal ledger** immutably. Restoring a
database snapshot rolls back ledger rows but **cannot** un-send provider
payments. After any restore, reconcile provider settlements against the restored
ledger before resuming payouts (see Workstream F reconciliation).
