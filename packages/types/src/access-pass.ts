import type { InvitationType } from './invitations.js';

export type DocumentType = 'CEDULA' | 'PASSPORT' | 'RESIDENCY_DOCUMENT' | 'OTHER';

/**
 * The effective status a resident/visitor sees, computed server-side
 * from the stored AccessPassStatus plus validFrom/validUntil vs. "now" —
 * never persisted as EXPIRED/NOT_ACTIVE_YET. See
 * AccessPassesService.computeEffectivePassStatus and docs/database.md.
 */
export type AccessPassEffectiveStatus =
  'ACTIVE' | 'NOT_ACTIVE_YET' | 'EXPIRED' | 'REVOKED' | 'USED';

/**
 * Minimal pass state shown alongside an InvitationDto to the resident who
 * created it — deliberately just the status plus entry/exit timestamps
 * (Phase 6), never the raw pass token, guard identity, or QR-worthy
 * data. See docs/security.md "Pass-view credential" and "Resident view."
 */
export interface AccessPassSummaryDto {
  status: AccessPassEffectiveStatus;
  /** Timestamp of the most recent confirmed ENTRY, if any. */
  lastEntryAt?: string | null;
  /** Timestamp of the most recent confirmed EXIT, if any. */
  lastExitAt?: string | null;
}

/** Response for POST /invitations/:token/register — the one time the raw pass URL is ever returned. */
export interface RegisterVisitorResponseDto {
  visitorName: string;
  organizationName: string;
  organizationTimezone: string;
  unitLabel: string;
  type: InvitationType;
  status: AccessPassEffectiveStatus;
  validFrom: string;
  validUntil: string;
  /** The full pass-view URL, opaque token embedded — for QR generation. */
  passUrl: string;
}

/**
 * Public, unauthenticated response for GET /access-passes/resolve/:token.
 * Same enumeration-safe shape as TokenResolveResponseDto — see
 * docs/security.md "Enumeration-safe token resolution."
 */
export type PassResolutionState =
  'VALID' | 'NOT_ACTIVE_YET' | 'EXPIRED' | 'REVOKED' | 'USED' | 'INVALID';

export interface PassResolveResponseDto {
  state: PassResolutionState;
  organizationName?: string;
  organizationTimezone?: string;
  unitLabel?: string;
  visitorName?: string;
  type?: InvitationType;
  validFrom?: string;
  validUntil?: string;
}
