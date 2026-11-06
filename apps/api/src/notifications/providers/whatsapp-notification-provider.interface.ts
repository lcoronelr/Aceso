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
  /**
   * Resolves when the provider accepted the message for processing (not
   * delivery to the phone). Must throw WhatsAppDeliveryError on anything
   * else; never swallow.
   */
  send(message: {
    toPhoneE164: string;
    templateKey: 'visitor_entered';
    /** Template body parameters, in order. */
    parameters: string[];
  }): Promise<{ providerMessageId: string | null }>;
}

/**
 * - `retryable`: definitely not accepted, and a later attempt may succeed
 *   (rate limit, Meta service error, connection refused before sending).
 * - `permanent`: definitely not accepted, and retrying cannot help.
 * - `ambiguous`: the request may have been accepted (timeout or connection
 *   loss after sending, gateway error without a Meta response). Never
 *   resend automatically: Meta offers no idempotency for this endpoint.
 */
export type WhatsAppFailureKind = 'retryable' | 'permanent' | 'ambiguous';

export const WHATSAPP_NOTIFICATION_PROVIDER = Symbol('WHATSAPP_NOTIFICATION_PROVIDER');

/**
 * Safe classification only (e.g. META_131026, HTTP_429, TIMEOUT): never the
 * recipient number, access token, or provider response body.
 */
export class WhatsAppDeliveryError extends Error {
  constructor(
    public readonly code: string,
    public readonly kind: WhatsAppFailureKind,
  ) {
    super(code);
    this.name = 'WhatsAppDeliveryError';
  }
}
