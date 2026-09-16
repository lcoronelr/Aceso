import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Notification, NotificationChannel, NotificationType, Prisma } from '@acceso/database';
import type {
  UpdateNotificationPreferencesRequest,
  ListNotificationsQuery,
} from '@acceso/validation';
import type { NotificationDto, NotificationPreferencesDto, PaginatedDto } from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { buildPaginationMeta, paginationSkip } from '../common/pagination.util.js';
import {
  EMAIL_NOTIFICATION_PROVIDER,
  type EmailNotificationProvider,
} from './providers/email-notification-provider.interface.js';

const DEFAULT_PREFERENCES: NotificationPreferencesDto = {
  inAppEnabled: true,
  emailEnabled: false,
  visitorRegistered: true,
  visitorEntered: true,
  visitorExited: true,
};

export interface QueueNotificationInput {
  organizationId: string;
  recipientUserId: string;
  type: NotificationType;
  payload: Record<string, unknown>;
}

/**
 * Outbox-pattern notification creation + dispatch (Phase 7). Callers
 * invoke `queueAndDispatch` strictly AFTER their own business transaction
 * has already committed (see SecurityService.confirmEntry,
 * VisitorRegistrationService.register) — same placement as
 * AuditService.record calls, which this class deliberately mirrors: the
 * entire method is one big try/catch that logs and swallows any failure
 * rather than ever rethrowing, so a database hiccup or a flaky email
 * provider can never turn a successful physical-access confirmation into
 * a 500. See docs/security.md "Notification reliability."
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('Notifications');

  constructor(
    private readonly prisma: PrismaService,
    @Inject(EMAIL_NOTIFICATION_PROVIDER)
    private readonly emailProvider: EmailNotificationProvider,
  ) {}

  async queueAndDispatch(input: QueueNotificationInput): Promise<void> {
    try {
      const preferences = await this.getPreferences(input.recipientUserId);
      if (!this.isTypeEnabled(preferences, input.type)) {
        return;
      }

      const channels: NotificationChannel[] = [];
      if (preferences.inAppEnabled) channels.push('IN_APP');
      if (preferences.emailEnabled) channels.push('EMAIL');

      for (const channel of channels) {
        const notification = await this.prisma.notification.create({
          data: {
            organizationId: input.organizationId,
            recipientUserId: input.recipientUserId,
            type: input.type,
            channel,
            templateKey: input.type.toLowerCase(),
            payload: input.payload as Prisma.InputJsonValue,
          },
        });
        await this.dispatch(notification, channel);
      }
    } catch (error) {
      // Never let a notification failure surface to the caller — see
      // class doc comment. Losing a notification is bad; failing an
      // already-successful ENTRY/EXIT/registration response is worse.
      this.logger.error(
        `Failed to queue notification "${input.type}" for org ${input.organizationId}: ${(error as Error).message}`,
      );
    }
  }

  private async dispatch(notification: Notification, channel: NotificationChannel): Promise<void> {
    if (channel === 'IN_APP') {
      // "Delivery" for IN_APP is simply the row existing and being
      // readable via GET /me/notifications — there is no external step.
      await this.prisma.notification.update({
        where: { id: notification.id },
        data: { status: 'SENT', sentAt: new Date() },
      });
      return;
    }

    if (channel === 'EMAIL') {
      try {
        const recipient = notification.recipientUserId
          ? await this.prisma.user.findUnique({
              where: { id: notification.recipientUserId },
              select: { email: true },
            })
          : null;
        if (!recipient) {
          throw new Error('Recipient user not found.');
        }

        await this.emailProvider.send({
          to: recipient.email,
          templateKey: notification.templateKey,
          payload: notification.payload as Record<string, unknown>,
        });

        await this.prisma.notification.update({
          where: { id: notification.id },
          data: { status: 'SENT', sentAt: new Date(), attemptCount: { increment: 1 } },
        });
      } catch (error) {
        await this.prisma.notification.update({
          where: { id: notification.id },
          data: {
            status: 'FAILED',
            failedAt: new Date(),
            failureCode: (error as Error).message.slice(0, 200),
            attemptCount: { increment: 1 },
          },
        });
      }
    }
  }

  private isTypeEnabled(preferences: NotificationPreferencesDto, type: NotificationType): boolean {
    switch (type) {
      case 'VISITOR_REGISTERED':
        return preferences.visitorRegistered;
      case 'VISITOR_ENTERED':
        return preferences.visitorEntered;
      case 'VISITOR_EXITED':
        return preferences.visitorExited;
      case 'ACCESS_PASS_REVOKED':
        // No dedicated per-type toggle for this one (see
        // UpdateNotificationPreferencesRequest) — a resident who wants
        // any notifications at all should always hear about their own
        // pass being revoked. Only the channel-level toggles apply.
        return true;
    }
  }

  /**
   * Resident-facing inbox — IN_APP channel only. EMAIL rows exist for
   * delivery bookkeeping but were never meant to appear in this list;
   * see docs/product.md "Notifications."
   */
  async list(
    userId: string,
    query: ListNotificationsQuery,
  ): Promise<PaginatedDto<NotificationDto>> {
    const where: Prisma.NotificationWhereInput = {
      recipientUserId: userId,
      organization: { memberships: { some: { userId, status: 'ACTIVE' } } },
      channel: 'IN_APP' as const,
      ...(query.unreadOnly ? { readAt: null } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: paginationSkip(query.page, query.limit),
        take: query.limit,
      }),
      this.prisma.notification.count({ where }),
    ]);

    // A resident is almost always a member of exactly one organization,
    // but this stays correct for the rare multi-org case too: look up
    // the timezone only for the distinct organizations actually present
    // on this page (never one query per row), so a notification renders
    // its timestamp in ITS organization's timezone, not the wrong one.
    const organizationIds = [...new Set(rows.map((row) => row.organizationId))];
    const organizations = await this.prisma.organization.findMany({
      where: { id: { in: organizationIds } },
      select: { id: true, timezone: true },
    });
    const timezoneByOrg = new Map(organizations.map((org) => [org.id, org.timezone]));

    return {
      data: rows.map((row) =>
        this.toDto(row, timezoneByOrg.get(row.organizationId) ?? 'America/Managua'),
      ),
      pagination: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async markRead(userId: string, notificationId: string): Promise<void> {
    const result = await this.prisma.notification.updateMany({
      where: {
        id: notificationId,
        recipientUserId: userId,
        channel: 'IN_APP',
        organization: { memberships: { some: { userId, status: 'ACTIVE' } } },
      },
      data: { readAt: new Date() },
    });
    if (result.count === 0) {
      // Either it doesn't exist, or it belongs to someone else — same
      // 404 either way, so this endpoint never confirms/denies whether a
      // notification id belongs to another user (no enumeration signal).
      throw new NotFoundException('Notification not found.');
    }
  }

  async markAllRead(userId: string): Promise<void> {
    await this.prisma.notification.updateMany({
      where: {
        recipientUserId: userId,
        channel: 'IN_APP',
        readAt: null,
        organization: { memberships: { some: { userId, status: 'ACTIVE' } } },
      },
      data: { readAt: new Date() },
    });
  }

  async getUnreadCount(userId: string): Promise<number> {
    return this.prisma.notification.count({
      where: {
        recipientUserId: userId,
        channel: 'IN_APP',
        readAt: null,
        organization: { memberships: { some: { userId, status: 'ACTIVE' } } },
      },
    });
  }

  async getPreferences(userId: string): Promise<NotificationPreferencesDto> {
    const preference = await this.prisma.notificationPreference.findUnique({ where: { userId } });
    return preference ?? DEFAULT_PREFERENCES;
  }

  async updatePreferences(
    userId: string,
    body: UpdateNotificationPreferencesRequest,
  ): Promise<NotificationPreferencesDto> {
    const current = await this.getPreferences(userId);
    const merged = { ...current, ...body };

    const updated = await this.prisma.notificationPreference.upsert({
      where: { userId },
      create: { userId, ...merged },
      update: merged,
    });

    return this.toPreferencesDto(updated);
  }

  private toDto(row: Notification, organizationTimezone: string): NotificationDto {
    return {
      id: row.id,
      type: row.type,
      payload: row.payload as Record<string, unknown>,
      organizationTimezone,
      createdAt: row.createdAt.toISOString(),
      readAt: row.readAt?.toISOString() ?? null,
    };
  }

  private toPreferencesDto(row: {
    inAppEnabled: boolean;
    emailEnabled: boolean;
    visitorRegistered: boolean;
    visitorEntered: boolean;
    visitorExited: boolean;
  }): NotificationPreferencesDto {
    return {
      inAppEnabled: row.inAppEnabled,
      emailEnabled: row.emailEnabled,
      visitorRegistered: row.visitorRegistered,
      visitorEntered: row.visitorEntered,
      visitorExited: row.visitorExited,
    };
  }
}
