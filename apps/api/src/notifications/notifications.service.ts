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
  whatsappConsentAt: null as Date | null,
  whatsappConsentVersion: null as string | null,
  whatsappConsentPhoneE164: null as string | null,
};

type StoredPreferences = typeof DEFAULT_PREFERENCES;

/**
 * WhatsApp may be used only with a current, explicit consent recorded for
 * exactly the number on file.
 */
function hasWhatsAppConsent(preferences: StoredPreferences): boolean {
  return (
    preferences.whatsappEnabled &&
    !!preferences.whatsappPhoneE164 &&
    !!preferences.whatsappConsentAt &&
    preferences.whatsappConsentVersion === WHATSAPP_CONSENT_VERSION &&
    preferences.whatsappConsentPhoneE164 === preferences.whatsappPhoneE164
  );
}

/**
 * Arrival notices are worth sending only while they are timely; definite
 * retryable rejections retry with backoff and are abandoned after this.
 */
export const WHATSAPP_DELIVERY = {
  maxAttempts: 3,
  backoffSeconds: [30, 120],
  maxAgeMinutes: 30,
  /**
   * An attempt still SENDING after this lost its outcome (crash, or the
   * result could not be saved): it becomes UNKNOWN, never resent.
   */
  leaseSeconds: 120,
  retentionDays: 30,
} as const;

/** Internal reasons a queued delivery is cancelled before sending. */
export type WhatsAppCancelReason =
  | 'RECIPIENT_INACTIVE'
  | 'NOT_A_MEMBER'
  | 'WHATSAPP_DISABLED'
  | 'TYPE_DISABLED'
  | 'CONSENT_INVALID'
  | 'DESTINATION_CHANGED'
  | 'EXPIRED';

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
      // Only arrival notices go to WhatsApp, and only with valid consent.
      if (input.type === 'VISITOR_ENTERED' && this.whatsapp && hasWhatsAppConsent(preferences))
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
            // Binds the delivery to this consent: if the number or consent
            // changes before sending, the delivery is cancelled, never moved.
            ...(channel === 'WHATSAPP' && {
              destinationConsentAt: preferences.whatsappConsentAt,
            }),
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
   * One delivery attempt; never throws. Delivery is at most once per
   * attempt, not exactly once end-to-end: Meta's send endpoint has no
   * idempotency key, so an attempt whose outcome is unknown (timeout, lost
   * response, result not saved) is recorded as UNKNOWN and never resent.
   *
   * 1. Claim: compare-and-set to SENDING. Of any concurrent callers (the
   *    immediate dispatch, sweeps, other instances) exactly one proceeds.
   * 2. Authorize: recipient active, still a member of the organization,
   *    WhatsApp and arrival notices on, and consent valid for the number
   *    the delivery was queued under. Otherwise CANCELLED for good.
   * 3. Send and record ACCEPTED (Meta accepted it, with its message id),
   *    FAILED (definite rejection; rescheduled only if retryable), or
   *    UNKNOWN (ambiguous).
   */
  async deliverWhatsApp(notificationId: string): Promise<void> {
    try {
      const now = new Date();
      const row = await this.prisma.notification.findUnique({ where: { id: notificationId } });
      if (
        !row ||
        row.channel !== 'WHATSAPP' ||
        (row.status !== 'PENDING' && row.status !== 'FAILED') ||
        row.attemptCount >= WHATSAPP_DELIVERY.maxAttempts ||
        (row.scheduledAt && row.scheduledAt > now)
      )
        return;
      const claim = await this.prisma.notification.updateMany({
        where: {
          id: row.id,
          attemptCount: row.attemptCount,
          status: { in: ['PENDING', 'FAILED'] },
        },
        data: {
          status: 'SENDING',
          attemptCount: { increment: 1 },
          scheduledAt: new Date(now.getTime() + WHATSAPP_DELIVERY.leaseSeconds * 1000),
        },
      });
      if (claim.count !== 1) return;
      const attempt = row.attemptCount + 1;

      const finish = (data: Prisma.NotificationUpdateInput) =>
        this.prisma.notification.update({ where: { id: row.id }, data });
      const cancel = (reason: WhatsAppCancelReason) =>
        finish({
          status: 'CANCELLED',
          failureCode: reason,
          failedAt: new Date(),
          scheduledAt: null,
        });

      if (now.getTime() - row.createdAt.getTime() > WHATSAPP_DELIVERY.maxAgeMinutes * 60_000) {
        await cancel('EXPIRED');
        return;
      }
      const authorization = await this.authorizeWhatsApp(row);
      if ('reason' in authorization) {
        await cancel(authorization.reason);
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

      let accepted: { providerMessageId: string | null };
      try {
        accepted = await this.whatsapp!.send({
          toPhoneE164: authorization.phoneE164,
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
            : new WhatsAppDeliveryError('UNEXPECTED', 'ambiguous');
        if (failure.kind === 'ambiguous') {
          await finish({ status: 'UNKNOWN', failureCode: failure.code, scheduledAt: null });
        } else {
          const retry = failure.kind === 'retryable' && attempt < WHATSAPP_DELIVERY.maxAttempts;
          await finish({
            status: 'FAILED',
            failedAt: new Date(),
            failureCode: failure.code,
            scheduledAt: retry
              ? new Date(Date.now() + WHATSAPP_DELIVERY.backoffSeconds[attempt - 1]! * 1000)
              : null,
            ...(!retry && { attemptCount: WHATSAPP_DELIVERY.maxAttempts }),
          });
        }
        // Notification id and code only: never the number or the visitor's name.
        this.logger.warn(`WhatsApp delivery ${row.id} attempt ${attempt}: ${failure.code}`);
        return;
      }
      // If this update fails the row stays SENDING; the sweep turns it into
      // UNKNOWN after the lease instead of sending it again.
      await finish({
        status: 'ACCEPTED',
        sentAt: new Date(),
        providerMessageId: accepted.providerMessageId,
        failureCode: null,
        scheduledAt: null,
      });
    } catch (error) {
      this.logger.error(
        `WhatsApp delivery ${notificationId} could not be processed: ${(error as Error).name}`,
      );
    }
  }

  /**
   * Re-checked before every attempt (initial and retries): authorization
   * and consent may have changed since the entry was queued.
   */
  private async authorizeWhatsApp(
    row: Notification,
  ): Promise<{ phoneE164: string } | { reason: WhatsAppCancelReason }> {
    if (!this.whatsapp || !row.recipientUserId) return { reason: 'WHATSAPP_DISABLED' };
    const user = await this.prisma.user.findUnique({
      where: { id: row.recipientUserId },
      select: {
        status: true,
        memberships: {
          where: { organizationId: row.organizationId, status: 'ACTIVE' },
          select: { id: true },
        },
      },
    });
    if (!user || user.status !== 'ACTIVE') return { reason: 'RECIPIENT_INACTIVE' };
    if (user.memberships.length === 0) return { reason: 'NOT_A_MEMBER' };
    const preferences = await this.getPreferences(row.recipientUserId);
    if (!preferences.whatsappEnabled) return { reason: 'WHATSAPP_DISABLED' };
    if (!this.isTypeEnabled(preferences, row.type)) return { reason: 'TYPE_DISABLED' };
    if (!hasWhatsAppConsent(preferences)) return { reason: 'CONSENT_INVALID' };
    if (
      !row.destinationConsentAt ||
      row.destinationConsentAt.getTime() !== preferences.whatsappConsentAt!.getTime()
    )
      return { reason: 'DESTINATION_CHANGED' };
    return { phoneE164: preferences.whatsappPhoneE164! };
  }

  /**
   * Called periodically by NotificationsWorker: retries due definite
   * retryable failures, and marks attempts whose outcome was lost (still
   * SENDING after the lease) as UNKNOWN for operator review.
   */
  async retryDueWhatsApp(): Promise<number> {
    const now = new Date();
    await this.prisma.notification.updateMany({
      where: { channel: 'WHATSAPP', status: 'SENDING', scheduledAt: { lt: now } },
      data: { status: 'UNKNOWN', failureCode: 'OUTCOME_NOT_RECORDED', scheduledAt: null },
    });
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
    // Already normalized to E.164 by the schema, so "+505 8888-1234" and
    // "+50588881234" are the same destination.
    const phone = whatsappPhone ?? current.whatsappPhoneE164;
    if ((whatsappConsent || flags.whatsappEnabled) && !this.whatsapp)
      throw new BadRequestException('WhatsApp notifications are not available yet.');
    if ((whatsappConsent || flags.whatsappEnabled) && !phone)
      throw new BadRequestException('A WhatsApp number is required.');

    // Consent applies to one number. Fresh consent records that number; a
    // different number without it turns WhatsApp off until consent is given.
    const consent = whatsappConsent
      ? {
          whatsappConsentAt: new Date(),
          whatsappConsentVersion: WHATSAPP_CONSENT_VERSION,
          whatsappConsentPhoneE164: phone,
        }
      : {};
    const consentedPhone = whatsappConsent ? phone : current.whatsappConsentPhoneE164;
    const whatsappEnabled =
      phone !== consentedPhone
        ? false
        : (flags.whatsappEnabled ?? (whatsappConsent ? true : current.whatsappEnabled));

    const merged = {
      inAppEnabled: flags.inAppEnabled ?? current.inAppEnabled,
      visitorRegistered: flags.visitorRegistered ?? current.visitorRegistered,
      visitorEntered: flags.visitorEntered ?? current.visitorEntered,
      visitorExited: flags.visitorExited ?? current.visitorExited,
      whatsappEnabled,
      whatsappPhoneE164: phone,
    };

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
      whatsappEnabled: hasWhatsAppConsent(row) && this.whatsapp !== null,
      whatsappPhone: row.whatsappPhoneE164,
      whatsappAvailable: this.whatsapp !== null,
    };
  }
}
