#!/usr/bin/env bash
#
# Proves a logical backup can be restored: dumps SOURCE_DATABASE_URL
# (read-only), restores it into a scratch database, and compares exact row
# counts for every table plus the applied Prisma migrations.
#
#   SOURCE_DATABASE_URL=postgresql://.../acceso_e2e bash scripts/verify-restore.sh
#   KEEP_DUMP=backups/acceso-$(date +%F).dump SOURCE_DATABASE_URL=... bash scripts/verify-restore.sh
#
# Against Railway, use the Postgres service's public URL and run it from a
# trusted machine; the dump contains personal data, so store KEEP_DUMP files
# encrypted and delete them per docs/operations.md. The scratch database
# (RESTORE_DATABASE_URL, default .../acceso_restore_check on the local
# server) must end in _restore_check; it is dropped before and after.
set -euo pipefail

SOURCE="${SOURCE_DATABASE_URL:?Set SOURCE_DATABASE_URL to the database to back up.}"
TARGET="${RESTORE_DATABASE_URL:?Set RESTORE_DATABASE_URL to an isolated scratch database ending in _restore_check.}"
fail() { echo "verify-restore: $*" >&2; exit 1; }

db_name() { node -e 'console.log(new URL(process.argv[1]).pathname.slice(1))' "$1"; }
TARGET_DB="$(db_name "$TARGET")"
[[ "$TARGET_DB" == *_restore_check ]] || fail "RESTORE_DATABASE_URL must name a database ending in _restore_check."
[[ "$SOURCE" != "$TARGET" ]] || fail "source and target must differ."
MAINTENANCE="$(node -e 'const u=new URL(process.argv[1]);u.pathname="/postgres";console.log(u.toString())' "$TARGET")"

WORK="$(mktemp -d)"
cleanup() {
  psql "$MAINTENANCE" -qc "DROP DATABASE IF EXISTS \"$TARGET_DB\" WITH (FORCE)" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT
DUMP="$WORK/backup.dump"

echo "==> Dumping source (custom format, read-only)"
pg_dump --format=custom --no-owner --no-privileges --file="$DUMP" "$SOURCE"
echo "    $(du -h "$DUMP" | cut -f1) written"

echo "==> Restoring into $TARGET_DB"
psql "$MAINTENANCE" -qc "DROP DATABASE IF EXISTS \"$TARGET_DB\" WITH (FORCE)"
psql "$MAINTENANCE" -qc "CREATE DATABASE \"$TARGET_DB\""
pg_restore --no-owner --no-privileges --exit-on-error --dbname="$TARGET" "$DUMP"

echo "==> Comparing row counts"
COUNT_SQL="SELECT string_agg(format('%s=%s', t.tablename,
  (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.%I', t.tablename), false, true, '')))[1]::text), ' ' ORDER BY t.tablename)
  FROM pg_tables t WHERE t.schemaname = 'public'"
SOURCE_COUNTS="$(psql "$SOURCE" -AtXc "$COUNT_SQL")"
TARGET_COUNTS="$(psql "$TARGET" -AtXc "$COUNT_SQL")"
if [[ "$SOURCE_COUNTS" != "$TARGET_COUNTS" ]]; then
  diff <(tr ' ' '\n' <<<"$SOURCE_COUNTS") <(tr ' ' '\n' <<<"$TARGET_COUNTS") || true
  fail "row counts differ after restore"
fi
TABLES="$(tr ' ' '\n' <<<"$SOURCE_COUNTS" | wc -l | tr -d ' ')"
MIGRATIONS="$(psql "$TARGET" -AtXc "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL")"
LATEST="$(psql "$TARGET" -AtXc "SELECT migration_name FROM _prisma_migrations ORDER BY finished_at DESC LIMIT 1")"
echo "    $TABLES tables match; $MIGRATIONS migrations applied (latest: $LATEST)"

if [[ -n "${KEEP_DUMP:-}" ]]; then
  mkdir -p "$(dirname "$KEEP_DUMP")"
  cp "$DUMP" "$KEEP_DUMP"
  echo "==> Kept verified dump at $KEEP_DUMP (contains personal data: encrypt it)"
fi
echo "==> Restore verified"
