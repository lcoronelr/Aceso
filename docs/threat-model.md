# Threat model

## Assets and boundaries

Protect account credentials, signing/identity secrets, private messages, pass tokens,
visitor records, gate decisions, audit events, and backups. Treat browsers and public
registration/recovery endpoints as untrusted. The API enforces authorization; database
and operator filesystem access are privileged trust boundaries.

| Threat                                         | Implemented control / operator requirement                      |
| ---------------------------------------------- | --------------------------------------------------------------- |
| Guessing accounts/passwords                    | Rate limits, generic login/recovery responses, Argon2id         |
| Reusing a refresh token                        | Rotation and session revocation                                 |
| Reusing an activation/reset link               | Expiry, hashed storage, atomic single-use claim                 |
| Cross-community access                         | Active membership and organization-scoped queries               |
| Guard choosing an unauthorized gate            | Server-side gate assignment lookup                              |
| Replaying a single-use pass                    | Transactional redemption and idempotency                        |
| Revoked/expired pass admitted from cached data | Online server revalidation at confirmation                      |
| Forged proxy IP bypassing limits               | Trust only configured edge hops/overwritten headers             |
| Secret or personal-data leakage                | Redaction, private env/outbox/backups, publication scans        |
| Operator sending a reset to an impostor        | Verify recipient before manual delivery                         |
| Mailbox exposed through hosting                | Private owner-only directory outside web roots                  |
| Default demo credentials on public host        | Generated local credentials, seed environment/host restrictions |
| Bootstrap takeover                             | Operator-only CLI, empty database requirement, transaction lock |
| Network/database outage                        | Readiness monitoring and physical manual admission procedure    |

## Residual risks

A compromised operator, server, database, or browser session can access sensitive data.
Bearer links can be forwarded. Human identity checks and recipient verification can fail.
General retention is not automatic. Rate limits depend on Redis and correct proxy settings.
There is no offline authorization protocol, biometric identity assurance, automatic gate
control, or guaranteed tamper-proof external audit archive.

Reassess these boundaries when adding authentication methods, public demos, exports,
hardware integration, or offline capabilities. Add adversarial tests, not only happy paths.
