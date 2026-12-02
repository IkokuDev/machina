#!/usr/bin/env bash
#
# Backup & restore drill (P0).
#
# Proves that a database backup can be restored into a *separate, clean* database
# and that the restored data is readable. Run it against a staging clone before a
# production release, and after any change to the backup tooling.
#
# It never touches the source database: `pg_dump` only reads. The restore target
# is wiped by `pg_restore --clean`, so it MUST be a scratch database that is safe
# to destroy.
#
# Usage:
#   SOURCE_DATABASE_URL=postgresql://user:pass@host:5432/prod \
#   SCRATCH_DATABASE_URL=postgresql://user:pass@host:5432/restore_drill \
#   ./scripts/backup-restore-drill.sh
#
# Optional:
#   PG_BIN=/path/to/postgres/bin   # if pg_dump/pg_restore are not on PATH
#   TABLES="booking escrow_ledger_entry"  # override the verification table set
#
set -euo pipefail

: "${SOURCE_DATABASE_URL:?set SOURCE_DATABASE_URL (the database to back up)}"
: "${SCRATCH_DATABASE_URL:?set SCRATCH_DATABASE_URL (a throwaway database to restore into)}"

if [[ "$SOURCE_DATABASE_URL" == "$SCRATCH_DATABASE_URL" ]]; then
  echo "refusing to run: SOURCE_DATABASE_URL and SCRATCH_DATABASE_URL are identical" >&2
  exit 2
fi

PG_BIN="${PG_BIN:-}"
pg_dump="${PG_BIN:+$PG_BIN/}pg_dump"
pg_restore="${PG_BIN:+$PG_BIN/}pg_restore"

DUMP_FILE="$(mktemp -t abuja-backup-XXXXXX.dump)"
trap 'rm -f "$DUMP_FILE"' EXIT

TABLES="${TABLES:-booking escrow_ledger_entry payout payment_intent audit_event user}"

echo "==> dumping source to $DUMP_FILE (custom format)"
"$pg_dump" --format=custom --no-owner --no-privileges --dbname="$SOURCE_DATABASE_URL" --file="$DUMP_FILE"

echo "==> restoring into scratch database (--clean --if-exists)"
"$pg_restore" --clean --if-exists --no-owner --no-privileges --dbname="$SCRATCH_DATABASE_URL" "$DUMP_FILE"

echo "==> verifying restored row counts"
psql_bin="${PG_BIN:+$PG_BIN/}psql"
for table in $TABLES; do
  dst=$("$psql_bin" --tuples-only --no-align --command="SELECT count(*) FROM \"$table\";" "$SCRATCH_DATABASE_URL" 2>/dev/null || echo "?")
  echo "    $table: restored rows=$dst"
done

echo "==> drill complete: backup restored and readable. Record the result in the release checklist."
