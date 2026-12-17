# API reference

The NestJS API uses `/api/v1`; health endpoints are unversioned. Controllers define
routes, shared Zod schemas define request validation, and `packages/types` defines response
contracts. This is a route index, not a generated OpenAPI specification.

Authentication is required except explicitly public routes such as sign-in, activation,
password recovery, invitation resolution/registration, pass resolution, and health checks.
Public token routes still require valid capabilities and enforce rate limits. Community
routes require appropriate active memberships; gate routes verify guard assignments.
Installation-admin routes require the platform role. Read each controller/service before
building an alternate client; a route name alone does not describe its permissions.

Use `apps/web/src/lib/api.ts` and `resources.ts` as client examples. Refresh uses the auth
cookie, while authenticated requests use the access token. Preserve credential/origin
handling. Validation errors and authorization failures must be handled explicitly.
Admission requires the request's idempotency key and a server-confirmed decision; scans
are read-only. Never store raw token URLs in public logs.

Manual delivery does not add a public mailbox or return password-recovery tokens. Account
messages are operator-private; provisioning responses may contain authorized activation links.

| Method | Path                                                                                 | Controller (under `apps/api/src`)                         |
| ------ | ------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| GET    | `/api/v1/organizations/:organizationId/access`                                       | `access/access.controller.ts`                             |
| GET    | `/api/v1/organizations/:organizationId/access/current`                               | `access/access.controller.ts`                             |
| GET    | `/api/v1/access-passes/resolve/:token`                                               | `access-passes/access-pass-resolve.controller.ts`         |
| GET    | `/api/v1/organizations/:organizationId/audit`                                        | `audit/audit.controller.ts`                               |
| POST   | `/api/v1/auth/login`                                                                 | `auth/auth.controller.ts`                                 |
| POST   | `/api/v1/auth/refresh`                                                               | `auth/auth.controller.ts`                                 |
| POST   | `/api/v1/auth/activate`                                                              | `auth/auth.controller.ts`                                 |
| POST   | `/api/v1/auth/password-reset/request`                                                | `auth/auth.controller.ts`                                 |
| POST   | `/api/v1/auth/password-reset/inspect`                                                | `auth/auth.controller.ts`                                 |
| POST   | `/api/v1/auth/password-reset/complete`                                               | `auth/auth.controller.ts`                                 |
| POST   | `/api/v1/auth/invitation`                                                            | `auth/auth.controller.ts`                                 |
| POST   | `/api/v1/auth/accept-invitation`                                                     | `auth/auth.controller.ts`                                 |
| POST   | `/api/v1/auth/logout`                                                                | `auth/auth.controller.ts`                                 |
| POST   | `/api/v1/auth/logout-all`                                                            | `auth/auth.controller.ts`                                 |
| GET    | `/api/v1/auth/me`                                                                    | `auth/auth.controller.ts`                                 |
| GET    | `/api/v1/organizations/:organizationId/gates`                                        | `gates/gates.controller.ts`                               |
| POST   | `/api/v1/organizations/:organizationId/gates`                                        | `gates/gates.controller.ts`                               |
| GET    | `/api/v1/organizations/:organizationId/gates/:gateId`                                | `gates/gates.controller.ts`                               |
| PATCH  | `/api/v1/organizations/:organizationId/gates/:gateId`                                | `gates/gates.controller.ts`                               |
| POST   | `/api/v1/organizations/:organizationId/gates/:gateId/guards`                         | `guards/gate-guards.controller.ts`                        |
| DELETE | `/api/v1/organizations/:organizationId/gates/:gateId/guards/:membershipId`           | `guards/gate-guards.controller.ts`                        |
| GET    | `/api/v1/organizations/:organizationId/guards`                                       | `guards/guards.controller.ts`                             |
| POST   | `/api/v1/organizations/:organizationId/guards`                                       | `guards/guards.controller.ts`                             |
| GET    | `/api/v1/organizations/:organizationId/guards/:membershipId`                         | `guards/guards.controller.ts`                             |
| PATCH  | `/api/v1/organizations/:organizationId/guards/:membershipId`                         | `guards/guards.controller.ts`                             |
| POST   | `/api/v1/organizations/:organizationId/guards/:membershipId/resend-activation`       | `guards/guards.controller.ts`                             |
| GET    | `/health`                                                                            | `health/health.controller.ts`                             |
| GET    | `/health/ready`                                                                      | `health/health.controller.ts`                             |
| GET    | `/api/v1/invitations/resolve/:token`                                                 | `invitations/invitation-resolve.controller.ts`            |
| GET    | `/api/v1/me/invitations`                                                             | `invitations/invitations.controller.ts`                   |
| POST   | `/api/v1/me/invitations`                                                             | `invitations/invitations.controller.ts`                   |
| GET    | `/api/v1/me/invitations/:invitationId`                                               | `invitations/invitations.controller.ts`                   |
| POST   | `/api/v1/me/invitations/:invitationId/revoke`                                        | `invitations/invitations.controller.ts`                   |
| POST   | `/api/v1/me/invitations/:invitationId/pass/revoke`                                   | `invitations/invitations.controller.ts`                   |
| GET    | `/api/v1/me/units`                                                                   | `me/me.controller.ts`                                     |
| GET    | `/api/v1/me/gates`                                                                   | `me/me.controller.ts`                                     |
| GET    | `/api/v1/me/vehicles`                                                                | `me/me.controller.ts`                                     |
| POST   | `/api/v1/me/vehicles`                                                                | `me/me.controller.ts`                                     |
| GET    | `/api/v1/me/notifications`                                                           | `notifications/notifications.controller.ts`               |
| GET    | `/api/v1/me/notifications/unread-count`                                              | `notifications/notifications.controller.ts`               |
| GET    | `/api/v1/me/notifications/preferences`                                               | `notifications/notifications.controller.ts`               |
| PATCH  | `/api/v1/me/notifications/preferences`                                               | `notifications/notifications.controller.ts`               |
| POST   | `/api/v1/me/notifications/:id/read`                                                  | `notifications/notifications.controller.ts`               |
| POST   | `/api/v1/me/notifications/read-all`                                                  | `notifications/notifications.controller.ts`               |
| GET    | `/api/v1/organizations/:organizationId/members`                                      | `organizations/members.controller.ts`                     |
| GET    | `/api/v1/organizations/:organizationId/members/:membershipId`                        | `organizations/members.controller.ts`                     |
| GET    | `/api/v1/organizations/:organizationId/dashboard`                                    | `organizations/organization-settings.controller.ts`       |
| GET    | `/api/v1/organizations/:organizationId/settings`                                     | `organizations/organization-settings.controller.ts`       |
| PATCH  | `/api/v1/organizations/:organizationId/settings`                                     | `organizations/organization-settings.controller.ts`       |
| GET    | `/api/v1/organizations/:organizationId/policy`                                       | `organizations/organization-settings.controller.ts`       |
| PATCH  | `/api/v1/organizations/:organizationId/policy`                                       | `organizations/organization-settings.controller.ts`       |
| GET    | `/api/v1/platform/organizations`                                                     | `platform/platform.controller.ts`                         |
| GET    | `/api/v1/platform/organizations/email-status`                                        | `platform/platform.controller.ts`                         |
| POST   | `/api/v1/platform/organizations`                                                     | `platform/platform.controller.ts`                         |
| GET    | `/api/v1/platform/organizations/:organizationId/administrators`                      | `platform/platform.controller.ts`                         |
| POST   | `/api/v1/platform/organizations/:organizationId/administrators`                      | `platform/platform.controller.ts`                         |
| POST   | `/api/v1/platform/organizations/:organizationId/administrators/:membershipId/resend` | `platform/platform.controller.ts`                         |
| POST   | `/api/v1/platform/organizations/:organizationId/administrators/:membershipId/revoke` | `platform/platform.controller.ts`                         |
| GET    | `/api/v1/platform/organizations/:organizationId/dashboard`                           | `platform/platform.controller.ts`                         |
| GET    | `/api/v1/platform/organizations/:organizationId/metrics`                             | `platform/platform.controller.ts`                         |
| GET    | `/api/v1/platform/organizations/:organizationId/units`                               | `platform/platform.controller.ts`                         |
| GET    | `/api/v1/platform/organizations/:organizationId/access`                              | `platform/platform.controller.ts`                         |
| GET    | `/api/v1/platform/organizations/:organizationId/access/current`                      | `platform/platform.controller.ts`                         |
| GET    | `/api/v1/organizations/:organizationId/residents`                                    | `residents/residents.controller.ts`                       |
| POST   | `/api/v1/organizations/:organizationId/residents`                                    | `residents/residents.controller.ts`                       |
| POST   | `/api/v1/organizations/:organizationId/residents/import`                             | `residents/residents.controller.ts`                       |
| GET    | `/api/v1/organizations/:organizationId/residents/:membershipId`                      | `residents/residents.controller.ts`                       |
| PATCH  | `/api/v1/organizations/:organizationId/residents/:membershipId`                      | `residents/residents.controller.ts`                       |
| POST   | `/api/v1/organizations/:organizationId/residents/:membershipId/resend-activation`    | `residents/residents.controller.ts`                       |
| POST   | `/api/v1/organizations/:organizationId/units/:unitId/residents`                      | `residents/unit-residents.controller.ts`                  |
| DELETE | `/api/v1/organizations/:organizationId/units/:unitId/residents/:membershipId`        | `residents/unit-residents.controller.ts`                  |
| GET    | `/api/v1/security/gates/:gateId/events`                                              | `security/security.controller.ts`                         |
| POST   | `/api/v1/security/gates/:gateId/scan`                                                | `security/security.controller.ts`                         |
| POST   | `/api/v1/security/gates/:gateId/entries`                                             | `security/security.controller.ts`                         |
| GET    | `/api/v1/security/gates/:gateId/units`                                               | `security/security.controller.ts`                         |
| POST   | `/api/v1/security/gates/:gateId/lookup`                                              | `security/security.controller.ts`                         |
| POST   | `/api/v1/security/gates/:gateId/manual-entries`                                      | `security/security.controller.ts`                         |
| GET    | `/api/v1/organizations/:organizationId/units`                                        | `units/units.controller.ts`                               |
| POST   | `/api/v1/organizations/:organizationId/units`                                        | `units/units.controller.ts`                               |
| GET    | `/api/v1/organizations/:organizationId/units/:unitId`                                | `units/units.controller.ts`                               |
| PATCH  | `/api/v1/organizations/:organizationId/units/:unitId`                                | `units/units.controller.ts`                               |
| GET    | `/api/v1/organizations/:organizationId/vehicles`                                     | `vehicles/vehicles.controller.ts`                         |
| POST   | `/api/v1/organizations/:organizationId/vehicles`                                     | `vehicles/vehicles.controller.ts`                         |
| GET    | `/api/v1/organizations/:organizationId/vehicles/:vehicleId`                          | `vehicles/vehicles.controller.ts`                         |
| POST   | `/api/v1/invitations/:token/register`                                                | `visitor-registration/visitor-registration.controller.ts` |
| GET    | `/api/v1/organizations/:organizationId/visitors`                                     | `visitors/visitors.controller.ts`                         |
| GET    | `/api/v1/organizations/:organizationId/visitors/:visitorId`                          | `visitors/visitors.controller.ts`                         |
| PATCH  | `/api/v1/organizations/:organizationId/visitors/:visitorId`                          | `visitors/visitors.controller.ts`                         |

Update this index when controller routes change. See [security](security.md) and [architecture](architecture.md).
