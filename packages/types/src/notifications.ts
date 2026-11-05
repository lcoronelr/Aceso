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
  visitorRegistered: boolean;
  visitorEntered: boolean;
  /**
   * @deprecated Exit scanning was removed, so this never fires. Kept in the
   * API and database for compatibility; not shown in the UI.
   */
  visitorExited: boolean;
  /** Opt-in arrival notices by WhatsApp. */
  whatsappEnabled: boolean;
  whatsappPhone: string | null;
  /** False while the deployment has no WhatsApp Business configuration. */
  whatsappAvailable: boolean;
}

export interface UnreadNotificationCountDto {
  count: number;
}
