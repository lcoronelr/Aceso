import type { InvitationStatus } from '@acceso/database';
import type { InvitationEffectiveStatus, TokenResolutionState } from '@acceso/types';

/**
 * Derives the status a resident actually sees from the stored
 * InvitationStatus plus validFrom/validUntil vs. "now" — EXPIRED and
 * "not active yet" are never persisted (see schema.prisma's
 * InvitationStatus doc comment), so this is the single place that
 * combines them. Pure function: no I/O, trivially unit-testable for the
 * time-boundary cases the spec requires (not-active-yet, expired).
 */
export function computeEffectiveStatus(
  invitation: {
    status: InvitationStatus;
    validFrom: Date;
    validUntil: Date;
    revokedAt: Date | null;
  },
  now: Date = new Date(),
): InvitationEffectiveStatus {
  if (invitation.status === 'REVOKED' || invitation.revokedAt !== null) {
    return 'REVOKED';
  }
  if (invitation.status === 'REGISTERED') {
    return 'REGISTERED';
  }
  if (now.getTime() > invitation.validUntil.getTime()) {
    return 'EXPIRED';
  }
  if (now.getTime() < invitation.validFrom.getTime()) {
    return 'NOT_ACTIVE_YET';
  }
  return 'PENDING_REGISTRATION';
}

/**
 * Resolution state for the public GET /invitations/resolve/:token
 * endpoint. Deliberately a *different* (narrower) vocabulary than
 * InvitationEffectiveStatus: a visitor never sees the
 * PENDING_REGISTRATION distinction (it reads as VALID), and "token not
 * found at all" is folded into INVALID by the caller (this function only
 * runs once a row has already been found) alongside malformed tokens —
 * see InvitationsService.resolveToken and docs/security.md.
 *
 * REGISTERED (Phase 5) is checked before REVOKED/expiry: once
 * registration has happened, whether the *invitation* token itself would
 * otherwise still be "valid" is no longer the relevant question — the
 * resulting AccessPass is (see AccessPassesService for its own,
 * separate resolution state).
 */
export function computeTokenResolutionState(
  invitation: {
    status: InvitationStatus;
    validFrom: Date;
    revokedAt: Date | null;
  },
  registrationTokenExpiresAt: Date,
  now: Date = new Date(),
): Exclude<TokenResolutionState, 'INVALID'> {
  if (invitation.status === 'REGISTERED') {
    return 'REGISTERED';
  }
  if (invitation.status === 'REVOKED' || invitation.revokedAt !== null) {
    return 'REVOKED';
  }
  if (now.getTime() > registrationTokenExpiresAt.getTime()) {
    return 'EXPIRED';
  }
  if (now.getTime() < invitation.validFrom.getTime()) {
    return 'NOT_ACTIVE_YET';
  }
  return 'VALID';
}
