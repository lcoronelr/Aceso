import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { Notification, NotificationChannel, NotificationType, Prisma } from '@acceso/database';
import {
  WHATSAPP_CONSENT_VERSION,
  type UpdateNotificationPreferencesRequest,
  type ListNotificationsQuery,
} from '@acceso/validation';
import type { NotificationDto, NotificationPreferencesDto, PaginatedDto } from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { buildPaginationMeta, paginationSkip } from '../common/pagination.util.js';
import {
  WHATSAPP_NOTIFICATION_PROVIDER,
  WhatsAppDeliveryError,
  type WhatsAppNotificationProvider,
} from './providers/whatsapp-notification-provider.interface.js';

const DEFAULT_PREFERENCES = {
  inAppEnabled: true,
  visitorRegistered: true,
  visitorEntered: true,
  visitorExited: true,
  whatsappEnabled: false,
  whatsappPhoneE164: null as string | null,
};

type StoredPreferences = typeof DEFAULT_PREFERENCES;

/**
 * Arrival notices are worth sending only while they are timely; failed
 * deliveries retry with backoff and are abandoned after this.
 */
export const WHATSAPP_DELIVERY = {
  maxAttempts: 3,
  backoffSeconds: [30, 120],
  maxAgeMinutes: 30,
  /** Lease while an attempt is in flight, so a crashed attempt is retried later. */
  leaseSeconds: 120,
  retentionDays: 30,
} as const;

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
 * rather than ever rethrowing, so a database hiccup can never turn a
 * successful physical-access confirmation into a 500. See
 * docs/security.md "Notification reliability."
 *
 * IN_APP is the only channel this dispatches today. EMAIL was removed
 * (see NotificationChannel's schema.prisma doc comment) — everyday
 * notifications are moving to WhatsApp instead, not yet implemented;
 * WHATSAPP stays architected-only until that lands. Email survives only
 * for account activation (ProvisioningService), which calls
 * EmailNotificationProvider directly and never goes through this class.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('Notifications');

  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(WHATSAPP_NOTIFICATION_PROVIDER)
    private readonly whatsapp: WhatsAppNotificationProvider | null = null,
  ) {}

  get whatsappAvailable(): boolean {
    return this.whatsapp !== null;
  }

  async queueAndDispatch(input: QueueNotificationInput): Promise<void> {
    try {
      const preferences = await this.getPreferences(input.recipientUserId);
      if (!this.isTypeEnabled(preferences, input.type)) {
        return;
      }

      const channels: NotificationChannel[] = [];
      if (preferences.inAppEnabled) channels.push('IN_APP');
      // Only arrival notices go to WhatsApp, and only for opted-in residents.
      if (
        input.type === 'VISITOR_ENTERED' &&
        this.whatsapp &&
        preferences.whatsappEnabled &&
        preferences.whatsappPhoneE164
      )
        channels.push('WHATSAPP');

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
    // WHATSAPP: never awaited, so the caller's response (e.g. the guard's
    // entry confirmation) never waits on, or fails because of, Meta.
    void this.deliverWhatsApp(notification.id);
  }

  /**
   * One delivery attempt. The attemptCount compare-and-set is the claim: of
   * any concurrent callers (the immediate dispatch, a sweep, another API
   * instance) exactly one sends. Never throws.
   */
  async deliverWhatsApp(notificationId: string): Promise<void> {
    try {
      const now = new Date();
      const row = await this.prisma.notification.findUnique({ where: { id: notificationId } });
      if (
        !row ||
        row.channel !== 'WHATSAPP' ||
        row.status === 'SENT' ||
        row.attemptCount >= WHATSAPP_DELIVERY.maxAttempts ||
        (row.scheduledAt && row.scheduledAt > now)
      )
        return;
      const claim = await this.prisma.notification.updateMany({
        where: { id: row.id, attemptCount: row.attemptCount, status: { not: 'SENT' } },
        data: {
          attemptCount: { increment: 1 },
          scheduledAt: new Date(now.getTime() + WHATSAPP_DELIVERY.leaseSeconds * 1000),
        },
      });
      if (claim.count !== 1) return;
      const attempt = row.attemptCount + 1;

      const fail = (code: string, retryable: boolean) =>
        this.prisma.notification.update({
          where: { id: row.id },
          data: {
            status: 'FAILED',
            failedAt: new Date(),
            failureCode: code,
            scheduledAt:
              retryable && attempt < WHATSAPP_DELIVERY.maxAttempts
                ? new Date(Date.now() + WHATSAPP_DELIVERY.backoffSeconds[attempt - 1]! * 1000)
                : null,
            ...(!retryable && { attemptCount: WHATSAPP_DELIVERY.maxAttempts }),
          },
        });

      // Re-checked at send time: an opt-out takes effect immediately.
      const preferences = await this.getPreferences(row.recipientUserId ?? '');
      if (!this.whatsapp || !preferences.whatsappEnabled || !preferences.whatsappPhoneE164) {
        await fail('OPTED_OUT', false);
        return;
      }
      if (now.getTime() - row.createdAt.getTime() > WHATSAPP_DELIVERY.maxAgeMinutes * 60_000) {
        await fail('EXPIRED', false);
        return;
      }

      const payload = row.payload as {
        visitorName?: string;
        gateName?: string;
        occurredAt?: string;
      };
      const timeZone = await this.prisma.organization
        .findUnique({ where: { id: row.organizationId }, select: { timezone: true } })
        .then((organization) => organization?.timezone ?? 'America/Managua');
      try {
        await this.whatsapp.send({
          toPhoneE164: preferences.whatsappPhoneE164,
          templateKey: 'visitor_entered',
          parameters: [
            payload.visitorName ?? '',
            payload.gateName ?? '',
            new Intl.DateTimeFormat('es-NI', { timeZone, timeStyle: 'short' }).format(
              new Date(payload.occurredAt ?? row.createdAt),
            ),
          ],
        });
      } catch (error) {
        const failure =
          error instanceof WhatsAppDeliveryError
            ? error
            : new WhatsAppDeliveryError('UNKNOWN', true);
        await fail(failure.code, failure.retryable);
        // Notification id and code only: never the number or the visitor's name.
        this.logger.warn(`WhatsApp delivery ${row.id} attempt ${attempt} failed: ${failure.code}`);
        return;
      }
      await this.prisma.notification.update({
        where: { id: row.id },
        data: { status: 'SENT', sentAt: new Date(), failureCode: null, scheduledAt: null },
      });
    } catch (error) {
      this.logger.error(
        `WhatsApp delivery ${notificationId} could not be processed: ${(error as Error).name}`,
      );
    }
  }

  /** Retries due WhatsApp deliveries. Called periodically by NotificationsWorker. */
  async retryDueWhatsApp(): Promise<number> {
    const now = new Date();
    const due = await this.prisma.notification.findMany({
      where: {
        channel: 'WHATSAPP',
        status: { in: ['PENDING', 'FAILED'] },
        attemptCount: { lt: WHATSAPP_DELIVERY.maxAttempts },
        OR: [{ scheduledAt: null }, { scheduledAt: { lte: now } }],
        createdAt: { gte: new Date(now.getTime() - WHATSAPP_DELIVERY.maxAgeMinutes * 60_000) },
      },
      select: { id: true },
      take: 50,
    });
    for (const { id } of due) await this.deliverWhatsApp(id);
    return due.length;
  }

  /**
   * Bounded retention: WhatsApp rows are a delivery log (the in-app row is
   * the resident's record), so they are deleted after retentionDays.
   */
  async purgeOldWhatsApp(): Promise<number> {
    const cutoff = new Date(Date.now() - WHATSAPP_DELIVERY.retentionDays * 24 * 60 * 60 * 1000);
    const result = await this.prisma.notification.deleteMany({
      where: { channel: 'WHATSAPP', createdAt: { lt: cutoff } },
    });
    return result.count;
  }

  private isTypeEnabled(preferences: StoredPreferences, type: NotificationType): boolean {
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
   * Resident-facing inbox — IN_APP is the only channel this outbox ever
   * writes today; see docs/product.md "Notifications."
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
      ...(query.type ? { type: query.type } : {}),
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

  private async getPreferences(userId: string): Promise<StoredPreferences> {
    const preference = await this.prisma.notificationPreference.findUnique({ where: { userId } });
    return preference ?? DEFAULT_PREFERENCES;
  }

  async getPreferencesDto(userId: string): Promise<NotificationPreferencesDto> {
    return this.toPreferencesDto(await this.getPreferences(userId));
  }

  async updatePreferences(
    userId: string,
    body: UpdateNotificationPreferencesRequest,
  ): Promise<NotificationPreferencesDto> {
    const current = await this.getPreferences(userId);
    const { whatsappPhone, whatsappConsent, ...flags } = body;
    void whatsappConsent; // enforced by the schema when enabling
    const merged = {
      inAppEnabled: flags.inAppEnabled ?? current.inAppEnabled,
      visitorRegistered: flags.visitorRegistered ?? current.visitorRegistered,
      visitorEntered: flags.visitorEntered ?? current.visitorEntered,
      visitorExited: flags.visitorExited ?? current.visitorExited,
      whatsappEnabled: flags.whatsappEnabled ?? current.whatsappEnabled,
      whatsappPhoneE164: whatsappPhone ?? current.whatsappPhoneE164,
    };
    if (flags.whatsappEnabled === true) {
      if (!this.whatsapp)
        throw new BadRequestException('WhatsApp notifications are not available yet.');
      if (!merged.whatsappPhoneE164)
        throw new BadRequestException('A WhatsApp number is required.');
    }
    const consent =
      flags.whatsappEnabled === true
        ? { whatsappConsentAt: new Date(), whatsappConsentVersion: WHATSAPP_CONSENT_VERSION }
        : {};

    const updated = await this.prisma.notificationPreference.upsert({
      where: { userId },
      create: { userId, ...merged, ...consent },
      update: { ...merged, ...consent },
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

  private toPreferencesDto(row: StoredPreferences): NotificationPreferencesDto {
    return {
      inAppEnabled: row.inAppEnabled,
      visitorRegistered: row.visitorRegistered,
      visitorEntered: row.visitorEntered,
      visitorExited: row.visitorExited,
      whatsappEnabled: row.whatsappEnabled && this.whatsapp !== null,
      whatsappPhone: row.whatsappPhoneE164,
      whatsappAvailable: this.whatsapp !== null,
    };
  }
}
