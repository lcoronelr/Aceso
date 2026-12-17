# Operations

The installation operator owns availability, data handling, credentials, and recovery.
The repository does not include a managed service or automatic production deployment.

## Manual account-message delivery

With `EMAIL_PROVIDER=manual`, activation and password-reset messages are written as
owner-only JSON files under `EMAIL_OUTBOX_DIR`. Treat the directory like a credential
vault: restrict access to trusted operators, persist it across container restarts, and
never mount it into the web server or expose it as a download route.

Verify the intended recipient through your established identity process before sharing
`payload.activationUrl` or `payload.resetUrl` over a trusted channel. A recovery request
is not proof of identity. The public recovery endpoint deliberately does not reveal whether
an account exists and never returns its recovery token.

Activation links can also be shown to the authenticated provisioning administrator by
the existing app workflow. Manual status means the message was saved, not that email was
sent. Recovery links expire in 30 minutes. Deliver promptly; if expired, request another.
Delete handled/expired outbox files according to your policy. There is no automatic file
outbox purge. Do not back them up to public or shared artifact stores.

## First administrator and recovery

Use `pnpm admin:create` once on an empty migrated database. It cannot reset, overwrite,
or promote an existing user. For existing accounts use the app's password recovery flow.
If outbox access is lost, restore operator access to the private storage before issuing
new recovery requests. Never disable authentication to recover an installation.

## Monitor

Check API liveness/readiness, application error rates, database space, Redis availability,
outbox write failures, and notification failures. `MANUAL_OUTBOX_UNAVAILABLE` means the
API cannot safely write the outbox; check ownership, permissions, and the volume mount.
Do not print message bodies, credentials, or raw links to public logs.

## Backup and restore

Back up PostgreSQL and essential configuration/secrets to private storage. Protect the
identity-hash secret: changing it affects document lookup. Store recovery material outside
the application host. Restore periodically into an isolated environment, verify migrations,
record counts, and the invitation/entry workflow with synthetic data.

Use `scripts/verify-restore.sh` only after reviewing its arguments and target protections.
Never run restore drills against the live database. Redis rate-limit state is not the
application source of truth, but losing it resets throttling state.

## Upgrade and rollback

Read migration SQL and take a backup before upgrades. Test on a separate instance,
apply migrations, deploy known images, and check readiness and role workflows. Rollback
code only if it remains compatible with the new schema. The optional WhatsApp rollback
SQL in `scripts/whatsapp-rollback` needs careful review against your schema and backup.

## Retention and incidents

General visitor/account retention is not automated. Define a retention period, implement
and test your deletion process, and account for backup copies. WhatsApp delivery cleanup
is a separate limited mechanism, not general personal-data deletion.

For credential exposure, revoke/rotate affected service credentials and invalidate sessions
as appropriate. Deleting a file in a new commit does not remove it from Git history.
Restrict access, investigate logs privately, and restore service only after the cause is addressed.
