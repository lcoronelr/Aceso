export interface EmailNotificationMessage {
  to: string;
  idempotencyKey?: string;
  templateKey: string;
  payload: Record<string, unknown>;
}

export interface EmailNotificationProvider {
  send(message: EmailNotificationMessage): Promise<void>;
}

export const EMAIL_NOTIFICATION_PROVIDER = Symbol('EMAIL_NOTIFICATION_PROVIDER');
