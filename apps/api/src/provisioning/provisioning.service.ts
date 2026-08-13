import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { generateSecureToken, hashToken } from '@acceso/security';
import type { ActivationInfoDto } from '@acceso/types';
import type { Env } from '@acceso/config';
import type { OrganizationMembership, OrganizationRole, User } from '@acceso/database';
import { ENV } from '../config/env.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

const ACTIVATION_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface ProvisionMembershipParams {
  organizationId: string;
  email: string;
  fullName: string;
  role: OrganizationRole;
  actorUserId: string;
  ipAddress?: string | null;
  requestId?: string | null;
}

export interface ProvisionMembershipResult {
  user: User;
  membership: OrganizationMembership;
  activation: { required: boolean; rawToken?: string; expiresAt?: Date };
}

/**
 * Shared admin-provisioning flow for residents and guards (the only two
 * org-scoped roles a client can request — role is always passed by the
 * calling controller, never taken from request input, so a client can
 * never provision PLATFORM_SUPER_ADMIN or arbitrary roles).
 *
 * There is no public registration. An admin either attaches a new
 * OrganizationMembership to an existing User (identity reused across
 * organizations) or creates a brand-new User with no password and a
 * one-time ActivationToken, since no email provider exists before
 * Phase 7 — see docs/security.md for the dev-only token exposure rule.
 */
@Injectable()
export class ProvisioningService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async provisionMembership(params: ProvisionMembershipParams): Promise<ProvisionMembershipResult> {
    let user = await this.prisma.user.findUnique({ where: { email: params.email } });

    if (user) {
      const existingMembership = await this.prisma.organizationMembership.findFirst({
        where: { userId: user.id, organizationId: params.organizationId },
      });
      if (existingMembership) {
        throw new ConflictException('This email already has a membership in this organization.');
      }
    } else {
      user = await this.prisma.user.create({
        data: { email: params.email, fullName: params.fullName, passwordHash: null },
      });
    }

    const membership = await this.prisma.organizationMembership.create({
      data: { userId: user.id, organizationId: params.organizationId, role: params.role },
    });

    const actionPrefix = params.role === 'SECURITY_GUARD' ? 'GUARD' : 'RESIDENT';
    await this.audit.record({
      organizationId: params.organizationId,
      actorType: 'USER',
      actorId: params.actorUserId,
      action: `${actionPrefix}_MEMBERSHIP_CREATED`,
      targetType: 'OrganizationMembership',
      targetId: membership.id,
      metadata: { role: params.role },
      ipAddress: params.ipAddress,
      requestId: params.requestId,
    });

    if (user.passwordHash) {
      return { user, membership, activation: { required: false } };
    }

    const rawToken = generateSecureToken();
    const expiresAt = new Date(Date.now() + ACTIVATION_TOKEN_TTL_MS);
    await this.prisma.activationToken.create({
      data: { userId: user.id, tokenHash: hashToken(rawToken), expiresAt },
    });

    await this.audit.record({
      organizationId: params.organizationId,
      actorType: 'USER',
      actorId: params.actorUserId,
      action: 'USER_ACTIVATION_CREATED',
      targetType: 'User',
      targetId: user.id,
      ipAddress: params.ipAddress,
      requestId: params.requestId,
    });

    return { user, membership, activation: { required: true, rawToken, expiresAt } };
  }

  /**
   * Shapes the activation info for an API response. The raw activation
   * URL/token is included only outside production — in production there is
   * no safe channel to hand it back through an API response at all, since
   * no email provider exists yet (Phase 7); a platform operator would need
   * a separate, explicitly-audited out-of-band mechanism, not this one.
   */
  toActivationInfoDto(activation: ProvisionMembershipResult['activation']): ActivationInfoDto {
    if (!activation.required) {
      return { required: false };
    }

    const dto: ActivationInfoDto = {
      required: true,
      expiresAt: activation.expiresAt?.toISOString(),
    };

    if (this.env.NODE_ENV !== 'production' && activation.rawToken) {
      dto.activationUrl = `${this.env.APP_URL}/activate?token=${activation.rawToken}`;
    }

    return dto;
  }
}
