# Operations runbook (pilot on Railway)

For whoever runs the pilot. Deployment itself is described in
[staging-setup.md](./staging-setup.md) and [deployment.md](./deployment.md);
this page covers keeping it healthy.

## Health checks

| Endpoint                  | Meaning                                      | Use for                                                                                                                              |
| ------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /health` (API)       | Process is up; touches nothing else          | Liveness                                                                                                                             |
| `GET /health/ready` (API) | Postgres and Redis reachable (503 otherwise) | Railway **Healthcheck Path** on the API service, so a deploy that cannot reach its database never goes live; external uptime monitor |
| `GET /` (web)             | Next.js server responding                    | Healthcheck on the web service                                                                                                       |

Email and WhatsApp providers are deliberately **not** part of readiness:
a provider outage must never take gate operations down.

## Monitoring signals

The API writes one JSON line per request (`route`, `status`,
`durationMs`, no bodies or tokens) plus JSON application logs. Search
Railway's log view for:

| Signal             | Search                                                                    | Action                                                                                                                                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server errors      | `"level":"error"` or `"status":5`                                         | Read the matching `requestId`; 5xx on `/security/gates/:gateId/entries` is urgent                                                                                                                                                         |
| API not ready      | `/health/ready` returning 503                                             | Check the Postgres/Redis services                                                                                                                                                                                                         |
| Rate limiting      | `"status":429`                                                            | A few is normal; many from `/auth/refresh` means client-IP setup is wrong (see deployment.md "Client IP behind a proxy")                                                                                                                  |
| Failed scans       | `gate_scan decision=INVALID` / `decision=DENIED reason=…`                 | Spikes of INVALID suggest damaged or wrong QR codes at a gate                                                                                                                                                                             |
| Slow confirmations | `"route":"/api/v1/security/gates/:gateId/entries"` with high `durationMs` | Above ~1500 ms, check database load                                                                                                                                                                                                       |
| Activation email   | `Activation email submission failed`                                      | Check Resend domain and quota                                                                                                                                                                                                             |
| WhatsApp           | `WhatsApp delivery <id> attempt <n>: <code>`                              | `META_190` = token invalid (rotate); repeated `META_130429` / `HTTP_429` = Meta rate limit; any `UNKNOWN` row (pilot measurements) means Meta may or may not have the message: it is not resent, so check with the resident if it matters |

Recommended: an external uptime check of `/health/ready` every minute with
an alert to the operator's phone. Any monitor that can poll a URL works;
nothing in the app depends on a specific vendor.

## Backups and restore

Three layers, from Railway's documentation
([backups](https://docs.railway.com/volumes/backups),
[Postgres backup and restore](https://docs.railway.com/guides/postgres-backups-restores),
[point-in-time recovery](https://docs.railway.com/volumes/point-in-time-recovery)):

1. **Scheduled volume backups** on the Postgres service (Backups tab):
   enable daily and weekly. Retention differs between Railway pages;
   confirm it in the dashboard.
2. **Point-in-time recovery**, if your plan includes it: restores into a
   new service and leaves the original untouched. The window only starts
   when it is enabled, so enable it before go-live.
3. **Logical dump off Railway** (the only layer that survives deleting the
   project): weekly, from a trusted machine, using the Postgres service's
   public connection URL:

   ```bash
   SOURCE_DATABASE_URL='<railway public postgres url>' \
   KEEP_DUMP=backups/acceso-$(date +%F).dump \
   pnpm verify:restore
   ```

   This dumps (read-only), restores into a scratch `*_restore_check`
   database on your local Postgres, compares the exact row count of every
   table and the applied migrations, keeps the verified dump, and drops the
   scratch database. The dump contains personal data: keep it encrypted
   (for example an encrypted disk image) and delete dumps older than the
   retention period you set in the privacy notice.

**Verified so far (local only):** `verify:restore` was run against an
isolated local database (27 tables, 12 migrations at the time; all row
counts matched). It has **not** been run against the Railway database, and
no Railway volume backup or point-in-time restore has been rehearsed. A
local restore proves the script and dump format work; it is not evidence
that Railway backups exist or can be restored. Do both before go-live:
run the command above once, and restore a Railway backup into a separate
environment.

**To restore production data** after a bad data change: prefer PITR to
just before the change; otherwise a volume backup; otherwise
`pg_restore --clean --if-exists --no-owner -d '<url>' <file>.dump` into the
Postgres service while both app services are stopped. A deploy rollback
never reverts data.

## Migrations

Applied with `pnpm --filter @acceso/database db:migrate`
(`prisma migrate deploy`), today as a manual step before deploying code
that needs them (staging-setup.md step 5). Railway also supports a
pre-deploy command on the API service if you prefer it automated (see
deployment.md).

Rules: migrations are **additive** (new tables, nullable or defaulted
columns, indexes). Renames and drops use expand-and-contract across
releases, so the previous release keeps working against the new schema
and a code rollback never needs a schema rollback. Take a backup before
anything that rewrites or locks a large table.

Migrations added since `b20c7eb` (the last commit on Railway's `main`),
all additive in schema; apply them in order before deploying the code:

| Migration                                           | Adds                                                                                                                                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261105000000_add_password_reset_tokens`          | `password_reset_tokens` table                                                                                                                                                   |
| `20261106000000_add_whatsapp_notifications`         | WhatsApp opt-in columns on `notification_preferences`; an index on `notifications`                                                                                              |
| `20261107000000_bind_whatsapp_consent_and_outcomes` | WhatsApp outcome statuses (`SENDING`, `ACCEPTED`, `UNKNOWN`, `CANCELLED`), `providerMessageId`, consent bound to a number; turns off existing WhatsApp opt-ins (expected: none) |

## Rollback

Railway → service → Deployments → last known-good → **Rollback**. This
reuses that deployment's image and variables without a rebuild, while the
image is retained (24 hours to 15 days depending on plan,
[Railway docs](https://docs.railway.com/guides/roll-back-bad-deploy));
after that, **Redeploy** rebuilds from that commit. Roll back the web and
API services together if the release changed both. Because migrations are
additive, leave the schema as it is.

### Rolling back past the WhatsApp outcome migration

Applies only when rolling back to a release older than
`20261107000000_bind_whatsapp_consent_and_outcomes` (for example Railway's
current `main`, `b20c7eb`, or the `38e59e9` pilot-readiness release).

**First check whether anything needs doing** (read-only):

```sql
SELECT status, count(*) FROM notifications WHERE channel = 'WHATSAPP' GROUP BY status;
```

No rows: WhatsApp was never used; skip to step 4, and still keep
`WHATSAPP_PROVIDER` unset while the older release runs.

Why a procedure is needed: newer releases store WhatsApp outcomes as
`SENDING`, `ACCEPTED`, `UNKNOWN`, and `CANCELLED`. Older releases cannot read
those values (Prisma fails on an unknown enum value; the `38e59e9` pilot
metrics query reads WhatsApp statuses), and the `38e59e9` worker resends any
WhatsApp row that is `PENDING` or `FAILED` with fewer than 3 attempts (its
`deliverWhatsApp` sends for any status except `SENT`). So rows must never be
made `FAILED`/`PENDING` with attempts left — that would resend accepted,
ambiguous, or cancelled notices.

1. **Disable dispatch and drain.** In Railway, remove `WHATSAPP_PROVIDER`
   from the API service variables and redeploy the **current** release. With
   no provider the current code queues no WhatsApp messages and starts no
   retry timer. Wait until Railway shows only the new deployment (the old
   container has stopped) and then 2 more minutes (the attempt lease). The
   API logs must show no `WhatsApp delivery` lines after that.
2. **Prepare the records** (one transaction, preserves everything):
   `psql "<railway postgres url>" --single-transaction -f scripts/whatsapp-rollback/prepare.sql`.
   It copies all WhatsApp rows unchanged into `whatsapp_rollback_archive`,
   maps `ACCEPTED` → `SENT` (the older code's terminal state), and turns every
   other WhatsApp row into `FAILED` with the attempt limit used and its
   original state kept in `failureCode` (e.g. `ROLLBACK_CANCELLED:NOT_A_MEMBER`).
   Nothing becomes retryable. It refuses to run twice.
3. **Verify** (read-only): `psql "<url>" -f scripts/whatsapp-rollback/verify.sql`;
   both counts must be `0`.
4. **Roll back** the API and web services in Railway (above). Keep
   `WHATSAPP_PROVIDER` **unset for as long as the older release runs**: the
   `38e59e9` code would send under its older consent rules (a number change
   kept the previous consent), and `b20c7eb` has no WhatsApp support at all.
5. **Re-enabling delivery** is safe only after rolling **forward** to a release
   that includes `20261107000000_bind_whatsapp_consent_and_outcomes`, with
   migrations applied and WhatsApp still disabled. Then optionally run
   `scripts/whatsapp-rollback/restore-after-roll-forward.sql` to bring back the
   original `ACCEPTED` / `UNKNOWN` / `CANCELLED` labels (an attempt that was in
   flight becomes `UNKNOWN`; nothing is made sendable), confirm
   `SELECT count(*) FROM notifications WHERE channel = 'WHATSAPP' AND status IN ('PENDING','FAILED') AND "attemptCount" < 3;`
   returns `0`, and only then set `WHATSAPP_PROVIDER` again and redeploy.
   Drop `whatsapp_rollback_archive` once it has been reviewed; it holds
   visitor names and follows the same 30-day retention as delivery rows.

**Destructive alternative:** if the delivery records are not needed, run step
1, then `DELETE FROM notifications WHERE channel = 'WHATSAPP';` (in-app notices
are separate rows and are kept), then steps 4–5. This loses the record of
which notices were accepted, ambiguous, or cancelled.

The added enum values stay in the PostgreSQL type (they cannot be removed
without rebuilding it); that is harmless, because older releases only fail
when they read a row holding one, and step 2 leaves none.

The SQL is verified against the `38e59e9` worker's actual retry conditions in
`apps/api/test/whatsapp-rollback.e2e-spec.ts` (isolated test database). It has
not been run against Railway.

## Configuration and secrets

All variables are set in Railway service variables, never committed.
`.env.example` lists them with comments.

| Variable                                                | Service | Secret    | Notes                                                                                |
| ------------------------------------------------------- | ------- | --------- | ------------------------------------------------------------------------------------ |
| `DATABASE_URL`, `REDIS_URL`                             | API     | yes       | Railway references (`${{Postgres.DATABASE_URL}}`)                                    |
| `SESSION_SECRET`                                        | API     | yes       | Rotating it signs everyone out (acceptable in an incident)                           |
| `IDENTITY_HASH_SECRET`                                  | API     | yes       | **Do not rotate casually**: returning visitors' document lookup hashes stop matching |
| `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_PROVIDER=resend` | API     | key yes   | Required in production; activation and password-reset email                          |
| `CLIENT_IP_HEADER=x-real-ip`                            | API     | no        | Required on Railway for per-client rate limits                                       |
| `APP_URL`, `API_URL`                                    | API     | no        | https; `APP_URL` builds every emailed link                                           |
| `WHATSAPP_*`                                            | API     | token yes | Optional, see whatsapp-setup.md                                                      |
| `NEXT_PUBLIC_API_URL` (empty), `API_INTERNAL_URL`       | web     | no        | Build-time; change requires a rebuild                                                |

If a secret leaks: rotate it in Railway, redeploy, and for
`SESSION_SECRET` expect everyone to sign in again.

## Gate internet outage

The gate app needs a connection to authorize entry. It never shows a
cached result as current authorization: there is no offline mode, and
every "Confirmar entrada" is re-checked by the server in the same
transaction that records it. If the connection drops after a scan, the
guard sees **"Confirmación pendiente"**, and nothing is admitted on the
app's word.

Procedure for guards (print it at the gate):

1. Try another connection: phone mobile data or a hotspot. The app works
   on any connection.
2. If there is still no connection, **do not admit on the screen's last
   result**. Call the resident of the destination home and apply the
   community's manual procedure (identity document, resident confirmation).
3. Write each such entry in the **paper log**: date, time, visitor name,
   document type and last 4 digits, home, who authorized, guard name.
4. When the connection returns, report the paper entries to the
   administrator. They are not entered into the app as normal passes; the
   administrator keeps the paper log with the community's records.
5. If the outage lasts more than 15 minutes, the administrator informs
   residents that gate notices are delayed.

Offline authorization inside the app is out of scope unless separately
approved; it would need signed, short-lived passes and a reconciliation
design.

## Pilot measurements

Platform super admin → community page → **Medición del piloto** (or
`GET /api/v1/platform/organizations/:id/metrics?days=30`). Counts only:

| Question                           | Measure                                                                                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Do visitors complete registration? | invitations created vs registered, median minutes to register, expired unregistered                                                                    |
| Do gates work?                     | confirmed vs denied entries, denials by reason; failed scans from `gate_scan` log lines                                                                |
| How fast is confirmation?          | `durationMs` of `POST …/entries` in the request logs (server time; the guard's own decision time is not measured)                                      |
| Do notices arrive?                 | in-app count; WhatsApp accepted by Meta (not confirmed delivered), failed by code, unknown, cancelled                                                  |
| Where will support time go?        | pending and expired activations, activation email failures, import row errors; password-reset requests via `audit_events` (`PASSWORD_RESET_REQUESTED`) |

No new tracking was added for this: everything comes from records the app
already keeps, plus one log line per scan without the token or visitor.
