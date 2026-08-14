import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { ForbiddenGateException } from '../common/exceptions/app-exception.js';

export interface GuardGateContext {
  organizationId: string;
  gateId: string;
  gateName: string;
  membershipId: string;
  userId: string;
}

/**
 * Proves, in a single query, that the authenticated user is an ACTIVE
 * SECURITY_GUARD with an ACTIVE GuardGateAssignment to an ACTIVE gate —
 * the guard/role/assignment/gate-active checks are embedded directly in
 * the WHERE clause rather than fetched-then-checked, per docs/security.md
 * "Database safety." A gate id from another organization, a gate the
 * guard isn't assigned to, and a deactivated assignment/gate/membership
 * all collapse into the same "not found" result and the same
 * ForbiddenGateException — there is no legitimate reason for a guard to
 * distinguish those cases, and collapsing them avoids leaking which
 * gates/organizations exist. `organizationId` for everything downstream
 * is derived from this row, never accepted from client input.
 */
@Injectable()
export class GuardGateAccessResolver {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(userId: string, gateId: string): Promise<GuardGateContext> {
    const assignment = await this.prisma.guardGateAssignment.findFirst({
      where: {
        gateId,
        status: 'ACTIVE',
        gate: { status: 'ACTIVE' },
        membership: { userId, status: 'ACTIVE', role: 'SECURITY_GUARD' },
      },
      include: { gate: true },
    });

    if (!assignment) {
      throw new ForbiddenGateException();
    }

    return {
      organizationId: assignment.organizationId,
      gateId: assignment.gateId,
      gateName: assignment.gate.name,
      membershipId: assignment.membershipId,
      userId,
    };
  }
}
