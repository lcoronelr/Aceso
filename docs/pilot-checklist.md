# Deployment checklist

A reusable checklist for your installation. The filename remains for compatibility with
existing links; it is not a business rollout plan.

## Before starting

- [ ] Configure unique secrets and private PostgreSQL/Redis endpoints.
- [ ] Apply all migrations to the intended database.
- [ ] Bootstrap the first administrator without demo seed data.
- [ ] Set HTTPS application/API URLs and trusted proxy handling.
- [ ] Choose manual or Resend delivery and test activation plus password recovery.
- [ ] For manual delivery, verify owner-only permissions and persistent private storage.
- [ ] Customize operator contact, notices, notice versions, and retention procedures.
- [ ] Confirm `.env`, `.local`, dumps, and logs are excluded from published artifacts.

## Verify behavior

- [ ] Create a community, units, gates, residents, and guards.
- [ ] Try invitation, visitor registration, QR scan, confirmation, and revocation.
- [ ] Verify expired and reused single-use passes are denied.
- [ ] Verify another community's data and unassigned gates are inaccessible.
- [ ] Check audit records and in-app notifications.
- [ ] Test actual guard phones, camera permission denial, and manual lookup.
- [ ] Rehearse the manual gate procedure during a network/API outage.

## Keep it running

- [ ] Health monitoring reaches the operator.
- [ ] Backups exist and a restore has been tested separately.
- [ ] Outbox messages are handled and removed securely.
- [ ] Updates require passing CI and compatible migrations.
- [ ] Optional WhatsApp is enabled only after verifying provider configuration and consent.
