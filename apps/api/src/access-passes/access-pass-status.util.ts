import type { AccessDecisionReason, AccessEventType, AccessPassStatus } from '@acceso/database';
import type {
  AccessPassEffectiveStatus,
  AccessPassSummaryDto,
  GateAttemptSummaryDto,
  PassResolutionState,
  ResidentDenialReason,
} from '@acceso/types';

/**
 * Derives the status a resident/visitor sees from the stored
 * AccessPassStatus plus validFrom/validUntil vs. "now" — EXPIRED and
 * "not active yet" are never persisted (see schema.prisma's
 * AccessPassStatus doc comment). Mirrors
 * invitations/invitation-status.util.ts's computeEffectiveStatus
 * exactly in shape, for the same reasons.
 */
export function computeEffectivePassStatus(
  pass: {
    status: AccessPassStatus;
    validFrom: Date;
    validUntil: Date;
    revokedAt: Date | null;
  },
  now: Date = new Date(),
): AccessPassEffectiveStatus {
  if (pass.status === 'REVOKED' || pass.revokedAt !== null) {
    return 'REVOKED';
  }
  if (pass.status === 'USED') {
    return 'USED';
  }
  if (now.getTime() > pass.validUntil.getTime()) {
    return 'EXPIRED';
  }
  if (now.getTime() < pass.validFrom.getTime()) {
    return 'NOT_ACTIVE_YET';
  }
  return 'ACTIVE';
}

/**
 * Resolution state for the public GET /access-passes/resolve/:token
 * endpoint. Same vocabulary as computeEffectivePassStatus except ACTIVE
 * reads as VALID to an outside visitor — matching the equivalent
 * Invitation/TokenResolutionState split from Phase 4.
 */
export function computePassResolutionState(
  pass: {
    status: AccessPassStatus;
    validFrom: Date;
    validUntil: Date;
    revokedAt: Date | null;
  },
  now: Date = new Date(),
): Exclude<PassResolutionState, 'INVALID'> {
  const status = computeEffectivePassStatus(pass, now);
  return status === 'ACTIVE' ? 'VALID' : status;
}

/**
 * Builds the resident-facing AccessPassSummaryDto, including the
 * Phase 6 lastEntryAt/lastExitAt fields — derived from AccessEvent
 * history (never a stored boolean/timestamp on AccessPass itself, same
 * "computed, not persisted" philosophy as effective status), plus the
 * latest gate attempt so a resident sees a denial without it ever
 * changing the pass status. Shared by
 * InvitationsService and AccessPassesService so both compute this
 * identically. A pass can have multiple ENTRY/EXIT events (DAY_PASS);
 * only the most recent of each is reported.
 */
const RESIDENT_DENIAL_REASON: Record<AccessDecisionReason, ResidentDenialReason> = {
  IDENTITY_NOT_PRESENTED: 'ID_NOT_PRESENTED',
  IDENTITY_MISMATCH: 'ID_MISMATCH',
  OUTSIDE_RECURRING_SCHEDULE: 'OUTSIDE_SCHEDULE',
  PASS_EXPIRED: 'PASS_NOT_VALID',
  PASS_REVOKED: 'PASS_NOT_VALID',
  PASS_USED: 'PASS_NOT_VALID',
  OUTSIDE_VALIDITY: 'PASS_NOT_VALID',
  GUARD_DENIED: 'DECLINED_AT_GATE',
  VISITOR_BLOCKED: 'DECLINED_AT_GATE',
  OTHER: 'OTHER',
};

interface SummaryEvent {
  id: string;
  eventType: AccessEventType;
  occurredAt: Date;
  createdAt: Date;
  decisionReason: AccessDecisionReason | null;
}

/**
 * The latest confirmed entry or recorded denial. Ordered by occurredAt,
 * then createdAt, then id, so events with equal timestamps always resolve
 * the same way.
 */
export function latestGateAttempt(events: SummaryEvent[]): GateAttemptSummaryDto | null {
  const latest = events
    .filter((event) => event.eventType === 'ENTRY' || event.eventType === 'DENIED')
    .sort(
      (a, b) =>
        b.occurredAt.getTime() - a.occurredAt.getTime() ||
        b.createdAt.getTime() - a.createdAt.getTime() ||
        (b.id > a.id ? 1 : b.id < a.id ? -1 : 0),
    )[0];
  if (!latest) return null;
  return {
    outcome: latest.eventType === 'ENTRY' ? 'ENTRY' : 'DENIED',
    occurredAt: latest.occurredAt.toISOString(),
    reason:
      latest.eventType === 'DENIED'
        ? RESIDENT_DENIAL_REASON[latest.decisionReason ?? 'OTHER']
        : null,
  };
}

export function toAccessPassSummary(
  pass: {
    status: AccessPassStatus;
    validFrom: Date;
    validUntil: Date;
    revokedAt: Date | null;
  },
  events: SummaryEvent[],
  now: Date = new Date(),
): AccessPassSummaryDto {
  const lastEntry = events
    .filter((event) => event.eventType === 'ENTRY')
    .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())[0];
  const lastExit = events
    .filter((event) => event.eventType === 'EXIT')
    .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())[0];

  return {
    status: computeEffectivePassStatus(pass, now),
    lastEntryAt: lastEntry?.occurredAt.toISOString() ?? null,
    lastExitAt: lastExit?.occurredAt.toISOString() ?? null,
    latestAttempt: latestGateAttempt(events),
  };
}
