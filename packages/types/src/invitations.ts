import type { AccessPassSummaryDto } from './access-pass.js';

export type InvitationType = 'SINGLE_USE' | 'DAY_PASS' | 'RECURRING';

/** Only present when type === 'RECURRING'. See RecurrenceRule's schema doc comment. */
export interface RecurrenceScheduleDto {
  /** 0=Sunday..6=Saturday. */
  daysOfWeek: number[];
  /** Organization-local wall-clock "HH:mm". */
  startTime: string;
  endTime: string;
  maxVisits: number | null;
}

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
  /** Present only when type === 'RECURRING'. */
  recurrence: RecurrenceScheduleDto | null;
  /**
   * Present only once the invitation is REGISTERED. Deliberately just a
   * status summary — never the raw pass token or QR-worthy data. See
   * docs/security.md "Pass-view credential."
   */
  accessPass: AccessPassSummaryDto | null;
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
 *
 * REGISTERED (Phase 5): the invitation has already been used to
 * register a visitor. This endpoint deliberately cannot hand back the
 * resulting AccessPass's raw token — only its hash is ever stored, so it
 * can only ever be returned once, from the registration response itself.
 * See docs/security.md "Pass-view credential" for the full reasoning and
 * the resulting limitation (the visitor must have kept the pass-view
 * link they were given right after registering).
 */
export type TokenResolutionState =
  'VALID' | 'NOT_ACTIVE_YET' | 'EXPIRED' | 'REVOKED' | 'REGISTERED' | 'INVALID';

export interface TokenResolveResponseDto {
  state: TokenResolutionState;
  organizationName?: string;
  organizationTimezone?: string;
  organizationContactEmail?: string | null;
  organizationContactPhone?: string | null;
  unitLabel?: string;
  type?: InvitationType;
  validFrom?: string;
  validUntil?: string;
  /** Resident-provided context only — never a verified identity. Shown as a hint on the registration form. */
  visitorName?: string;
  /** The invitation's existing plate, if the resident set one — editable on the form only when `registration.allowVehiclePlate` is true. */
  vehiclePlate?: string | null;
  /** Present only when type === 'RECURRING' — so the registration form can show the visitor when they're allowed in. */
  recurrence?: RecurrenceScheduleDto | null;
  /**
   * Present only when `state` is VALID or NOT_ACTIVE_YET — tells the
   * registration form which fields the organization's policy requires,
   * so the visitor never sees a field the org didn't ask for and never
   * skips one it did. See docs/security.md "Registration policy
   * disclosure": these booleans reveal no PII, just which form fields to
   * render as required.
   */
  /** Resident-provided; only present when the community requires a phone. */
  visitorPhone?: string | null;
  registration?: {
    requireVisitorDocument: boolean;
    requireVisitorDateOfBirth: boolean;
    requireVisitorPhone: boolean;
    allowVehiclePlate: boolean;
  };
}
