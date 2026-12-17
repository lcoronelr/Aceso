# Self-hosting

Run two application services (Next.js web and NestJS API), PostgreSQL, and Redis.
Use your own hosting and domains. GitHub provides the source and CI, not a running backend.
Docker Compose in the repository is a local infrastructure helper, not a complete production stack.

## Configure

Start from `.env.example` in a private deployment environment. Generate unique
`SESSION_SECRET` and `IDENTITY_HASH_SECRET` values with `openssl rand -hex 32`.
Use your own database credentials and keep PostgreSQL/Redis off the public network.
Set `NODE_ENV=production`, HTTPS `APP_URL`/`API_URL`, and the actual API port.

Choose account-message delivery:

- `EMAIL_PROVIDER=manual`: set `EMAIL_OUTBOX_DIR` to an absolute, private, persistent
  directory owned by the API user. Mount it with owner-only permissions. The operator
  must securely deliver activation/recovery links. No API key is needed.
- `EMAIL_PROVIDER=resend`: configure your own `EMAIL_FROM` and `RESEND_API_KEY`.
- `dev` is a test/local capture provider and is rejected in deployed environments.

WhatsApp stays disabled unless explicitly configured. See [WhatsApp](whatsapp-setup.md).

## Build

From the repository root:

```sh
docker build -f infrastructure/docker/api.Dockerfile -t acceso-api .
docker build -f infrastructure/docker/web.Dockerfile -t acceso-web \
  --build-arg NEXT_PUBLIC_API_URL=https://api.example.com .
```

The browser API URL is baked into the web image. For a same-origin proxy, set
`NEXT_PUBLIC_API_URL` to the public web origin and `API_INTERNAL_URL` to the API origin
reachable by the web server at build configuration time. Rebuild when these change.
Do not put credentials in either URL. The web listens on port 3000 and the API defaults
to 4000. Inject secrets into the API at runtime, never into image layers.

## Migrate and bootstrap

On a trusted operator checkout with dependencies and generated Prisma client:

```sh
pnpm db:generate
pnpm exec turbo run build --filter=@acceso/database...
node scripts/with-env.mjs pnpm db:migrate
pnpm admin:create
```

Configure that checkout's private `.env` to point to the intended deployed database.
`admin:create` requires an interactive terminal and an empty user database. It generates
an administrator password in an owner-only `.local/administrator-*.json` file. Read it
locally, save the password in your password manager, and delete the file. Never run the
demo seed against a deployed database.

Sign in at `/login`, create a community in `/platform`, deliver its administrator's
activation link securely, then configure units, gates, residents, and guards through the UI.

## Network and readiness

Terminate TLS at a trusted reverse proxy. Configure `TRUST_PROXY` for known proxy hops
or CIDRs, or `CLIENT_IP_HEADER` for a header your edge overwrites. Do not trust arbitrary
client forwarding headers. CORS permits the configured app origin; add extra origins only
when needed. Check `/health` and `/health/ready` on the API and `/login` on the web.

Configure private backups, a persistent manual outbox if used, monitoring, and a manual
gate procedure for outages. Customize installation notices before collecting real data.
Complete the [deployment checklist](pilot-checklist.md).

CI validates builds and tests but does not publish or deploy your installation. Require
successful checks before deploying and retain a known-good image for rollback.
