import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { hashToken } from '@acceso/security';
import type { RevokeAccessPassRequest } from '@acceso/validation';
import type {
  AccessPassSummaryDto,
  InvitationType as InvitationTypeDto,
  PassResolveResponseDto,
} from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { computePassResolutionState, toAccessPassSummary } from './access-pass-status.util.js';

interface ActorContext {
  userId: string;
  ipAddress?: string | null;
  requestId?: string | null;
}

/**
 * Everything AccessPass-related except its *creation* — that happens
 * exclusively inside VisitorRegistrationService's atomic registration
 * transaction, which this service deliberately does not own (revocation
 * and resolution are separate concerns from the transactional create
 * path). See docs/database.md "AccessPass."
 */
@Injectable()
export class AccessPassesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Owner-only: the resident who created the invitation may revoke the
   * pass it produced. Idempotent on an already-REVOKED pass (same
   * rationale as InvitationsService.revoke); rejects revoking a USED
   * pass as a genuine conflict — Phase 6 will be the only thing that
   * ever sets USED, but the rule is enforced here regardless.
   */
  async revokeForInvitation(
    userId: string,
    invitationId: string,
    body: RevokeAccessPassRequest,
    actor: ActorContext,
  ): Promise<AccessPassSummaryDto> {
    const invitation = await this.prisma.invitation.findFirst({
      where: {
        id: invitationId,
        createdByUserId: userId,
        organization: { memberships: { some: { userId, role: 'RESIDENT', status: 'ACTIVE' } } },
      },
      include: { accessPass: { include: { accessEvents: true } } },
    });
    if (!invitation) {
      throw new NotFoundException('Invitation not found.');
    }
    if (!invitation.accessPass) {
      throw new NotFoundException('This invitation does not have an access pass yet.');
    }

    const pass = invitation.accessPass;

    if (pass.status === 'REVOKED') {
      return toAccessPassSummary(pass, pass.accessEvents);
    }
    if (pass.status === 'USED') {
      throw new ConflictException('This access pass has already been used and cannot be revoked.');
    }

    const result = await this.prisma.accessPass.updateMany({
      where: { id: pass.id, status: 'ACTIVE' },
      data: {
        status: 'REVOKED',
        revokedAt: new Date(),
        revokedByUserId: userId,
        revocationReason: body.reason ?? null,
      },
    });

    if (result.count > 0) {
      await this.audit.record({
        organizationId: invitation.organizationId,
        actorType: 'USER',
        actorId: userId,
        action: 'ACCESS_PASS_REVOKED',
        targetType: 'AccessPass',
        targetId: pass.id,
        metadata: { invitationId, unitId: invitation.unitId, reason: body.reason },
        ipAddress: actor.ipAddress,
        requestId: actor.requestId,
      });

      await this.notifications.queueAndDispatch({
        organizationId: invitation.organizationId,
        recipientUserId: userId,
        type: 'ACCESS_PASS_REVOKED',
        payload: { visitorName: invitation.visitorName },
      });
    }

    const updated = await this.prisma.accessPass.findUniqueOrThrow({ where: { id: pass.id } });
    return toAccessPassSummary(updated, pass.accessEvents);
  }

  /**
   * Public, unauthenticated pass resolution — same enumeration-safe
   * shape as InvitationsService.resolveToken: always 200, a random or
   * unknown token collapses into INVALID, EXPIRED/REVOKED/USED are
   * surfaced honestly since reaching them requires already possessing
   * the specific high-entropy token. See docs/security.md.
   */
  async resolveToken(rawToken: string): Promise<PassResolveResponseDto> {
    const pass = await this.prisma.accessPass.findUnique({
      where: { tokenHash: hashToken(rawToken) },
      include: { unit: true, organization: true, visitor: true, invitation: true },
    });

    if (!pass) {
      return { state: 'INVALID' };
    }

    const state = computePassResolutionState(pass);

    return {
      state,
      organizationName: pass.organization.name,
      organizationTimezone: pass.organization.timezone,
      unitLabel: pass.unit.displayName,
      visitorName: pass.visitor.fullName,
      type: pass.invitation.type as InvitationTypeDto,
      validFrom: pass.validFrom.toISOString(),
      validUntil: pass.validUntil.toISOString(),
    };
  }
}
