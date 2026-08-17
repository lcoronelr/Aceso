export interface EmailNotificationMessage {
  to: string;
  templateKey: string;
  payload: Record<string, unknown>;
}

/**
 * Abstraction boundary so NotificationDispatchService never depends on a
 * specific email vendor. Exactly one implementation exists in Phase 7 —
 * DevEmailNotificationProvider. A real provider (SES, Postmark, Resend,
 * etc.) is future work requiring actual credentials the pilot doesn't
 * have yet; see docs/product.md "Notifications" for what wiring one in
 * would involve. Per the Phase 7 spec: "Do not require a paid provider
 * to complete Phase 7."
 */
export interface EmailNotificationProvider {
  send(message: EmailNotificationMessage): Promise<void>;
}

export const EMAIL_NOTIFICATION_PROVIDER = Symbol('EMAIL_NOTIFICATION_PROVIDER');
