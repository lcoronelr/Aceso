import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { generateSecureToken, hashPassword, hashToken } from '@acceso/security';
import type { PasswordResetInspectResponseDto } from '@acceso/types';
import type { Env } from '@acceso/config';
import { ENV } from '../config/env.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { RateLimiterService } from '../redis/rate-limiter.service.js';
import {
  EMAIL_NOTIFICATION_PROVIDER,
  EmailDeliveryError,
  type EmailNotificationProvider,
} from '../notifications/providers/email-notification-provider.interface.js';
import {
  AuthRateLimitedException,
  PasswordResetTokenInvalidException,
} from '../common/exceptions/app-exception.js';
import type { RequestContext } from './auth.service.js';

export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

/**
 * Beyond the route's IP+email guard: requests per IP across all emails
 * (429 — independent of whether any account exists), and emails actually
 * sent per account (excess requests are silently dropped so the response
 * never changes). See docs/security.md "Password recovery."
 */
export const PASSWORD_RESET_LIMITS = {
  requestsPerIp: { limit: 20, windowSeconds: 3600 },
  emailsPerAccount: { limit: 3, windowSeconds: 3600 },
} as const;

@Injectable()
export class PasswordResetService implements OnModuleDestroy {
  private readonly logger = new Logger('PasswordReset');
  private readonly inFlight = new Set<Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly limiter: RateLimiterService,
    @Inject(ENV) private readonly env: Env,
    @Inject(EMAIL_NOTIFICATION_PROVIDER) private readonly emailProvider: EmailNotificationProvider,
  ) {}

  /**
   * Always resolves the same way for any well-formed email, so the response
   * reveals nothing about which addresses have accounts. Delivery runs after
   * the response, keeping the timing the same too; its failures are logged
   * (without the address or token), never reported to the caller.
   */
  async request(email: string, context: RequestContext): Promise<void> {
    const perIp = await this.limiter.consume(
      `ratelimit:password-reset-ip:${context.ipAddress ?? 'unknown'}`,
      PASSWORD_RESET_LIMITS.requestsPerIp.limit,
      PASSWORD_RESET_LIMITS.requestsPerIp.windowSeconds,
    );
    if (!perIp.allowed) throw new AuthRateLimitedException(perIp.retryAfterSeconds);

    const delivery = this.issueAndSend(email, context)
      .catch((error: unknown) => {
        this.logger.error(
          `Password reset delivery failed: ${
            error instanceof EmailDeliveryError ? error.code : 'EMAIL_SUBMISSION_FAILED'
          }`,
        );
      })
      .finally(() => this.inFlight.delete(delivery));
    this.inFlight.add(delivery);
  }

  /** Waits for background deliveries (tests and graceful shutdown). */
  async drain(): Promise<void> {
    await Promise.all([...this.inFlight]);
  }

  onModuleDestroy(): Promise<void> {
    return this.drain();
  }

  async inspect(rawToken: string): Promise<PasswordResetInspectResponseDto> {
    const token = await this.findUsable(rawToken);
    return { email: token.user.email };
  }

  /**
   * Sets the new password and ends every existing session (on all devices):
   * whoever triggered the reset may be recovering from a compromised
   * account. The user signs in again with the new password.
   */
  async complete(rawToken: string, newPassword: string, context: RequestContext): Promise<void> {
    const initial = await this.findUsable(rawToken);
    const passwordHash = await hashPassword(newPassword);
    const now = new Date();

    const revokedSessions = await this.prisma.$transaction(async (tx) => {
      // The claim is the single-use guarantee: of two concurrent submissions
      // with the same link, exactly one matches usedAt: null.
      const claim = await tx.passwordResetToken.updateMany({
        where: { id: initial.id, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claim.count !== 1) throw new PasswordResetTokenInvalidException();

      const updated = await tx.user.updateMany({
        where: { id: initial.userId, status: 'ACTIVE', passwordHash: { not: null } },
        data: { passwordHash },
      });
      if (updated.count !== 1) throw new PasswordResetTokenInvalidException();

      await tx.passwordResetToken.updateMany({
        where: { userId: initial.userId, usedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
      const sessions = await tx.session.updateMany({
        where: { userId: initial.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.refreshToken.updateMany({
        where: { userId: initial.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      return sessions.count;
    });

    await this.audit.record({
      actorType: 'USER',
      actorId: initial.userId,
      action: 'PASSWORD_RESET_COMPLETED',
      targetType: 'User',
      targetId: initial.userId,
      metadata: { revokedSessions },
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    });
  }

  private async findUsable(rawToken: string) {
    const token = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(rawToken) },
      include: { user: true },
    });
    if (
      !token ||
      token.usedAt ||
      token.revokedAt ||
      token.expiresAt <= new Date() ||
      token.user.status !== 'ACTIVE' ||
      !token.user.passwordHash
    ) {
      throw new PasswordResetTokenInvalidException();
    }
    return token;
  }

  private async issueAndSend(email: string, context: RequestContext): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    // Not-yet-activated accounts finish setup through their activation link,
    // and disabled accounts cannot sign in at all: neither gets a reset link.
    if (!user || user.status !== 'ACTIVE' || !user.passwordHash) return;

    const perAccount = await this.limiter.consume(
      `ratelimit:password-reset-account:${user.id}`,
      PASSWORD_RESET_LIMITS.emailsPerAccount.limit,
      PASSWORD_RESET_LIMITS.emailsPerAccount.windowSeconds,
    );
    if (!perAccount.allowed) return;

    const rawToken = generateSecureToken();
    const token = await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(rawToken),
          expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
        },
      });
    });

    await this.audit.record({
      actorType: 'USER',
      actorId: user.id,
      action: 'PASSWORD_RESET_REQUESTED',
      targetType: 'User',
      targetId: user.id,
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    });

    // The link is built only from the validated APP_URL (https in deployed
    // environments), never from anything in the request.
    await this.emailProvider.send({
      to: user.email,
      idempotencyKey: `password-reset/${token.id}`,
      templateKey: 'password_reset',
      payload: {
        resetUrl: `${this.env.APP_URL}/reset-password?token=${encodeURIComponent(rawToken)}`,
        expiresInMinutes: PASSWORD_RESET_TTL_MS / 60_000,
      },
    });
  }
}
