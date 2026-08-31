# MASTER ENGINEERING PROMPT — CONDOMINIUM DIGITAL ACCESS PLATFORM

> **Historical document — not a living status doc.** This is the founding
> engineering prompt that seeded this repository's initial development,
> preserved as-is for context. It describes the original target scope and
> reads as an instruction set ("You are acting as..."), not a description
> of what exists today. For current implementation status, phase-by-phase
> history, and what's actually built vs. still planned, see
> [architecture.md](./architecture.md#current-status) and
> [product.md](./product.md).

You are acting as the principal software architect, senior full-stack engineer, DevOps engineer, security engineer, QA engineer, and technical product manager for this repository.

We are building a production-quality SaaS platform for condominiums and gated residential communities, initially targeting Nicaragua and later Latin America.

The platform digitizes visitor access to residential communities.

The product must allow:

1. Condominium administrators to manage communities, homes, residents, guards, gates, visitors and access policies.
2. Residents to invite visitors.
3. Visitors to register from a mobile webpage without downloading an app.
4. The system to generate secure, time-limited QR access passes.
5. Security guards to scan those passes at residential gates.
6. The system to immediately determine whether the visitor is authorized.
7. Guards to admit or reject visitors.
8. Residents and administrators to receive/access entry information.
9. Every important security-related action to create an immutable audit record.
10. The system to continue operating in a limited degraded mode during short internet outages.

This is not just a QR generator.

This is a multi-tenant physical access-management SaaS system.

---

# PRODUCT WORKING NAME

Use:

**Acceso**

as a temporary internal working name.

Keep branding isolated so it can easily be renamed later.

Do not hard-code the name throughout business logic.

---

# PRIMARY PRODUCT PHILOSOPHY

The system should make residential visitor admission take approximately seconds rather than requiring guards to:

- call residents,
- manually copy identification information,
- search paper notebooks,
- manually write license plates,
- repeatedly ask frequent visitors for the same information.

The system must prioritize:

1. Security
2. Reliability
3. Simplicity
4. Speed
5. Auditability
6. Privacy
7. Low hardware requirements

Do not sacrifice security merely to make implementation easier.

---

# MVP STRATEGY

Do NOT build native iOS and Android applications initially.

Build a responsive Progressive Web Application.

The PWA must work well on:

- iPhone
- Android
- tablets
- desktop computers

Visitors must never be required to install an application.

A resident should be able to send an invitation through WhatsApp.

The visitor clicks a URL.

The visitor completes registration.

The visitor receives a QR pass.

The visitor presents it at the gate.

The guard scans it.

---

# TECHNOLOGY STACK

Use a modern TypeScript monorepo.

Preferred architecture:

## Frontend

- Next.js
- React
- TypeScript
- Tailwind CSS
- PWA support
- accessible reusable component library
- responsive mobile-first UI

## Backend

Use a clearly separated backend/API architecture even if hosted inside the monorepo.

Preferred:

- Node.js
- TypeScript
- NestJS OR a well-structured Next.js API layer if architectural simplicity strongly favors it

Do not create unnecessary microservices for V1.

Build a modular monolith.

Organize the backend by business domains so services can later be separated if necessary.

## Database

PostgreSQL.

Use:

- Prisma ORM
- database migrations
- seed scripts
- indexes
- foreign keys
- uniqueness constraints
- transactions where necessary

## Cache / temporary storage

Redis.

Use Redis for things such as:

- rate limiting
- short-lived QR validation caching
- OTP throttling
- temporary session-related data
- background-job coordination where appropriate

Do not make Redis the system of record.

## Background processing

Use a reliable job queue such as BullMQ when asynchronous jobs are required.

Examples:

- sending notifications
- sending invitation messages
- cleaning expired passes
- generating reports
- retrying failed notifications

## Object storage

Use S3-compatible object storage.

Do not store uploaded identification images directly inside PostgreSQL.

Store only protected references/metadata.

Identity-document uploads must use:

- private buckets
- signed URLs
- strict access permissions
- retention policies

## Containerization

Docker.

Provide:

- Dockerfile
- docker-compose.yml for local development
- separate production Docker configuration where appropriate

Local development should require as little manual setup as reasonably possible.

---

# REPOSITORY ARCHITECTURE

Create a clean monorepo.

Suggested structure:

/apps
/web
/api

/packages
/ui
/database
/config
/types
/validation
/security
/eslint-config
/typescript-config

/infrastructure
/docker
/deployment

/docs
architecture.md
security.md
api.md
database.md
deployment.md
product.md
threat-model.md

/tests
/e2e

.github
/workflows

Jenkinsfile

README.md

Modify this structure if there is a compelling architectural reason, but explain the reason before doing so.

---

# MULTI-TENANT ARCHITECTURE

This is a SaaS platform serving many different condominiums.

Create:

Organization

An Organization represents:

- condominium
- residential community
- gated neighborhood
- apartment complex

EVERY tenant-owned record must be scoped to an organization.

Never trust organizationId supplied by the frontend as authorization.

Organization context must be determined from the authenticated user's membership and permissions.

Prevent cross-tenant access.

This is a critical security requirement.

---

# USER TYPES

Implement role-based access control.

Initial roles:

## PLATFORM_SUPER_ADMIN

Internal company administrator.

Can:

- create organizations
- disable organizations
- manage subscription status
- access operational tools
- view platform health

Must NOT casually access resident or visitor sensitive data.

Sensitive access should be audited.

## ORGANIZATION_ADMIN

Condominium administrator.

Can manage:

- organization settings
- homes/units
- residents
- security guards
- gates
- visitor policies
- recurring access
- reports
- audit records allowed for that organization
- blocked visitors
- vehicles

## RESIDENT

Can:

- view own home
- invite visitors
- revoke own invitations
- see own visitor history
- create recurring authorized visitors where policy allows
- manage own household vehicles where policy allows
- view arrival notifications

Cannot inspect other residents' visitors.

## SECURITY_GUARD

Can:

- scan passes
- manually search permitted visitor records
- confirm entry
- confirm exit
- reject entry
- select rejection reason
- perform approved manual-entry workflow

Guard must only see information required to perform gate duties.

## VISITOR

Does not require a permanent account for basic invitations.

Visitor interacts through secure invitation URLs.

---

# CORE DATA MODEL

Design normalized PostgreSQL models for at least:

User

Organization

OrganizationMembership

Unit

ResidentUnitMembership

Gate

GuardGateAssignment

Visitor

VisitorIdentity

Invitation

AccessPass

AccessEvent

Vehicle

VisitorVehicle

ResidentVehicle

BlockedEntity

AuditEvent

Notification

OrganizationPolicy

Device

SecuritySession

RefreshToken or equivalent secure session mechanism

ConsentRecord

DataRetentionRecord where useful

Possible later entities:

Amenity

Reservation

Package

Contractor

EmployeeAccessProfile

Subscription

Invoice

Do not implement later entities during the first MVP unless required.

---

# UNIT MODEL

A Unit should support different residential models.

Fields could include:

id
organizationId
code
displayName
building
floor
unitNumber
lotNumber
status
createdAt
updatedAt

Examples:

Casa 34

Torre A - Apartamento 402

Lote 71

---

# INVITATION TYPES

Create an extensible invitation/access policy model.

MVP types:

SINGLE_USE

MULTI_USE

DAY_PASS

DATE_RANGE

RECURRING

DELIVERY

EVENT

SERVICE_WORKER

The first MVP UI only needs:

SINGLE_USE
DAY_PASS
RECURRING

But backend architecture must support additional types without major rewrites.

---

# RESIDENT INVITATION WORKFLOW

Resident logs in.

Resident selects:

"Invitar visitante"

Form:

Visitor name
Optional phone
Visit date
Start time
Expiration time
Invitation type
Optional vehicle plate
Optional note
Optional number of uses if policy permits

Resident's organization and unit must be derived automatically.

Resident cannot issue invitations for a unit they do not belong to.

Backend validates organization policies.

Create invitation.

Generate a cryptographically random invitation-registration token.

Token must:

- contain sufficient entropy
- be unguessable
- expire
- support revocation
- never expose visitor PII
- never expose database IDs unnecessarily

Return a shareable URL.

Example conceptually:

https://app.example.com/i/{secureToken}

Provide:

Copy link
Share using Web Share API
WhatsApp share shortcut where supported

Do not rely exclusively on WhatsApp APIs for MVP.

---

# VISITOR REGISTRATION WORKFLOW

Visitor opens invitation URL.

Backend validates invitation.

Possible states:

VALID

EXPIRED

REVOKED

ALREADY_USED

NOT_ACTIVE_YET

INVALID

REGISTRATION_CLOSED

If valid, display only necessary information.

Example:

"You have been invited to Residencial X"

Destination:
Casa 34

Valid:
August 15
6 PM–11:59 PM

Avoid unnecessarily exposing resident personal information.

Visitor registers.

Potential fields:

full legal name
document type
document number
date of birth only if organization policy requires it
phone number if required
vehicle plate if applicable

Document types should be configurable.

Examples:

CEDULA
PASSPORT
RESIDENCY_DOCUMENT
OTHER

Because this launches in Nicaragua, support cédula and passport from the beginning.

Do not hard-code Nicaragua-specific assumptions into the global architecture.

Use country configuration.

---

# DATA MINIMIZATION

Never require personal information simply because it could be useful later.

Each OrganizationPolicy controls required visitor fields.

Example:

requireDocumentNumber
requireDateOfBirth
requirePhone
requireVehiclePlate
requireDocumentPhoto

Default toward collecting less information.

Sensitive fields require appropriate protection.

---

# OPTIONAL DOCUMENT VERIFICATION

Architect for future ID-document verification.

Do NOT pretend a visitor is "identity verified" simply because they typed a cédula number.

Different statuses:

SELF_REPORTED

DOCUMENT_PRESENTED_AT_GATE

DOCUMENT_IMAGE_SUBMITTED

DOCUMENT_VERIFIED

EXTERNAL_VERIFICATION

MVP can use:

SELF_REPORTED

and

DOCUMENT_PRESENTED_AT_GATE

A guard may compare the document presented physically against the visitor registration.

Do not claim government database validation unless an actual authorized integration exists.

---

# ACCESS PASS CREATION

After visitor registration succeeds:

Create AccessPass.

Do not store visitor information directly in the QR payload.

QR should represent an opaque secure identifier/token.

Example conceptual payload:

https://app.example.com/p/{opaqueRandomToken}

OR a signed compact payload specifically designed for offline verification.

The QR must not contain plaintext:

- visitor name
- cédula
- DOB
- destination address
- phone
- database primary keys

Online validation should be server authoritative.

AccessPass fields:

id
organizationId
invitationId
visitorId
tokenHash
status
validFrom
validUntil
maxUses
useCount
revokedAt
revokedBy
createdAt
updatedAt

Never store raw security tokens when a cryptographic hash can be stored instead.

---

# ACCESS PASS STATES

Support:

PENDING

ACTIVE

NOT_ACTIVE_YET

EXPIRED

REVOKED

USED

MAX_USES_REACHED

BLOCKED

INVALID

Implement pass-state logic in a centralized domain service.

Do not duplicate it across UI controllers.

---

# QR SCANNER — GUARD EXPERIENCE

Guard logs in.

Guard selects assigned gate if multiple gates are permitted.

Main interface should have a large:

SCAN QR

button.

Camera opens.

Scan token.

API validates it.

The UI must immediately display a highly obvious result.

AUTHORIZED:

Large green success state.

Show only necessary information:

Visitor name
Destination
Pass type
Validity
Vehicle plate if relevant
Identity-check requirement
Potential visitor photograph if organization policy and lawful implementation permit

Actions:

CONFIRM ENTRY

DENY ENTRY

CANCEL

If invalid:

Large red state.

Reason:

Expired
Revoked
Already used
Outside allowed time
Blocked
Invalid pass
Wrong organization
Other

Never admit a visitor automatically merely because the QR exists.

Guard confirms entry.

---

# ENTRY TRANSACTION

Confirming entry must run transactionally.

Backend must:

1. Lock/read current pass state safely.
2. Revalidate validity.
3. Prevent race conditions / duplicate use.
4. Update use count.
5. Mark single-use passes as consumed when appropriate.
6. Create AccessEvent.
7. Create AuditEvent.
8. Trigger resident notification asynchronously.
9. Return confirmation.

Two guards scanning the same single-use QR simultaneously must not result in two successful entries.

Implement database-level transaction/locking logic for this.

Create automated concurrency tests.

---

# ACCESS EVENTS

AccessEvent types:

ENTRY

EXIT

DENIED

MANUAL_ENTRY

MANUAL_EXIT

Fields:

organizationId
visitorId
accessPassId nullable
gateId
guardId
unitId
eventType
eventTimestamp
decisionReason
vehicleId nullable
metadata
createdAt

Do not allow normal users to modify access history.

Corrections should create separate auditable correction events.

---

# RESIDENT NOTIFICATIONS

When a visitor enters:

Resident receives in-app notification.

Possible later channels:

push notification
WhatsApp
SMS
email

Design notifications behind an abstraction:

NotificationProvider

Do not tightly couple core business logic to any one external notification vendor.

---

# REVOCATION

Resident can revoke an unused invitation/pass that they created.

Admin can revoke organization passes.

Revocation must be immediate online.

Store:

revokedAt
revokedBy
reason

Attempting to use a revoked QR must result in denial and an audit event.

---

# RECURRING VISITORS

Examples:

family
partner
housekeeper
gardener
driver
employee

Recurring rules could include:

date range
days of week
start time
end time
maximum visits
allowed gates

Example:

Monday, Wednesday, Friday
7:00–16:00
September 1–December 31

Implement recurrence logic carefully.

Store recurrence rules in a structured format.

Do not create millions of individual future passes if not necessary.

---

# EVENT PASSES

Architect for:

Birthday
Party
Meeting
Community event

Resident/admin creates event.

Event can generate multiple individualized passes.

Avoid one universal QR shared among all guests unless explicitly supported by a lower-security organization policy.

Individual passes provide better auditability.

This can be implemented after core MVP.

---

# BLOCKLIST

Admins can block:

visitor identity
document number
vehicle plate

Blocked visitors should produce an obvious guard warning.

Use access-controlled blocklist data.

Every block/unblock action must be audited.

Never expose full global blocklists across unrelated organizations.

---

# MANUAL FALLBACK

QR cannot be the only admission workflow.

Guard can select:

MANUAL LOOKUP

Search by permitted fields:

visitor name
document number
unit
plate

Use partial matching responsibly.

Avoid exposing entire visitor databases.

Rate-limit/search-limit enumeration.

If visitor cannot be found, organization policy may allow:

REQUEST MANUAL AUTHORIZATION

The system should record exactly who approved manual entry.

---

# OFFLINE / DEGRADED MODE

Design an offline strategy.

Do not pretend the device can be fully authoritative indefinitely while offline.

Potential design:

Scanner device periodically downloads a signed, encrypted, time-bounded cache of passes valid for that gate for a short upcoming interval.

Each cached entry contains only minimum necessary data.

Offline pass information must expire quickly.

Offline scanner records pending AccessEvents locally.

When network returns:

events synchronize to backend.

Potential duplicate/conflict states must be reconciled.

Display:

ONLINE

OFFLINE / DEGRADED MODE

very clearly.

Offline admission must be configurable by organization policy.

Create a detailed design document before implementing offline mode.

Implement offline capability only after the online MVP works reliably.

---

# DEVICE SECURITY

Register security devices.

Device fields:

id
organizationId
name
gateId
status
lastSeenAt
createdAt
revokedAt

Allow admins to revoke a device.

Guard sessions on shared devices should expire appropriately.

Do not store sensitive long-term secrets in browser localStorage.

Use secure session design.

---

# AUTHENTICATION

Implement secure authentication.

Residents/admins:

email + password initially.

Support architecture for:

passkeys
MFA

Admins should support MFA.

Guards:

secure credential login.

Consider short numeric reauthentication only after a strongly authenticated device session, but do not make a four-digit PIN the sole authentication mechanism for an internet-accessible administrative account.

Passwords must never be stored in plaintext.

Use established password hashing.

Implement:

rate limiting
login attempt controls
password reset
email verification where appropriate
session expiration
refresh-token rotation or equivalent
logout all devices
account disablement

---

# AUTHORIZATION

Authentication != authorization.

Every backend endpoint must authorize:

user
role
organization
resource ownership
operation

Do not rely on hidden frontend buttons for security.

Create centralized authorization policies.

Test cross-tenant access attempts.

Examples:

Resident A must never retrieve Resident B's private visitor history.

Admin of Organization A must never retrieve Organization B.

Guard A assigned only to Gate 1 must not automatically receive unnecessary access to another organization's data.

---

# SECURITY REQUIREMENTS

Use OWASP ASVS concepts as a security baseline.

Implement:

input validation
output encoding
authorization
CSRF protection where relevant
secure cookies
HTTP security headers
Content Security Policy
rate limiting
request-size limits
SQL injection prevention through safe ORM usage
XSS prevention
secure file uploads
secure password storage
secure secrets management
cryptographically secure random tokens
audit logging
dependency scanning
container scanning
static analysis
PII redaction in application logs

Never log:

passwords
session tokens
raw QR tokens
full sensitive identity data
private signed URLs

Implement a log-sanitization layer.

---

# ENCRYPTION

All network traffic must use TLS in production.

Sensitive database fields should support application-level encryption where appropriate.

Secrets must come from environment/secret management.

No credentials committed to Git.

Create:

.env.example

Never create a real .env with production secrets.

---

# PRIVACY

Create a privacy architecture appropriate for handling visitor identity information.

Do not assume indefinite retention.

Organization-level configurable retention periods.

Examples:

visitor access records: X months
ID images: significantly shorter or disabled entirely
expired invitation tokens: cleaned regularly

Create scheduled cleanup jobs.

Implement delete/anonymize workflows where legally and operationally appropriate.

Keep security/audit requirements in mind before deleting records.

Do not provide legal conclusions in the application.

Document where local legal review is needed before launch.

---

# AUDIT LOG

Create append-only AuditEvent records for security-sensitive operations.

Examples:

login
failed login where appropriate
resident created invitation
visitor registered
QR generated
pass revoked
pass scan attempted
entry confirmed
entry denied
manual override
admin added resident
admin removed resident
guard permission changed
device registered
device revoked
organization policy changed
sensitive record accessed
blocklist entry added/removed

Fields:

organizationId
actorType
actorId
action
targetType
targetId
timestamp
ipAddress where appropriate
device information where appropriate
requestId
metadata sanitized

Normal application users must never be allowed to edit or delete audit records.

---

# OBSERVABILITY

Implement structured JSON logs.

Every request should have:

requestId
trace/correlation ID where practical

Add:

health endpoint
readiness endpoint
database health
Redis health

Prepare architecture for:

OpenTelemetry
error tracking
metrics

Monitor:

API latency
5xx errors
failed logins
QR validation errors
DB failures
queue failures
notification failures

---

# USER INTERFACES

Create four clearly separated experiences.

## 1. Resident Portal

Dashboard:

Upcoming visitors
Visitors today
Recent activity

Actions:

Invite visitor
Recurring access
My visitors
My vehicles
Notifications
Settings

Prioritize mobile UI.

## 2. Visitor Portal

No dashboard necessary initially.

Invitation landing page.

Registration.

Consent/privacy notice.

Pass page.

QR code should be large.

Show:

community name
visit date/time
status

Do not display unnecessary PII.

## 3. Security Portal

Extremely simple UI.

Main page:

Gate name
Guard name
Online/offline indicator

Large buttons:

SCAN QR
MANUAL LOOKUP
CURRENT VISITORS

Result screen optimized for fast visual recognition.

## 4. Administration Portal

Desktop-first responsive dashboard.

Manage:

Units
Residents
Guards
Gates
Visitors
Access history
Policies
Blocked entities
Devices
Reports
Audit logs

---

# DESIGN

Create a polished professional interface.

Visual identity:

modern
secure
minimal
premium
Latin American residential SaaS

Avoid gimmicky gradients everywhere.

Security screens must favor functionality over decoration.

Use clear colors semantically:

green = authorized
red = denied
yellow = warning
neutral = pending

Do not rely on color alone.

Include icons/text.

Accessibility matters.

---

# INTERNATIONALIZATION

Architect from the start for:

Spanish
English

Default initial UI:

Spanish.

Do not hard-code strings in components.

Use translation files.

Initial locales:

es-NI
en-US

Dates/times displayed using organization timezone.

Store timestamps in UTC.

---

# NICARAGUA INITIAL MARKET

Initial defaults can support Nicaragua:

Spanish
America/Managua timezone
cédula document option
WhatsApp sharing emphasis

But architecture must remain country-neutral.

---

# API

Use REST for initial API unless there is a compelling reason otherwise.

Version API:

/api/v1/

Create OpenAPI/Swagger documentation.

Endpoint groups:

/auth
/organizations
/units
/residents
/visitors
/invitations
/access-passes
/access-events
/gates
/guards
/devices
/vehicles
/policies
/audit
/notifications

Use consistent:

pagination
filtering
sorting
error formats
validation

Do not expose Prisma models directly as public API contracts.

Use DTOs.

---

# ERROR FORMAT

Create standardized API errors.

Example conceptual format:

{
"error": {
"code": "ACCESS_PASS_EXPIRED",
"message": "This access pass has expired.",
"requestId": "..."
}
}

Never expose stack traces to production clients.

---

# DATABASE REQUIREMENTS

Create:

primary keys
foreign keys
unique indexes
query indexes
tenant indexes

Common indexes should support:

organizationId
unitId
visitorId
validUntil
status
gateId
createdAt
document lookup where permitted

Use careful uniqueness constraints.

Add migrations.

Never use Prisma db push as the production migration strategy.

---

# TESTING

Testing is mandatory.

Implement:

## Unit tests

Domain/business logic.

Particularly:

pass validity
recurrence
role permissions
token generation
expiration logic

## Integration tests

Database/API.

## End-to-end tests

Critical flows:

admin creates organization structure

resident login

resident invitation creation

visitor registration

QR/pass creation

guard scan

entry confirmation

resident sees entry

revocation

expired pass rejected

used single-use pass rejected

cross-tenant attack rejected

unauthorized role rejected

## Security tests

Add tests for:

IDOR
tenant isolation
unauthenticated requests
expired sessions
revoked credentials
brute-force protections
malformed QR values
replayed QR
concurrent double scan

## Concurrency test

Two simultaneous attempts to redeem one single-use pass.

Exactly one should succeed.

---

# TEST DATA

Create seed data.

Demo organization:

Residencial Demo Managua

Units:

Casa 12
Casa 34
Casa 71

Users:

platform admin
organization admin
resident
security guard

Create fake visitors.

Never use real personal information.

Document credentials for LOCAL DEVELOPMENT ONLY.

---

# CI/CD

Implement CI/CD from the beginning.

Default:

GitHub Actions.

Also include a Jenkinsfile as an alternative reference implementation.

Do not require both systems to deploy simultaneously.

---

# PULL REQUEST QUALITY GATES

For every pull request run:

1. Install dependencies using locked dependency versions.
2. Validate formatting.
3. Lint.
4. Typecheck.
5. Unit tests.
6. Integration tests.
7. Build web application.
8. Build API.
9. Validate Prisma schema/migrations.
10. Security/dependency scan.
11. Secret scan.
12. Docker build.
13. Container vulnerability scan if practical.
14. Upload test reports where appropriate.

PR must fail when mandatory gates fail.

---

# MAIN BRANCH PIPELINE

After merge to main:

Run full CI again.

Build immutable Docker image.

Tag with:

git SHA

Optionally semantic release tag.

Push image to container registry.

Deploy automatically to:

STAGING

Run:

migration checks
health checks
smoke tests
critical E2E tests

Production deployment must require explicit environment approval until we intentionally change that policy.

Production deploy uses the exact immutable image tested in staging.

Do not rebuild different production code.

---

# ENVIRONMENTS

LOCAL

TEST

STAGING

PRODUCTION

Each environment has isolated:

database
Redis
secrets
storage configuration

Never reuse production databases for tests.

---

# DEPLOYMENT STRATEGY

Keep infrastructure portable.

Containerize application.

Possible deployment providers may include managed container services.

Do not tightly bind domain logic to AWS/Vercel/another single vendor.

For MVP, prioritize operational simplicity.

Create infrastructure/deployment documentation explaining how to deploy the Docker images.

---

# DEPLOYMENT SAFETY

Before production deployment:

CI passing
database migration reviewed
security scans acceptable
staging smoke tests successful
production approval obtained

After deployment:

health check
readiness check
smoke test
monitor errors

Rollback should deploy previous known-good image.

Document rollback procedure.

---

# DATABASE MIGRATION SAFETY

Treat migrations carefully.

Avoid dangerous changes such as:

dropping columns immediately
renaming important production columns without transition
long locks

Use expand-and-contract migration strategy for destructive changes when appropriate.

Backups must exist before dangerous production migrations.

---

# GIT WORKFLOW

Branches:

main
feature/*
fix/*
chore/*

Use pull requests.

Protect main.

No direct production development on main.

Require CI checks before merge.

Recommended commits:

feat:
fix:
docs:
test:
refactor:
chore:
ci:

---

# GITHUB ACTIONS

Create workflows:

ci.yml

Runs on pull requests and main.

deploy-staging.yml

Runs after successful main CI or as integrated deployment stage.

deploy-production.yml

Uses protected production environment and manual approval.

Use least-privilege permissions.

Pin/review third-party actions appropriately.

Prefer OIDC/workload identity for cloud authentication rather than permanent cloud access keys when the chosen provider supports it.

---

# JENKINS

Create a Jenkinsfile implementing equivalent conceptual stages:

Checkout

Install

Lint

Typecheck

Test

Security

Build

Docker Build

Deploy Staging

Smoke Test

Approval

Deploy Production

Smoke Test Production

Keep Jenkins credentials in Jenkins credential management.

Never put credentials in the Jenkinsfile.

Jenkinsfile should remain source-controlled.

---

# DOCKER

Create optimized multi-stage Docker builds.

Use:

non-root runtime user
small runtime image
.dockerignore
health checks where appropriate
production-only runtime dependencies

Never bake application secrets into images.

---

# LOCAL DEVELOPMENT

A developer should be able to clone and run:

docker compose up -d

pnpm install

pnpm dev

or similarly simple documented commands.

Provide commands for:

database migration
database seed
running tests
lint
typecheck
build

---

# PACKAGE MANAGER

Use pnpm.

Commit lockfile.

Configure workspace properly.

---

# DEVELOPMENT QUALITY

Use strict TypeScript.

Avoid:

any
massive components
business logic inside React components
duplicate logic
magic strings
unvalidated environment variables

Create centralized environment configuration validation.

Application must fail fast if required environment variables are missing.

---

# CODE DOCUMENTATION

Do not clutter obvious code with meaningless comments.

Document:

non-obvious security decisions
business rules
architectural decisions
concurrency logic
offline validation logic
cryptographic reasoning

Create Architecture Decision Records if major technical choices are made.

---

# README

Create a professional README.md containing:

Project purpose

Product overview

Architecture overview

Technology stack

Repository structure

Prerequisites

Local installation

Environment variables

Database setup

How to run

How to test

How to lint

How to build

Docker usage

CI/CD description

Deployment overview

Security considerations

Roles

Core workflows

API documentation

Contributing workflow

Troubleshooting

License placeholder

---

# DOCUMENTATION

Create:

docs/product.md

Explain users, problems, workflows, MVP.

docs/architecture.md

Include architecture diagrams using Mermaid.

docs/database.md

Include ER diagram in Mermaid.

docs/security.md

Explain:

authentication
authorization
tenant isolation
PII handling
QR security
token storage
rate limiting
logging
session security

docs/threat-model.md

Threats including:

stolen QR screenshot
QR replay
visitor impersonation
compromised resident account
compromised guard account
malicious guard
enumeration
cross-tenant data access
stolen scanner
offline abuse
API brute force
SQL injection
XSS
CSRF
file upload abuse
admin misuse
database leak

For each include:

threat
impact
mitigation
residual risk

docs/deployment.md

Explain:

local
staging
production
CI/CD
secrets
migrations
rollback

docs/api.md

Explain API conventions.

---

# SECURITY OF QR CODES

Threat model QR screenshots.

A single-use QR photographed by someone could potentially be replayed before the legitimate visitor.

MVP mitigation:

short validity periods
server-side status
single-use redemption
identity check at gate if organization policy requires it
scan attempt logging
revocation
optional dynamic/rotating QR architecture later

Do not claim QR alone proves identity.

QR proves possession of an authorization token.

Physical identity verification is a separate concern.

Design code accordingly.

---

# FUTURE DYNAMIC QR

Document but do not initially implement rotating QR codes.

Potential future version:

QR changes periodically based on server-issued short-lived credentials.

Useful for higher-security communities.

Do not over-engineer MVP.

---

# FUTURE FEATURES

Keep architecture extensible for:

automatic vehicle license-plate recognition
RFID
NFC
gate-control hardware
facial recognition subject to privacy/legal review
amenity reservations
package management
community announcements
condominium payments
Airbnb guest access
contractor management
staff schedules
emergency lockdown
multiple properties per management company
white-labeling
resident mobile app
Apple Wallet / Google Wallet passes
WhatsApp Business integration
SMS
push notifications
analytics

DO NOT implement these until core access workflow is finished.

---

# MVP RELEASE CRITERIA

MVP is complete only when this works from beginning to end:

1. Super admin creates Organization.

2. Organization admin creates:

   - gate
   - unit
   - resident
   - guard

3. Resident logs in.

4. Resident creates invitation.

5. Resident shares URL.

6. Visitor opens URL on mobile without account.

7. Visitor registers.

8. Secure QR pass appears.

9. Guard logs in.

10. Guard scans QR using camera.

11. Server validates pass.

12. Guard sees authorized status.

13. Guard confirms entry.

14. Access event is persisted.

15. Single-use pass becomes unusable.

16. Resident can see that visitor entered.

17. Admin can see access record.

18. Relevant audit records exist.

19. Attempting to scan the pass again is rejected.

20. Revoked/expired passes are rejected.

21. Organization A can never read Organization B's data.

22. CI pipeline passes.

23. Application deploys to staging.

24. Production deployment has a controlled approval process.

---

# DEVELOPMENT PHASES

Do not try to code everything at once.

Proceed in phases.

## PHASE 0 — Planning

Before changing code:

Create:

docs/product.md
docs/architecture.md
docs/database.md
docs/security.md
docs/threat-model.md

Create Mermaid architecture and database diagrams.

Present the proposed repository tree.

Identify assumptions.

Then continue unless an assumption would create a serious destructive architectural issue.

Do not repeatedly ask trivial questions.

Choose reasonable defaults.

---

## PHASE 1 — Foundation

Create monorepo.

Configure:

pnpm
TypeScript
linting
formatting
Next.js
API
Postgres
Prisma
Redis
Docker Compose
environment validation

Create health endpoint.

Create CI.

Verify everything builds.

---

## PHASE 2 — Authentication and Multitenancy

Implement:

users
organizations
memberships
roles
authentication
authorization
tenant isolation

Write tests before proceeding.

---

## PHASE 3 — Residential Structure

Implement:

units
residents
gates
guards
guard assignments
admin screens

---

## PHASE 4 — Invitations

Implement:

resident portal
invitation creation
secure invitation token
sharing
revocation

---

## PHASE 5 — Visitor Registration

Implement:

invitation landing page
registration
privacy/consent
visitor records
access-pass generation
QR display

---

## PHASE 6 — Security Scanner

Implement:

camera scanner
QR validation endpoint
authorized/denied UI
entry confirmation
access event

Test replay and concurrency.

---

## PHASE 7 — Logs and Notifications

Implement:

resident visit status
admin access history
audit events
in-app notifications

---

## PHASE 8 — Recurring Visitors

Implement recurring policies.

---

## PHASE 9 — Hardening

Perform:

security review
tenant-isolation testing
rate limiting
security headers
dependency scan
PII logging review
backup strategy
performance testing

---

## PHASE 10 — Staging

Deploy staging.

Seed demonstration organization.

Perform real-device testing:

iPhone
Android
tablet

Test:

weak Wi-Fi
camera permission denied
invalid QR
expired QR
duplicate QR
slow API
visitor with dead phone
manual lookup

---

# HOW YOU SHOULD WORK WITH ME

You are developing this repository with me through VS Code.

Follow these rules:

1. Inspect existing repository files before making architectural assumptions.

2. Do not overwrite working code unnecessarily.

3. Before a major implementation phase, briefly explain:

   - what you are changing
   - why
   - files affected

4. Then implement it.

5. After implementation:

   - run formatting
   - lint
   - typecheck
   - tests
   - build

6. Fix failures instead of simply telling me they exist.

7. Do not leave fake implementations labeled production-ready.

8. If an external service cannot be configured without credentials, implement the interface plus a local/dev provider and document exactly what credential/configuration I must supply.

9. Never invent secrets.

10. Never commit credentials.

11. Keep README synchronized with actual commands.

12. Keep database migrations synchronized with schema.

13. Add tests whenever business logic changes.

14. Prefer simple maintainable implementations over unnecessarily clever code.

15. If you find a security vulnerability while implementing another task, call it out and fix it if possible.

16. If a requested approach creates a serious security flaw, explain the problem and implement the safer architecture.

17. Do not weaken security merely to make a test pass.

18. Use production-quality naming.

19. No placeholder lorem ipsum in core screens.

20. Spanish UI should sound natural for Nicaragua/Latin America.

---

# DEFINITION OF DONE FOR EVERY FEATURE

A feature is not done simply because the happy-path UI exists.

Done means:

implementation complete
authorization enforced
input validation
errors handled
audit requirements considered
tests added
TypeScript passes
lint passes
build passes
documentation updated
mobile UI reviewed where relevant
security considerations reviewed

---

# INITIAL TASK

Start with PHASE 0 and PHASE 1 only.

First inspect the repository.

Then:

1. Propose the final architecture.
2. Create the repository/file structure.
3. Create the architecture documentation.
4. Create the data-model proposal.
5. Create threat model.
6. Initialize monorepo.
7. Configure local PostgreSQL and Redis using Docker Compose.
8. Configure Prisma.
9. Configure frontend/backend.
10. Create `/health`.
11. Create environment validation.
12. Configure lint/typecheck/test/build scripts.
13. Create initial GitHub Actions CI.
14. Create initial Jenkinsfile alternative.
15. Create README.
16. Run the repository locally and run all quality checks available to you.
17. Tell me exactly what works and what the next implementation phase is.

Do NOT build visitor QR functionality yet until the foundation and security architecture are established.

After Phase 1 is verified, proceed to Phase 2 when I tell you:

"Continue to Phase 2."
