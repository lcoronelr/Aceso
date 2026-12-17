# Database

The source of truth is `packages/database/prisma/schema.prisma`. Committed migrations
are in `packages/database/prisma/migrations`; never modify a migration already applied
to someone else's database.

## Main relationships

- `User` owns authentication data; `OrganizationMembership` assigns community roles.
- `Organization` has units, gates, policies, residents, visitors, invitations, and events.
- `ResidentUnitMembership` connects residents to units; `GuardGateAssignment` connects
  guard memberships to gates.
- `Invitation` has a registration token hash, validity window, and access rules.
- Registration associates a `Visitor`, optional `VisitorIdentity`, `ConsentRecord`, and
  `AccessPass`. Invitation and pass tokens are distinct.
- `AccessEvent` records decisions/entry; `AuditEvent` records security-sensitive activity.
- `ActivationToken`, `PasswordResetToken`, `Session`, and `RefreshToken` support account security.
- Notifications/preferences and WhatsApp delivery records support optional messaging.

Full identity-document numbers are not stored: the application uses a keyed lookup hash
and masked suffix. Database records still contain personal information and need protection.

## Commands

```sh
pnpm db:generate
node scripts/with-env.mjs pnpm db:migrate
node scripts/with-env.mjs pnpm db:migrate:test
```

For a new local schema change, use the database package's `db:migrate:dev` command
against a disposable development database. Review the generated SQL. Deployed instances
use `prisma migrate deploy` (the `db:migrate` script), not `db push`.

## Demo versus real data

`pnpm setup` creates synthetic local accounts with a generated private password. The
seed rejects deployed environments, remote hosts, and non-demo accounts. It does not
create published pass tokens; use the resident UI to create invitations.

For a real installation, migrate an empty database and run `pnpm admin:create` in an
operator terminal. The command serializes bootstrap, refuses any existing user, creates
one installation administrator and an audit record, and writes credentials to a private
local file. It does not promote or reset existing users.

Integration tests truncate their isolated test database; browser tests recreate their
`_e2e` database. Never use application data for either.

## Operations

Back up before upgrades. Test restores into an isolated database and keep required
identity/signing secrets with appropriately protected recovery material. A backup without
its identity lookup secret cannot reproduce existing document lookups.
General visitor/account retention is operator-managed; no blanket automatic deletion
schedule is implemented. See [operations](operations.md).
