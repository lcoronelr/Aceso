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
  /**
   * The most recent gate attempt (confirmed entry or recorded denial),
   * derived from AccessEvents. Independent of `status`: a denial never
   * revokes or consumes the pass. Optional while API versions roll out.
   */
  latestAttempt?: GateAttemptSummaryDto | null;
}

/**
 * Resident-facing reason for a denied attempt: deliberately coarse. A
 * blocked visitor reads as DECLINED_AT_GATE (the community blocklist is
 * not disclosed to hosts); pass-validity denials collapse into
 * PASS_NOT_VALID.
 */
export type ResidentDenialReason =
  | 'ID_NOT_PRESENTED'
  | 'ID_MISMATCH'
  | 'OUTSIDE_SCHEDULE'
  | 'PASS_NOT_VALID'
  | 'DECLINED_AT_GATE'
  | 'OTHER';

export interface GateAttemptSummaryDto {
  outcome: 'ENTRY' | 'DENIED';
  occurredAt: string;
  /** Null for ENTRY. */
  reason: ResidentDenialReason | null;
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
