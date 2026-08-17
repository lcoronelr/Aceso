export type NotificationType =
  'VISITOR_REGISTERED' | 'VISITOR_ENTERED' | 'VISITOR_EXITED' | 'ACCESS_PASS_REVOKED';

/**
 * Not pre-rendered final text — `type` + `payload` are enough for the
 * client to render a localized message. Kept intentionally simple (no
 * separate translation-lookup endpoint): the web app owns a small
 * type -> message-template mapping per locale. See docs/product.md
 * "Notifications."
 */
export interface NotificationDto {
  id: string;
  type: NotificationType;
  payload: Record<string, unknown>;
  organizationTimezone: string;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationPreferencesDto {
  inAppEnabled: boolean;
  emailEnabled: boolean;
  visitorRegistered: boolean;
  visitorEntered: boolean;
  visitorExited: boolean;
}

export interface UnreadNotificationCountDto {
  count: number;
}
