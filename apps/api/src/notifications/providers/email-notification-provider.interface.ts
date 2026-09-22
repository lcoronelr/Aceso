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

/** Safe classification only: never expose provider response bodies or recipient addresses. */
export class EmailDeliveryError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'EmailDeliveryError';
  }
}
