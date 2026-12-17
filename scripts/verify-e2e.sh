#!/usr/bin/env bash
#
# One-command, isolated browser-test run against PRODUCTION builds:
#
#   pnpm verify:e2e                               # all Playwright projects
#   pnpm verify:e2e --project=chromium            # any extra args go to Playwright
#   E2E_SKIP_BUILD=1 pnpm verify:e2e ...          # reuse the last e2e build
#
# Never touches the dev environment: its own Postgres database (recreated
# every run, refused unless the name ends in `_e2e`), its own throwaway
# Redis process (no persistence) unless E2E_REDIS_URL is given, and its
# own ports. See tests/e2e/README.md.
#
# Prerequisites: Node 22 + pnpm, a reachable Postgres server whose user
# may create databases, and `redis-server` on PATH (or E2E_REDIS_URL).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

E2E_DATABASE_URL="${E2E_DATABASE_URL:?Set E2E_DATABASE_URL to an isolated database ending in _e2e.}"
E2E_API_PORT="${E2E_API_PORT:-4100}"
E2E_WEB_PORT="${E2E_WEB_PORT:-3100}"
E2E_REDIS_PORT="${E2E_REDIS_PORT:-6391}"
LOG_DIR="${E2E_LOG_DIR:-$ROOT/e2e-logs}"
mkdir -p "$LOG_DIR"

fail() { echo "verify-e2e: $*" >&2; exit 1; }

# ---- Safety checks: this script drops and recreates its database ----
DB_NAME="$(node -e 'console.log(new URL(process.argv[1]).pathname.slice(1))' "$E2E_DATABASE_URL")"
[[ "$DB_NAME" == *_e2e ]] || fail "E2E_DATABASE_URL must name a database ending in _e2e (got '$DB_NAME')."
for other in "${DATABASE_URL:-}" "${TEST_DATABASE_URL:-}"; do
  [[ "$E2E_DATABASE_URL" != "$other" ]] || fail "E2E_DATABASE_URL must differ from DATABASE_URL/TEST_DATABASE_URL."
done
MAINTENANCE_URL="$(node -e 'const u=new URL(process.argv[1]);u.pathname="/postgres";console.log(u.toString())' "$E2E_DATABASE_URL")"

command -v psql >/dev/null || fail "psql not found (needed to recreate the e2e database)."
psql "$MAINTENANCE_URL" -Atqc 'select 1' >/dev/null || fail "cannot reach the configured test Postgres server."
for port in "$E2E_API_PORT" "$E2E_WEB_PORT"; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then fail "port $port is already in use."; fi
done

PIDS=()
REDIS_DIR=""
cleanup() {
  # NOSAVE first: a SIGTERM'd redis-server can stall in shutdown.
  if [[ -n "$REDIS_DIR" ]]; then
    redis-cli -p "$E2E_REDIS_PORT" shutdown nosave >/dev/null 2>&1 || true
    rm -rf "$REDIS_DIR"
  fi
  for pid in "${PIDS[@]:-}"; do [[ -n "$pid" ]] && kill "$pid" 2>/dev/null || true; done
  sleep 1
  for pid in "${PIDS[@]:-}"; do [[ -n "$pid" ]] && kill -9 "$pid" 2>/dev/null || true; done
}
trap cleanup EXIT INT TERM

# ---- Redis: a private, non-persistent instance unless one is provided ----
if [[ -n "${E2E_REDIS_URL:-}" ]]; then
  REDIS_URL_E2E="$E2E_REDIS_URL"
else
  command -v redis-server >/dev/null || fail "redis-server not found; install it or set E2E_REDIS_URL."
  if lsof -nP -iTCP:"$E2E_REDIS_PORT" -sTCP:LISTEN >/dev/null 2>&1; then fail "port $E2E_REDIS_PORT is already in use."; fi
  # Empty working dir, so it never loads a stray dump.rdb from the repo.
  REDIS_DIR="$(mktemp -d)"
  redis-server --port "$E2E_REDIS_PORT" --dir "$REDIS_DIR" --save '' --appendonly no >"$LOG_DIR/redis.log" 2>&1 &
  PIDS+=($!)
  REDIS_URL_E2E="redis://localhost:$E2E_REDIS_PORT"
fi

export E2E_PASSWORD="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(24).toString("base64url"))')"
export NODE_ENV=test
export DATABASE_URL="$E2E_DATABASE_URL"
export REDIS_URL="$REDIS_URL_E2E"
export API_PORT="$E2E_API_PORT"
export APP_URL="http://localhost:$E2E_WEB_PORT"
export API_URL="http://localhost:$E2E_API_PORT"
export NEXT_PUBLIC_API_URL="$API_URL"
export SESSION_SECRET="${E2E_SESSION_SECRET:-e2e-only-session-secret-not-a-real-credential-0000}"
export IDENTITY_HASH_SECRET="${E2E_IDENTITY_HASH_SECRET:-e2e-only-identity-secret-not-a-real-credential-000}"
export EMAIL_PROVIDER=dev
unset API_INTERNAL_URL ADDITIONAL_CORS_ORIGINS RESEND_API_KEY EMAIL_FROM TRUST_PROXY CLIENT_IP_HEADER WHATSAPP_PROVIDER

echo "==> Recreating database $DB_NAME"
psql "$MAINTENANCE_URL" -qc "DROP DATABASE IF EXISTS \"$DB_NAME\" WITH (FORCE)"
psql "$MAINTENANCE_URL" -qc "CREATE DATABASE \"$DB_NAME\""

echo "==> Generating Prisma client"
pnpm --filter @acceso/database db:generate >"$LOG_DIR/generate.log" 2>&1

if [[ -z "${E2E_SKIP_BUILD:-}" ]]; then
  echo "==> Building (production)"
  # Builds always run as production; NODE_ENV=test above is only for the API process.
  NODE_ENV=production pnpm build >"$LOG_DIR/build.log" 2>&1 || { tail -40 "$LOG_DIR/build.log"; fail "build failed"; }
fi

echo "==> Migrating and seeding"
pnpm db:migrate >"$LOG_DIR/migrate.log" 2>&1 || { cat "$LOG_DIR/migrate.log"; fail "migration failed"; }
pnpm --filter @acceso/database db:seed:e2e >"$LOG_DIR/fixtures.log" 2>&1 || { cat "$LOG_DIR/fixtures.log"; fail "e2e fixtures failed"; }

echo "==> Starting API (:$E2E_API_PORT) and web (:$E2E_WEB_PORT)"
STANDALONE=apps/web/.next/standalone/apps/web
rm -rf "$STANDALONE/.next/static" "$STANDALONE/public"
cp -r apps/web/.next/static "$STANDALONE/.next/static"
cp -r apps/web/public "$STANDALONE/public"
node apps/api/dist/main.js >"$LOG_DIR/api.log" 2>&1 &
PIDS+=($!)
PORT="$E2E_WEB_PORT" HOSTNAME=127.0.0.1 NODE_ENV=production node "$STANDALONE/server.js" >"$LOG_DIR/web.log" 2>&1 &
PIDS+=($!)

ready=""
for _ in $(seq 1 60); do
  if curl -sf "http://localhost:$E2E_API_PORT/health/ready" >/dev/null && curl -sf "http://localhost:$E2E_WEB_PORT/" >/dev/null; then
    ready=1; break
  fi
  sleep 1
done
if [[ -z "$ready" ]]; then
  echo "--- api.log ---"; tail -40 "$LOG_DIR/api.log"
  echo "--- web.log ---"; tail -40 "$LOG_DIR/web.log"
  fail "servers did not become ready within 60s"
fi

echo "==> Running Playwright $*"
E2E_BASE_URL="http://localhost:$E2E_WEB_PORT" pnpm exec playwright test --config tests/e2e/playwright.config.ts "$@"
