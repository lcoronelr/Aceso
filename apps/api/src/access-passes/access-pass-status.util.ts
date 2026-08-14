import type { AccessEventType, AccessPassStatus } from '@acceso/database';
import type {
  AccessPassEffectiveStatus,
  AccessPassSummaryDto,
  PassResolutionState,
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
 * "computed, not persisted" philosophy as effective status). Shared by
 * InvitationsService and AccessPassesService so both compute this
 * identically. A pass can have multiple ENTRY/EXIT events (DAY_PASS);
 * only the most recent of each is reported.
 */
export function toAccessPassSummary(
  pass: {
    status: AccessPassStatus;
    validFrom: Date;
    validUntil: Date;
    revokedAt: Date | null;
  },
  events: { eventType: AccessEventType; occurredAt: Date }[],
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
  };
}
