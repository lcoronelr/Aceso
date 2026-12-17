# Testing

## Fast checks

Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:setup`, and `pnpm build`.
Unit tests include validation, access decisions, environment safety, and message providers.
Setup tests use temporary directories and fake process runners, not real infrastructure.

## API integration tests

Set `TEST_DATABASE_URL` to a separate migrated database and `TEST_REDIS_URL` to a separate
Redis instance or logical database. Test setup truncates tables and clears rate-limit keys.
Never point these variables at application data. With your configured local environment:

```sh
node scripts/with-env.mjs pnpm db:migrate:test
node scripts/with-env.mjs pnpm test:integration
```

## Browser tests

Install Playwright browsers with `pnpm exec playwright install chromium webkit`.
Provide `E2E_DATABASE_URL` for a disposable database ending in `_e2e`. The PostgreSQL user
must be able to recreate it. The runner also needs `psql` and either `redis-server` or
an isolated `E2E_REDIS_URL`. No default database password is embedded in the runner.

```sh
pnpm verify:e2e --project=chromium
```

The runner generates a temporary test password, creates per-project fixtures, builds and
starts the API/web on separate ports, runs Playwright, and stops its processes. It does
not use the local demo seed or its credentials. The database is dropped and recreated;
application and test database URLs must differ.

Projects cover desktop Chromium, Android-shaped Chromium, and iPhone-shaped WebKit.
Tests cover invitations, admission, onboarding, imports, lookup, recovery, and UI errors.
Physical camera testing is separate: see [device testing](../../docs/device-testing.md).

Traces and server logs are local artifacts under `test-results` and `e2e-logs`; review them
before sharing because they can contain synthetic account or token data. CI uses isolated
service containers and the same runner. `E2E_SKIP_BUILD=1` is only for reusing an already
matching build during development.
