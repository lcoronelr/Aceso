# A separate staging installation

Use staging to test your own changes before collecting real data. No project-owned staging
account or domain is provided. Any container host can be used; Railway is one optional example.

Create separate PostgreSQL, Redis, API, and web services. Build the application images
from the supplied Dockerfiles. Set environment variables and web build arguments as
described in [deployment](deployment.md), using only your own domains and credentials.

For manual delivery, mount an owner-only persistent directory into the API and configure
its absolute `EMAIL_OUTBOX_DIR`. An ephemeral filesystem can lose undelivered messages.
Configure health checks for `/health/ready` and `/login`, and make deployment wait for CI.

Apply migrations using an operator environment, then run `pnpm admin:create` against the
empty staging database. Create synthetic users through the UI. Do not seed the publicly
reachable instance, copy production data, or reuse production secrets.

Verify the complete workflow, account recovery, permissions, trusted proxy client IPs,
and backup restoration before using equivalent configuration in production.
Provider dashboards change; map these requirements to the current controls on your host.
