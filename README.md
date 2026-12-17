# Acceso

An MIT-licensed, self-hosted visitor access app you can clone, run, and adapt.
Residents invite visitors, visitors receive QR passes, and guards validate entry.
No subscription, license key, maintainer account, or external messaging service is required.

## Try it locally

Install Node.js 22+, pnpm 9.15.0, and Docker with Compose. Then:

```sh
git clone <your-fork-url> acceso
cd acceso
pnpm install --frozen-lockfile
pnpm setup
pnpm dev
```

Open <http://localhost:3000>. Read `.local/demo-credentials.json` on your own machine
for the generated demo password and four role accounts. No shared password is published.
Use separate browser profiles to try the administrator, resident, and guard roles.
Follow the [demo walkthrough](docs/demo.md).

`pnpm setup` generates a private `.env`, starts local PostgreSQL and Redis, generates
the Prisma client, builds database dependencies, applies migrations, and seeds synthetic
data. It preserves existing `.env` files and refuses remote databases. If upgrading
an existing checkout, see [local setup](docs/local-setup.md) before rerunning setup.

Generated secrets and local credentials are ignored by Git and excluded from Docker
builds. Never upload `.env`, `.local`, snapshots, or data exports. The setup is for a
private development machine, not a public demo server.

## What you can build on

- Resident invitations, recurring access, QR passes, revocation, and entry history.
- Visitor registration without an account or native app installation.
- Guard scanning and manual lookup with server-enforced gate permissions.
- Community administration: units, people, gates, vehicles, policies, and audit records.
- Separate communities in one installation, with installation-admin onboarding.
- In-app notifications, manual account-message delivery, and optional email/WhatsApp.
- Responsive Spanish and English interfaces.

Authentication remains required for privileged roles. Open source means people can
reuse the code; it does not make resident and visitor records public. Offline scanning,
automatic gate opening, document uploads, and exit/occupancy tracking are not implemented.

## Make it yours

Start with [customization](docs/customization.md). Branding, dictionaries, policy defaults,
and domain modules are separated so you can adapt them without rebuilding everything.

| Area                                   | Location                |
| -------------------------------------- | ----------------------- |
| Next.js web app                        | `apps/web`              |
| NestJS API                             | `apps/api`              |
| Prisma schema and migrations           | `packages/database`     |
| Shared validation, security, types, UI | `packages/*`            |
| Browser tests                          | `tests/e2e`             |
| Container builds                       | `infrastructure/docker` |

## Run your own installation

Follow [self-hosting](docs/deployment.md), then the [deployment checklist](docs/pilot-checklist.md).
Use `pnpm admin:create` against a migrated, empty database to create your first
installation administrator. It generates a private credential file; it never resets
an existing account. Sign in, create a community in `/platform`, and invite its admin.

Manual message delivery needs no API key: activation and recovery messages are written
to a private operator outbox. The operator verifies the recipient and shares the link
securely. Resend and WhatsApp are optional integrations using your own accounts.
Hosting and optional services may cost money; this repository supplies no hosted backend.
GitHub Pages cannot run the API, PostgreSQL, Redis, or the Next.js server.

## Work on the code

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm test:setup
pnpm build
pnpm format:check
```

Integration and browser tests require separate databases. See [testing](tests/e2e/README.md).
Do not point destructive test commands at a real installation.

See the [documentation index](docs/README.md), [contribution guide](CONTRIBUTING.md),
and [MIT license](LICENSE). The application notice templates in `apps/web/src/legal`
must be customized for each installation; they are separate from the code license.
