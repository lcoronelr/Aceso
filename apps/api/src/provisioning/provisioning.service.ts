import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { generateSecureToken, hashToken } from '@acceso/security';
import type { ActivationInfoDto, AdministratorInvitationDto } from '@acceso/types';
import type { Env } from '@acceso/config';
import type { OrganizationMembership, OrganizationRole, User, Prisma } from '@acceso/database';
import { ENV } from '../config/env.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  EMAIL_NOTIFICATION_PROVIDER,
  EmailDeliveryError,
  type EmailNotificationProvider,
} from '../notifications/providers/email-notification-provider.interface.js';

interface Actor {
  organizationId: string;
  actorUserId: string;
  ipAddress?: string | null;
  requestId?: string | null;
}
export interface ProvisionMembershipParams extends Actor {
  email: string;
  fullName: string;
  role: OrganizationRole;
}
type Activation = {
  required: boolean;
  id?: string;
  rawToken?: string;
  expiresAt?: Date;
  deliveryStatus?: ActivationInfoDto['deliveryStatus'];
  deliveryError?: string;
};
export interface ProvisionOptions {
  /**
   * Default true. Bulk import passes false unless the admin explicitly
   * chose to email everyone: the activation link still exists (deliveryStatus
   * stays PENDING) and can be sent later with "resend activation".
   */
  deliverActivation?: boolean;
}
export interface ProvisionMembershipResult {
  user: User;
  membership: OrganizationMembership;
  activation: Activation;
}
const TTL = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class ProvisioningService {
  private readonly logger = new Logger('Provisioning');
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
    @Inject(EMAIL_NOTIFICATION_PROVIDER) private readonly emailProvider: EmailNotificationProvider,
  ) {}

  async provisionMembership(
    params: ProvisionMembershipParams,
    beforeCommit?: (
      tx: Prisma.TransactionClient,
      result: ProvisionMembershipResult,
    ) => Promise<void>,
    options: ProvisionOptions = {},
  ): Promise<ProvisionMembershipResult> {
    const result = await this.prisma
      .$transaction(async (tx) => {
        const result = await this.provisionInTransaction(tx, params);
        await beforeCommit?.(tx, result);
        return result;
      })
      .catch((error: unknown) => {
        if (typeof error === 'object' && error && 'code' in error && error.code === 'P2002')
          throw new ConflictException(
            'This account or membership was just created. Refresh before retrying.',
          );
        throw error;
      });
    await this.completeProvision(result, params, options);
    return result;
  }

  // Also used inside the platform's organization-creation transaction. Never send email before commit.
  async provisionInTransaction(
    tx: Prisma.TransactionClient,
    params: ProvisionMembershipParams,
  ): Promise<ProvisionMembershipResult> {
    if (!(await tx.organization.findUnique({ where: { id: params.organizationId } }))) {
      throw new NotFoundException('Community not found.');
    }
    const email = params.email.trim().toLowerCase();
    let user = await tx.user.findUnique({ where: { email } });
    if (user) {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id} FOR UPDATE`;
      user = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
      if (user.status !== 'ACTIVE' || !user.passwordHash) {
        throw new ConflictException(
          'This account must complete its original activation before joining another community.',
        );
      }
      if (
        await tx.organizationMembership.findUnique({
          where: {
            userId_organizationId: { userId: user.id, organizationId: params.organizationId },
          },
        })
      ) {
        throw new ConflictException('This email already has a membership in this organization.');
      }
    } else {
      user = await tx.user.create({ data: { email, fullName: params.fullName } });
    }
    const membership = await tx.organizationMembership.create({
      data: {
        organizationId: params.organizationId,
        userId: user.id,
        role: params.role,
        status: params.role === 'ORGANIZATION_ADMIN' ? 'DISABLED' : 'ACTIVE',
      },
    });
    const activation =
      !user.passwordHash || params.role === 'ORGANIZATION_ADMIN'
        ? await this.issue(tx, membership)
        : { required: false };
    return { user, membership, activation };
  }

  private async issue(
    tx: Prisma.TransactionClient,
    membership: OrganizationMembership,
  ): Promise<Activation> {
    await tx.activationToken.updateMany({
      where: { membershipId: membership.id, usedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const rawToken = generateSecureToken();
    const expiresAt = new Date(Date.now() + TTL);
    const token = await tx.activationToken.create({
      data: {
        userId: membership.userId,
        membershipId: membership.id,
        tokenHash: hashToken(rawToken),
        expiresAt,
      },
    });
    return { required: true, id: token.id, rawToken, expiresAt };
  }

  async completeProvision(
    result: ProvisionMembershipResult,
    actor: Actor,
    options: ProvisionOptions = {},
  ): Promise<void> {
    const prefix =
      result.membership.role === 'ORGANIZATION_ADMIN'
        ? 'ADMIN'
        : result.membership.role === 'SECURITY_GUARD'
          ? 'GUARD'
          : 'RESIDENT';
    await this.audit.record({
      organizationId: actor.organizationId,
      actorType: 'USER',
      actorId: actor.actorUserId,
      action: `${prefix}_MEMBERSHIP_CREATED`,
      targetType: 'OrganizationMembership',
      targetId: result.membership.id,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });
    if (result.activation.required) {
      await this.audit.record({
        organizationId: actor.organizationId,
        actorType: 'USER',
        actorId: actor.actorUserId,
        action: 'USER_ACTIVATION_CREATED',
        targetType: 'User',
        targetId: result.user.id,
        ipAddress: actor.ipAddress,
        requestId: actor.requestId,
      });
      if (options.deliverActivation !== false) {
        await this.deliver(result.activation, result.user.email, result.membership);
      } else {
        result.activation.deliveryStatus = 'PENDING';
      }
    }
  }

  async regenerateActivation(userId: string, actor: Actor): Promise<Activation> {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      const membership = await tx.organizationMembership.findUnique({
        where: { userId_organizationId: { userId, organizationId: actor.organizationId } },
        include: { user: true },
      });
      if (!membership || membership.status !== 'ACTIVE' || membership.role === 'ORGANIZATION_ADMIN')
        throw new NotFoundException('Member not found.');
      if (membership.user.passwordHash || membership.user.status !== 'ACTIVE')
        throw new ConflictException('This account cannot be activated.');
      // Legacy accounts with multiple memberships cannot be recovered by a different tenant.
      if (
        await tx.organizationMembership.count({
          where: { userId, organizationId: { not: actor.organizationId } },
        })
      )
        throw new ConflictException('Account activation requires platform support.');
      return { membership, activation: await this.issue(tx, membership) };
    });
    await this.audit.record({
      organizationId: actor.organizationId,
      actorType: 'USER',
      actorId: actor.actorUserId,
      action: 'USER_ACTIVATION_CREATED',
      targetType: 'User',
      targetId: userId,
      metadata: { regenerated: true },
    });
    await this.deliver(result.activation, result.membership.user.email, result.membership);
    return result.activation;
  }

  async manageAdminInvitation(
    organizationId: string,
    membershipId: string,
    action: 'resend' | 'revoke',
    actorUserId: string,
  ): Promise<ActivationInfoDto> {
    const result = await this.prisma.$transaction(async (tx) => {
      const found = await tx.organizationMembership.findFirst({
        where: { id: membershipId, organizationId, role: 'ORGANIZATION_ADMIN' },
      });
      if (!found) throw new NotFoundException('Administrator not found.');
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${found.userId} FOR UPDATE`;
      const membership = await tx.organizationMembership.findUniqueOrThrow({
        where: { id: found.id },
        include: { user: true },
      });
      if (membership.status === 'ACTIVE' && membership.user.passwordHash)
        throw new ConflictException('This invitation has already been accepted.');
      if (membership.user.status !== 'ACTIVE') throw new ConflictException('Account disabled.');
      if (
        !membership.user.passwordHash &&
        (await tx.organizationMembership.count({
          where: { userId: membership.userId, organizationId: { not: organizationId } },
        }))
      )
        throw new ConflictException('Account activation requires platform support.');
      await tx.organizationMembership.update({
        where: { id: membership.id },
        data: { status: 'DISABLED' },
      });
      await tx.activationToken.updateMany({
        where: { membershipId, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return {
        membership,
        activation:
          action === 'resend'
            ? await this.issue(tx, membership)
            : ({ required: false } as Activation),
      };
    });
    await this.audit.record({
      organizationId,
      actorType: 'USER',
      actorId: actorUserId,
      action: action === 'resend' ? 'ADMIN_INVITATION_RESENT' : 'ADMIN_INVITATION_REVOKED',
      targetType: 'OrganizationMembership',
      targetId: membershipId,
    });
    if (action === 'resend')
      await this.deliver(result.activation, result.membership.user.email, result.membership);
    return this.toActivationInfoDto(result.activation);
  }

  async listAdminInvitations(organizationId: string): Promise<AdministratorInvitationDto[]> {
    const memberships = await this.prisma.organizationMembership.findMany({
      where: { organizationId, role: 'ORGANIZATION_ADMIN' },
      include: { user: true, activationTokens: { orderBy: { createdAt: 'desc' }, take: 1 } },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map((m) => {
      const token = m.activationTokens[0];
      const status =
        m.status === 'ACTIVE' && m.user.passwordHash
          ? 'ACTIVATED'
          : token?.revokedAt
            ? 'REVOKED'
            : !token || token.expiresAt <= new Date()
              ? 'EXPIRED'
              : 'PENDING';
      return {
        membershipId: m.id,
        fullName: m.user.fullName,
        email: m.user.email,
        status,
        deliveryStatus:
          (token?.deliveryStatus as AdministratorInvitationDto['deliveryStatus']) ?? null,
        deliveryError: token?.deliveryError ?? null,
        expiresAt: token?.expiresAt.toISOString() ?? null,
        sentAt: token?.sentAt?.toISOString() ?? null,
      };
    });
  }

  private async deliver(
    activation: Activation,
    email: string,
    membership: OrganizationMembership,
  ): Promise<void> {
    try {
      const organization = await this.prisma.organization.findUniqueOrThrow({
        where: { id: membership.organizationId },
      });
      await this.emailProvider.send({
        to: email,
        idempotencyKey: `activation/${activation.id}`,
        templateKey: 'account_activation',
        payload: {
          activationUrl: `${this.env.APP_URL}/activate?token=${activation.rawToken}`,
          organizationName: organization.name,
        },
      });
      activation.deliveryStatus =
        this.env.EMAIL_PROVIDER === 'resend'
          ? 'SENT'
          : this.env.EMAIL_PROVIDER === 'manual'
            ? 'MANUAL'
            : 'DEVELOPMENT';
    } catch (error) {
      activation.deliveryStatus = 'FAILED';
      activation.deliveryError =
        error instanceof EmailDeliveryError ? error.code : 'EMAIL_SUBMISSION_FAILED';
      this.logger.error(`Activation email submission failed: ${activation.deliveryError}`);
    }
    await this.prisma.activationToken
      .update({
        where: { id: activation.id },
        data: {
          deliveryStatus: activation.deliveryStatus,
          deliveryError: activation.deliveryError ?? null,
          sentAt: activation.deliveryStatus === 'SENT' ? new Date() : null,
        },
      })
      .catch(() => {
        activation.deliveryStatus = 'PENDING';
        this.logger.error(
          'Could not persist email submission status. Check the invitation before resending.',
        );
      });
  }

  toActivationInfoDto(activation: Activation): ActivationInfoDto {
    return {
      required: activation.required,
      ...(activation.required
        ? {
            expiresAt: activation.expiresAt?.toISOString(),
            deliveryStatus: activation.deliveryStatus,
            deliveryError: activation.deliveryError,
            activationUrl: activation.rawToken
              ? `${this.env.APP_URL}/activate?token=${activation.rawToken}`
              : undefined,
          }
        : {}),
    };
  }
}
