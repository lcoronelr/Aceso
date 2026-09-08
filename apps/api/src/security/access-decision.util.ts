import type { AccessPassStatus, VisitorStatus } from '@acceso/database';
import type { AccessDecisionReason } from '@acceso/types';
import { computeEffectivePassStatus } from '../access-passes/access-pass-status.util.js';
import {
  computeTodaysRecurringWindowUtc,
  type RecurringSchedule,
} from '../common/timezone.util.js';

export type PassCheckOutcome =
  { decision: 'AUTHORIZED' } | { decision: 'DENIED'; reason: AccessDecisionReason };

/**
 * The single shared decision computation reused by scan and the
 * entry-confirm pre-check — see docs/security.md "Pass validation
 * states": "do not duplicate validation logic between public pass view,
 * guard scan, entry confirmation." Adds two things on top of Phase 5's
 * computeEffectivePassStatus: the visitor-blocklist check (checked
 * first, so a blocked visitor with an otherwise-expired pass is
 * reported as blocked, not expired — the more actionable fact for a
 * guard) and, for a RECURRING pass, whether "now" falls within today's
 * scheduled window (checked only once the pass is otherwise ACTIVE —
 * it never changes the resident-facing effective status, only whether
 * a guard-facing decision authorizes entry right now). Both checks
 * are guard-facing-only; the public pass-view endpoint never calls
 * this — see the class doc comment above computeEffectivePassStatus.
 */
export function computeAccessDecision(
  pass: {
    status: AccessPassStatus;
    validFrom: Date;
    validUntil: Date;
    revokedAt: Date | null;
    /** Present only for a RECURRING pass. Needs organizationTimezone alongside it to be evaluated. */
    recurrenceRule?: RecurringSchedule | null;
    organizationTimezone?: string;
  },
  visitor: { status: VisitorStatus },
  now: Date = new Date(),
): PassCheckOutcome {
  if (visitor.status === 'BLOCKED') {
    return { decision: 'DENIED', reason: 'VISITOR_BLOCKED' };
  }

  switch (computeEffectivePassStatus(pass, now)) {
    case 'ACTIVE': {
      if (pass.recurrenceRule) {
        const window = computeTodaysRecurringWindowUtc(
          pass.recurrenceRule,
          pass.organizationTimezone ?? 'UTC',
          now,
        );
        const inWindow =
          window !== null &&
          now.getTime() >= window.windowStart.getTime() &&
          now.getTime() <= window.windowEnd.getTime();
        if (!inWindow) {
          return { decision: 'DENIED', reason: 'OUTSIDE_RECURRING_SCHEDULE' };
        }
      }
      return { decision: 'AUTHORIZED' };
    }
    case 'NOT_ACTIVE_YET':
      return { decision: 'DENIED', reason: 'OUTSIDE_VALIDITY' };
    case 'EXPIRED':
      return { decision: 'DENIED', reason: 'PASS_EXPIRED' };
    case 'REVOKED':
      return { decision: 'DENIED', reason: 'PASS_REVOKED' };
    case 'USED':
      return { decision: 'DENIED', reason: 'PASS_USED' };
  }
}
