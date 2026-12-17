# Features and scope

Acceso is reusable visitor-access software for communities and projects that need an
invitation → registration → admission workflow. It is not a central hosted service.
There are no paid tiers, subscriptions, billing modules, or license-key checks.

## Roles

- Installation administrator: creates communities and invites their first administrators.
- Community administrator: manages units, residents, guards, gates, policies, and records.
- Resident: creates invitations, shares links, revokes passes, and sees visitor activity.
- Visitor: registers through a link and receives a QR pass without an account.
- Guard: validates and records entry at assigned gates.

Role boundaries and invitation limits enforce access policies, not paid restrictions.

## Supported workflow

A resident creates an invitation for their own unit. Registration creates a visitor and
pass. Scanning validates without consuming the pass; confirming entry revalidates it
and writes the event atomically. Single-use, day-pass, and recurring rules are enforced
on the server. Revoked, expired, blocked, or otherwise ineligible passes are denied.

## Practical limits

An online API connection is required. Scans do not open gate hardware. The guard flow
records entry only, not exits or current occupancy. Document uploads are not implemented.
Camera behavior needs testing on actual target devices. Operators own hosting, backups,
privacy policies, manual-delivery work, and any optional provider charges.
