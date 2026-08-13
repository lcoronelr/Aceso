export type InvitationType = 'SINGLE_USE' | 'DAY_PASS';

/**
 * The effective status a resident sees, computed server-side from stored
 * status + validFrom/validUntil vs. "now" — never persisted as-is. See
 * InvitationsService.computeEffectiveStatus and docs/database.md.
 */
export type InvitationEffectiveStatus =
  'PENDING_REGISTRATION' | 'NOT_ACTIVE_YET' | 'REGISTERED' | 'EXPIRED' | 'REVOKED';

export interface InvitationDto {
  id: string;
  unitId: string;
  unitCode: string;
  unitDisplayName: string;
  organizationTimezone: string;
  visitorName: string;
  visitorPhone: string | null;
  vehiclePlate: string | null;
  type: InvitationType;
  status: InvitationEffectiveStatus;
  validFrom: string;
  validUntil: string;
  maxUses: number | null;
  revokedAt: string | null;
  revocationReason: string | null;
  createdAt: string;
}

export interface CreateInvitationResponseDto {
  invitation: InvitationDto;
  /**
   * The full registration URL, token embedded — present only in the
   * create response. Never re-derivable afterward (only the token's hash
   * is persisted), so list/detail responses never include it.
   */
  shareUrl: string;
}

/**
 * Public, unauthenticated response for GET /invitations/resolve/:token.
 * Deliberately minimal — no internal ids, no resident identity, no
 * organization data beyond a display name. See docs/security.md
 * "Enumeration-safe token resolution."
 */
export type TokenResolutionState = 'VALID' | 'NOT_ACTIVE_YET' | 'EXPIRED' | 'REVOKED' | 'INVALID';

export interface TokenResolveResponseDto {
  state: TokenResolutionState;
  organizationName?: string;
  organizationTimezone?: string;
  unitLabel?: string;
  type?: InvitationType;
  validFrom?: string;
  validUntil?: string;
}
