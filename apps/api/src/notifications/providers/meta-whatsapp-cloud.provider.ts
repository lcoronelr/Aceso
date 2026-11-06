import {
  WhatsAppDeliveryError,
  type WhatsAppFailureKind,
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

/**
 * Meta error codes whose documented action is to try again later (rate
 * limits and service errors). Every other code means the message was not
 * sent and retrying the same request cannot help. Source: WhatsApp Cloud
 * API error codes, developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes
 */
const RETRYABLE_META_ERRORS = new Set([1, 2, 4, 80007, 130429, 131000, 131016, 131056, 133004]);

/** Network failures that happen before the request can reach Meta. */
const NOT_SENT_NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

function networkFailure(error: unknown): WhatsAppDeliveryError {
  const cause = (error as { cause?: { code?: string } } | null)?.cause;
  if (cause?.code && NOT_SENT_NETWORK_CODES.has(cause.code)) {
    return new WhatsAppDeliveryError(`NETWORK_${cause.code}`, 'retryable');
  }
  // Timeout, reset, or closed socket: Meta may already have the message.
  const timedOut = (error as { name?: string } | null)?.name === 'TimeoutError';
  return new WhatsAppDeliveryError(timedOut ? 'TIMEOUT' : 'CONNECTION_LOST', 'ambiguous');
}

/**
 * Sends an approved template message through Meta's WhatsApp Business
 * Platform Cloud API: POST https://graph.facebook.com/{version}/{phone-number-id}/messages.
 * A 200 means Meta *accepted* the message for processing (message_status
 * "accepted"), not that it reached the phone; delivery is only reported by
 * status webhooks, which this pilot does not consume.
 */
export class MetaWhatsAppCloudProvider implements WhatsAppNotificationProvider {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: MetaWhatsAppConfig) {
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async send(
    message: Parameters<WhatsAppNotificationProvider['send']>[0],
  ): Promise<{ providerMessageId: string | null }> {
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
    } catch (error) {
      throw networkFailure(error);
    }

    const body = (await response.json().catch(() => null)) as {
      messages?: { id?: string }[];
      error?: { code?: number };
    } | null;
    if (response.ok) {
      return { providerMessageId: body?.messages?.[0]?.id ?? null };
    }

    const metaCode = body?.error?.code;
    if (typeof metaCode === 'number') {
      // A Meta error response: the message was definitely not accepted.
      throw new WhatsAppDeliveryError(
        `META_${metaCode}`,
        RETRYABLE_META_ERRORS.has(metaCode) ? 'retryable' : 'permanent',
      );
    }
    // No Meta error body: a 429 is a definite rejection; a bare 5xx (e.g. a
    // gateway timeout) may have been processed upstream.
    const kind: WhatsAppFailureKind =
      response.status === 429 ? 'retryable' : response.status >= 500 ? 'ambiguous' : 'permanent';
    throw new WhatsAppDeliveryError(`HTTP_${response.status}`, kind);
  }
}
