import { Injectable, Logger } from '@nestjs/common';
import type {
  EmailNotificationMessage,
  EmailNotificationProvider,
} from './email-notification-provider.interface.js';

interface RenderedEmail {
  subject: string;
  html: string;
}

const BRAND_WRAPPER_START =
  '<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;">' +
  '<div style="background:#0f172a;color:#f8fafc;padding:16px 20px;border-radius:12px 12px 0 0;font-weight:700;font-size:18px;">Acceso</div>' +
  '<div style="border:1px solid #e2e8f0;border-top:none;border-radius:0 0 12px 12px;padding:20px;color:#0f172a;font-size:14px;line-height:1.5;">';
const BRAND_WRAPPER_END = '</div></div>';

/**
 * Renders each templateKey to a subject + minimal inline-styled HTML
 * body. No template-rendering library — there are only a handful of
 * templates (the outbox-driven notification types plus account
 * activation), so a plain switch is clearer than adding a dependency.
 * String values from `payload` are safe to interpolate directly: every
 * call site building this payload (visitor-registration.service.ts,
 * security.service.ts, access-passes.service.ts, provisioning.service.ts)
 * passes only small, structured, pre-approved fields — never a raw
 * request body — same "never widen what ends up in a payload" rule
 * documented in docs/security.md "Notification reliability."
 */
export function escapeEmailHtml(value: unknown): string {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!,
  );
}

function renderTemplate(templateKey: string, payload: Record<string, unknown>): RenderedEmail {
  const body = (() => {
    switch (templateKey) {
      case 'visitor_registered':
        return {
          subject: `${escapeEmailHtml(payload.visitorName)} se registró para tu invitación`,
          content: `<p><strong>${escapeEmailHtml(payload.visitorName)}</strong> completó su registro para <strong>${escapeEmailHtml(payload.unitLabel)}</strong>.</p>`,
        };
      case 'visitor_entered':
        return {
          subject: `${escapeEmailHtml(payload.visitorName)} entró por ${escapeEmailHtml(payload.gateName)}`,
          content: `<p><strong>${escapeEmailHtml(payload.visitorName)}</strong> entró por <strong>${escapeEmailHtml(payload.gateName)}</strong>.</p>`,
        };
      case 'access_pass_revoked':
        return {
          subject: 'Un pase de acceso fue revocado',
          content: `<p>El pase de acceso de <strong>${escapeEmailHtml(payload.visitorName)}</strong> fue revocado.</p>`,
        };
      case 'account_activation':
        return {
          subject: 'Activa tu cuenta de Acceso',
          content:
            `<p>Te invitaron a <strong>${escapeEmailHtml(payload.organizationName ?? 'tu comunidad')}</strong> en Acceso. Abrí el enlace para crear tu contraseña o iniciar sesión con tu cuenta existente y aceptar el acceso.</p>` +
            `<p><a href="${escapeEmailHtml(payload.activationUrl)}" style="color:#0f172a;font-weight:600;">Revisar invitación</a></p>` +
            `<p style="color:#64748b;font-size:12px;">El enlace vence en 7 días. Si no esperabas este correo, podés ignorarlo.</p>`,
        };
      default:
        return {
          subject: 'Tienes una nueva notificación de Acceso',
          content: '<p>Tienes una nueva notificación. Ingresa a la aplicación para verla.</p>',
        };
    }
  })();

  return {
    subject: body.subject,
    html: `${BRAND_WRAPPER_START}${body.content}${BRAND_WRAPPER_END}`,
  };
}

/**
 * Real email delivery via Resend's HTTP API — no SDK dependency, it's
 * one POST. Registered at EMAIL_NOTIFICATION_PROVIDER only when
 * env.EMAIL_PROVIDER === 'resend' and both RESEND_API_KEY/EMAIL_FROM
 * are set (see notifications.module.ts); DevEmailNotificationProvider
 * remains the default everywhere else so local dev/CI never need a
 * real key.
 *
 * Must throw on any non-2xx response, never swallow — the interface's
 * doc comment and NotificationsService.dispatch both depend on that:
 * dispatch's catch block is what actually marks the Notification row
 * FAILED and increments attemptCount. Swallowing errors here would
 * make every send look like a silent success in the outbox.
 */
@Injectable()
export class ResendEmailNotificationProvider implements EmailNotificationProvider {
  private readonly logger = new Logger('ResendEmailProvider');

  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async send(message: EmailNotificationMessage): Promise<void> {
    const { subject, html } = renderTemplate(message.templateKey, message.payload);

    const response = await fetch('https://api.resend.com/emails', {
      signal: AbortSignal.timeout(10_000),
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        ...(message.idempotencyKey ? { 'Idempotency-Key': message.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: this.from,
        to: message.to,
        subject,
        html,
      }),
    });

    if (!response.ok) {
      // Never include the response body in the thrown message — it may
      // echo back the recipient address; the truncated message already
      // lands in Notification.failureCode (see dispatch()).
      throw new Error(`Resend API responded with ${response.status}`);
    }

    const receipt = (await response.json()) as { id?: unknown };
    if (typeof receipt.id !== 'string' || !receipt.id)
      throw new Error('Resend returned an invalid receipt.');
    this.logger.log(`Submitted "${message.templateKey}" via Resend.`);
  }
}
