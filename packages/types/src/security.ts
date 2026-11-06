import type { DocumentType } from './access-pass.js';
import type { InvitationType, RecurrenceScheduleDto } from './invitations.js';

export type AccessEventType = 'ENTRY' | 'EXIT' | 'DENIED' | 'MANUAL_ENTRY' | 'MANUAL_EXIT';

/**
 * Structured, guard-selectable denial reasons — never free text. See
 * docs/security.md "Denied events."
 */
export type AccessDecisionReason =
  | 'IDENTITY_MISMATCH'
  | 'IDENTITY_NOT_PRESENTED'
  | 'PASS_EXPIRED'
  | 'PASS_REVOKED'
  | 'PASS_USED'
  | 'OUTSIDE_VALIDITY'
  | 'OUTSIDE_RECURRING_SCHEDULE'
  | 'VISITOR_BLOCKED'
  | 'GUARD_DENIED'
  | 'OTHER';

/** What the guard observed comparing the visitor's presented document to the self-reported one on file. */
export type IdentityCheckResult = 'NOT_REQUIRED' | 'MATCHED' | 'MISMATCH' | 'NOT_PRESENTED';

export type VerificationStatus =
  | 'SELF_REPORTED'
  | 'DOCUMENT_PRESENTED_AT_GATE'
  | 'DOCUMENT_IMAGE_SUBMITTED'
  | 'DOCUMENT_VERIFIED'
  | 'EXTERNAL_VERIFICATION';

/**
 * The top-level decision a guard-authenticated scan/entry endpoint
 * returns. WHY a DENIED decision was reached is carried separately in
 * `reason` (AccessDecisionReason) — collapsing pass-status-derived
 * denials (expired/revoked/used/not-active-yet/blocked) and
 * guard-input-derived denials (identity mismatch, explicit guard
 * rejection) into one `DENIED` decision plus a structured reason avoids
 * a redundant, ever-growing decision enum, and lets the frontend map one
 * field (`reason`) to exact Spanish copy. INVALID/WRONG_ORGANIZATION are
 * kept as distinct top-level decisions since they mean "no such
 * authorization decision could even be evaluated," not "evaluated and
 * denied." See docs/security.md "Pass validation states."
 */
export type AccessDecision = 'AUTHORIZED' | 'DENIED' | 'INVALID' | 'WRONG_ORGANIZATION';

export interface ScanVisitorDto {
  name: string;
  document: {
    type: DocumentType;
    /** Masked hint only — never the full document number. Null when no document was collected. */
    last4: string | null;
    verificationStatus: VerificationStatus;
  } | null;
}

export interface ScanPassDto {
  type: InvitationType;
  validFrom: string;
  validUntil: string;
  /** Null = unlimited within the validity window (DAY_PASS); otherwise uses remaining before the pass becomes USED. */
  remainingUses: number | null;
  /** Present only when type === 'RECURRING' — lets the guard UI show "why" a denial happened (e.g. "Mon/Wed/Fri 7:00-16:00"). */
  recurrence: RecurrenceScheduleDto | null;
}

/**
 * Response for POST /security/gates/:gateId/scan. Scanning never
 * mutates the AccessPass — this is read-only, server-authoritative
 * information display. See docs/security.md "Scan does not redeem."
 */
export interface ScanResultDto {
  decision: AccessDecision;
  reason?: AccessDecisionReason;
  /** IANA timezone (the gate's organization) — present whenever `pass` is, so validFrom/validUntil can be displayed correctly localized. */
  organizationTimezone?: string;
  visitor?: ScanVisitorDto;
  destination?: { label: string };
  pass?: ScanPassDto;
  vehiclePlate?: string | null;
  /** Only meaningful when decision is AUTHORIZED — whether the guard must complete a MATCHED identity check before entry can be confirmed. */
  identityCheckRequired: boolean;
}

export interface AccessEventSummaryDto {
  id: string;
  occurredAt: string;
}

/** Response for POST /security/gates/:gateId/entries. */
export interface EntryConfirmationResultDto {
  decision: AccessDecision;
  reason?: AccessDecisionReason;
  organizationTimezone?: string;
  visitor?: ScanVisitorDto;
  destination?: { label: string };
  pass?: ScanPassDto;
  event?: AccessEventSummaryDto;
}

/** A row in the tenant-scoped, paginated admin access log (GET /organizations/:organizationId/access). */
export interface AccessEventDto {
  id: string;
  occurredAt: string;
  /** IANA timezone (the event's organization) — for correctly localized display. */
  organizationTimezone: string;
  eventType: AccessEventType;
  visitorName: string;
  unitLabel: string;
  gateName: string;
  passType: InvitationType | null;
  decisionReason: AccessDecisionReason | null;
  /** The guard's display name, if the event has one (never guard PII beyond a name). */
  guardName: string | null;
  /** MANUAL_LOOKUP: admitted without the QR, through a pass found by home + name. */
  entryMethod: 'QR' | 'MANUAL_LOOKUP';
  manualReason: ManualEntryReason | null;
}

export type ManualEntryReason = 'PHONE_UNAVAILABLE' | 'QR_UNREADABLE' | 'OTHER';

/** A usable pass found by home + visitor name (no-QR fallback). */
export interface PassLookupCandidateDto {
  accessPassId: string;
  visitorName: string;
  unitLabel: string;
  passType: InvitationType;
  validFrom: string;
  validUntil: string;
  organizationTimezone: string;
  document: { type: string; last4: string | null } | null;
}

/** Homes a guard can pick from for a lookup at their gate. */
export interface GateUnitOptionDto {
  unitId: string;
  label: string;
}

/** A row in GET /organizations/:organizationId/access/current — derived from event history, never client-trusted state. */
export interface CurrentVisitorDto {
  visitorId: string;
  visitorName: string;
  organizationTimezone: string;
  unitLabel: string;
  gateName: string;
  enteredAt: string;
  passType: InvitationType;
  vehiclePlate: string | null;
}
