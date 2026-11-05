/**
 * WhatsApp delivery for arrival notices. The only implementation is
 * MetaWhatsAppCloudProvider: Meta's official WhatsApp Business Platform
 * Cloud API, bound only when WHATSAPP_PROVIDER=meta and its credentials
 * are configured (see notifications.module.ts and docs/whatsapp-setup.md).
 * No scraping, unofficial clients, or browser automation — ever.
 *
 * The resident-initiated "Compartir por WhatsApp" share button (a wa.me
 * link the resident opens themselves) is unrelated and stays as-is.
 */
export interface WhatsAppNotificationProvider {
  /** Must throw WhatsAppDeliveryError on any failure; never swallow. */
  send(message: {
    toPhoneE164: string;
    templateKey: 'visitor_entered';
    /** Template body parameters, in order. */
    parameters: string[];
  }): Promise<void>;
}

export const WHATSAPP_NOTIFICATION_PROVIDER = Symbol('WHATSAPP_NOTIFICATION_PROVIDER');

/**
 * Safe classification only (e.g. META_131026, HTTP_429, NETWORK): never the
 * recipient number, access token, or provider response body.
 */
export class WhatsAppDeliveryError extends Error {
  constructor(
    public readonly code: string,
    /** False for errors a retry cannot fix (bad number, template rejected). */
    public readonly retryable: boolean,
  ) {
    super(code);
    this.name = 'WhatsAppDeliveryError';
  }
}
