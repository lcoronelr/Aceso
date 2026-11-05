import {
  WhatsAppDeliveryError,
  type WhatsAppNotificationProvider,
} from './whatsapp-notification-provider.interface.js';

export interface MetaWhatsAppConfig {
  accessToken: string;
  phoneNumberId: string;
  apiVersion: string;
  /** Approved template names by templateKey. */
  templates: { visitor_entered: string };
  language: string;
  /** Test seam; defaults to global fetch. */
  fetchImpl?: typeof fetch;
}

/** Meta error codes a retry will not fix (recipient, template, or permission problems). */
const PERMANENT_META_ERRORS = new Set([
  100, // invalid parameter
  131008, // required parameter missing
  131009, // parameter value invalid
  131026, // message undeliverable (not a WhatsApp user, old app, ...)
  131047, // re-engagement required
  131051, // unsupported message type
  132000, // template parameter count mismatch
  132001, // template does not exist
  132005, // translated text too long
  132007, // template format character policy
  132012, // template parameter format mismatch
  132015, // template paused
  132016, // template disabled
  132018, // template parameter problem
]);

/**
 * Sends an approved template message through Meta's WhatsApp Business
 * Platform Cloud API: POST https://graph.facebook.com/{version}/{phone-number-id}/messages.
 * Business-initiated messages outside a customer-service window must be
 * templates; this provider only sends templates.
 */
export class MetaWhatsAppCloudProvider implements WhatsAppNotificationProvider {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: MetaWhatsAppConfig) {
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async send(message: Parameters<WhatsAppNotificationProvider['send']>[0]): Promise<void> {
    const url = `https://graph.facebook.com/${this.config.apiVersion}/${this.config.phoneNumberId}/messages`;
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: message.toPhoneE164.replace(/^\+/, ''),
          type: 'template',
          template: {
            name: this.config.templates[message.templateKey],
            language: { code: this.config.language },
            components: [
              {
                type: 'body',
                parameters: message.parameters.map((text) => ({ type: 'text', text })),
              },
            ],
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new WhatsAppDeliveryError('NETWORK', true);
    }
    if (response.ok) return;

    const body = (await response.json().catch(() => null)) as {
      error?: { code?: number };
    } | null;
    const metaCode = body?.error?.code;
    if (metaCode !== undefined) {
      throw new WhatsAppDeliveryError(
        `META_${metaCode}`,
        !PERMANENT_META_ERRORS.has(metaCode) && response.status !== 401 && response.status !== 403,
      );
    }
    throw new WhatsAppDeliveryError(
      `HTTP_${response.status}`,
      response.status === 429 || response.status >= 500,
    );
  }
}
