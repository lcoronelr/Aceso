# Architecture

Acceso is a pnpm/Turbo monorepo with a Next.js frontend, a modular NestJS API,
PostgreSQL through Prisma, and Redis. It is designed to run as one self-hosted
installation with one or more isolated communities.

## Request flow

Browser → Next.js interface → NestJS API → domain services → PostgreSQL.
Redis supports shared rate limits. Notification side effects are separate from admission
transactions so a delivery failure does not reverse a recorded entry.
The frontend uses polling for fresh activity; there is no general WebSocket event stream.

## Modules

| Responsibility                        | Location                                                 |
| ------------------------------------- | -------------------------------------------------------- |
| Session auth, activation, recovery    | `apps/api/src/auth`, `provisioning`                      |
| Community configuration and people    | `organizations`, `units`, `residents`, `guards`, `gates` |
| Invitations and registration          | `invitations`, `visitor-registration`, `access-passes`   |
| Gate decisions and entry              | `security`, `access`                                     |
| Notifications and delivery            | `notifications`                                          |
| Installation administration           | `platform`                                               |
| Audit records                         | `audit`                                                  |
| Shared policies, contracts, utilities | `packages/validation`, `types`, `security`, `config`     |

## Authentication and scope

Accounts are separate from community memberships. Active memberships determine a user's
roles within each community; guard assignments further restrict accessible gates.
Installation administrators have audited cross-community visibility. A client-selected
organization or gate is never sufficient authorization.

Access JWTs are short-lived; refresh tokens rotate and reuse revokes sessions. Account
activation and recovery use separate expiring, single-use tokens stored as hashes.

## Entry transaction

A scan is read-only. Entry confirmation rechecks validity, membership/gate access,
visitor blocks, identity requirements, recurrence, revocation, and remaining uses.
Consumption and the access event are committed together with concurrency and idempotency
protection. Do not split those writes when extending the app.

## Notifications

In-app notifications require no external service. Account messages can use a private
manual file outbox, Resend, or the test/development capture provider. WhatsApp is optional,
with explicit recipient consent and in-process retry/retention work. There is no separate
BullMQ service required to run the application.

## Extending

Use [customization](customization.md), [API](api.md), and [database](database.md).
Deployment uses the two Dockerfiles or equivalent Node processes, plus PostgreSQL and
Redis. A static GitHub Pages deployment cannot run this architecture.
