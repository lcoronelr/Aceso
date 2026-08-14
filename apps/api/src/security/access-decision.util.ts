import type { AccessPassStatus, VisitorStatus } from '@acceso/database';
import type { AccessDecisionReason } from '@acceso/types';
import { computeEffectivePassStatus } from '../access-passes/access-pass-status.util.js';

export type PassCheckOutcome =
  { decision: 'AUTHORIZED' } | { decision: 'DENIED'; reason: AccessDecisionReason };

/**
 * The single shared decision computation reused by scan and the
 * entry-confirm pre-check — see docs/security.md "Pass validation
 * states": "do not duplicate validation logic between public pass view,
 * guard scan, entry confirmation." Adds exactly one thing on top of
 * Phase 5's computeEffectivePassStatus: the visitor-blocklist check,
 * which only a guard-facing decision needs (the public pass-view
 * endpoint has no reason to reveal that a visitor is blocked to an
 * anonymous caller). Checked before pass-time validity, so a blocked
 * visitor with an otherwise-expired pass is reported as blocked, not
 * expired — the more actionable fact for a guard.
 */
export function computeAccessDecision(
  pass: {
    status: AccessPassStatus;
    validFrom: Date;
    validUntil: Date;
    revokedAt: Date | null;
  },
  visitor: { status: VisitorStatus },
  now: Date = new Date(),
): PassCheckOutcome {
  if (visitor.status === 'BLOCKED') {
    return { decision: 'DENIED', reason: 'VISITOR_BLOCKED' };
  }

  switch (computeEffectivePassStatus(pass, now)) {
    case 'ACTIVE':
      return { decision: 'AUTHORIZED' };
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
