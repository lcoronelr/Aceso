/**
 * Architecture only — NOT wired into NotificationDispatchService, and no
 * implementation of this interface exists anywhere in this codebase.
 * NotificationChannel.WHATSAPP exists in the schema so a future
 * integration doesn't require a migration, but no code path ever creates
 * a WHATSAPP Notification row.
 *
 * The product already supports resident-initiated WhatsApp SHARING (the
 * "Compartir por WhatsApp" button on the invitation-detail screen, which
 * opens a wa.me link — a client-side share action, not automated
 * sending). That stays as-is.
 *
 * A real implementation of this interface would call the official Meta
 * WhatsApp Business Platform Cloud API (https://developers.facebook.com/
 * docs/whatsapp/cloud-api) using a verified business phone number and a
 * permanent access token issued through a Meta Business account —
 * credentials this pilot does not have. Per the Phase 7 spec: no
 * scraping, no unofficial WhatsApp automation, no browser bots. Do not
 * implement this interface without those real, lawfully-obtained
 * credentials.
 */
export interface WhatsAppNotificationProvider {
  send(message: {
    toPhoneE164: string;
    templateKey: string;
    payload: Record<string, unknown>;
  }): Promise<void>;
}
