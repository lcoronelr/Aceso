# Local setup

## Fresh checkout

Use Node.js 22+, pnpm 9.15.0, Docker, and Compose. Install dependencies with
`pnpm install --frozen-lockfile`, then run `pnpm setup` and `pnpm dev`.
Docker must be running. The web/API use ports 3000/4000; PostgreSQL/Redis use 5432/6379.
Database and cache ports bind to loopback. The dev app itself is not a hardened public deployment.

Setup generates distinct signing and identity secrets, a database password, and an
absolute manual-outbox path in `.env`. The demo seed generates a random password in
`.local/demo-credentials.json`. Both files are private and ignored by Git.
The seed is restricted to development and loopback databases without non-demo accounts.
It creates a community, one home, one gate, and four role accounts; create invitations
through the application to exercise the full flow.

## Existing checkout

Setup never overwrites `.env`. Add missing settings from `.env.example`, especially
`POSTGRES_PASSWORD`, `EMAIL_PROVIDER=manual`, and an absolute `EMAIL_OUTBOX_DIR`.
Use the existing PostgreSQL volume's password in both connection URLs and
`POSTGRES_PASSWORD`: changing a Compose variable does not change an initialized database.
Do not delete volumes to fix a password mismatch unless their contents are disposable.

If an existing environment has real accounts, do not seed it. Use a separate development
database. The seed updates demo account hashes to match its private credential file;
removing that file generates a new demo password on the next seed run.

## Running commands with local configuration

`pnpm dev` loads `.env` automatically. For other commands:

```sh
node scripts/with-env.mjs pnpm db:migrate
node scripts/with-env.mjs pnpm db:seed
node scripts/with-env.mjs pnpm db:migrate:test
node scripts/with-env.mjs pnpm test:integration
```

Explicit shell environment settings override `.env` in this wrapper. `pnpm setup`
uses its local file as the source of truth and validates the development database targets.
The wrapper parses environment data; it does not execute shell content from the file.

## Messages and recovery

Manual mode saves messages in the configured private directory. Open the JSON locally
and use `payload.activationUrl` or `payload.resetUrl` for your test account. Never paste
these files into an issue or serve the directory over HTTP. Recovery links expire after
30 minutes and work once. See [operations](operations.md) for deployed handling.
