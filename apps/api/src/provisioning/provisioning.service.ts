import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { generateSecureToken, hashToken } from '@acceso/security';
import type { ActivationInfoDto } from '@acceso/types';
import type { Env } from '@acceso/config';
import type { OrganizationMembership, OrganizationRole, User } from '@acceso/database';
import { ENV } from '../config/env.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

interface RegenerateActivationActor {
  organizationId: string;
  actorUserId: string;
  ipAddress?: string | null;
  requestId?: string | null;
}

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
 * Shared admin-provisioning flow for residents, guards, and — via the
 * platform super admin creating a new organization — its first
 * ORGANIZATION_ADMIN. Role is always passed by the calling controller,
 * never taken from request input, so a client can never provision
 * PLATFORM_SUPER_ADMIN or an arbitrary role through this method.
 *
 * There is no public registration. An admin either attaches a new
 * OrganizationMembership to an existing User (identity reused across
 * organizations) or creates a brand-new User with no password and a
 * one-time ActivationToken, since no email provider exists yet — see
 * docs/security.md "Admin-controlled provisioning and account
 * activation" for why the raw activation link is returned directly in
 * the API response rather than emailed.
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
   * Re-issues an activation link for a user who was provisioned but has
   * never set a password — the only way to recover from "the admin
   * navigated away before copying the link" or "the resident says they
   * never got it," since the raw token is never stored anywhere (only
   * its hash) and is otherwise shown exactly once, at creation time.
   * Any previously-issued, still-unused tokens for this user are deleted
   * first so there is never more than one live activation link at once
   * — same one-time-use mental model as the original grant, not a
   * parallel set of valid links.
   */
  async regenerateActivation(
    userId: string,
    actor: RegenerateActivationActor,
  ): Promise<ProvisionMembershipResult['activation']> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found.');
    }
    if (user.passwordHash) {
      throw new ConflictException('This account has already been activated.');
    }

    await this.prisma.activationToken.deleteMany({ where: { userId, usedAt: null } });

    const rawToken = generateSecureToken();
    const expiresAt = new Date(Date.now() + ACTIVATION_TOKEN_TTL_MS);
    await this.prisma.activationToken.create({
      data: { userId, tokenHash: hashToken(rawToken), expiresAt },
    });

    await this.audit.record({
      organizationId: actor.organizationId,
      actorType: 'USER',
      actorId: actor.actorUserId,
      action: 'USER_ACTIVATION_CREATED',
      targetType: 'User',
      targetId: userId,
      metadata: { regenerated: true },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return { required: true, rawToken, expiresAt };
  }

  /**
   * Shapes the activation info for an API response. The raw activation
   * URL is always included: no email/SMS provider exists yet to deliver
   * it any other way, so withholding it in production left provisioning
   * completely non-functional there (confirmed live on staging — an
   * admin who provisions a resident had literally no way to get them an
   * activation link at all). The response is only ever visible to the
   * authenticated ORGANIZATION_ADMIN who just performed the provisioning
   * — the same trust boundary that already lets them see and edit
   * everything else about their own org's residents/guards — so this
   * isn't a materially different exposure than the dev case, just the
   * only channel that currently exists. Revisit once a real email/SMS
   * provider is wired up and the admin UI stops needing to display this
   * directly.
   */
  toActivationInfoDto(activation: ProvisionMembershipResult['activation']): ActivationInfoDto {
    if (!activation.required) {
      return { required: false };
    }

    const dto: ActivationInfoDto = {
      required: true,
      expiresAt: activation.expiresAt?.toISOString(),
    };

    if (activation.rawToken) {
      dto.activationUrl = `${this.env.APP_URL}/activate?token=${activation.rawToken}`;
    }

    return dto;
  }
}
