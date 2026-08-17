import { Injectable, Logger } from '@nestjs/common';
import type {
  EmailNotificationMessage,
  EmailNotificationProvider,
} from './email-notification-provider.interface.js';

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '[invalid-email]';
  return `${local.slice(0, 1)}***@${domain}`;
}

/**
 * The only EmailNotificationProvider implementation in Phase 7 — no real
 * vendor is configured for the pilot. Never actually sends anything;
 * logs only safe metadata (masked recipient, templateKey — never the
 * rendered body, which could contain a visitor's full name/document
 * hints) and keeps an in-memory buffer of captured messages so
 * integration tests can assert "an email would have been sent" without a
 * real mail server. The buffer is intentionally unbounded-but-process-
 * local: it never touches the database and resets on restart.
 */
@Injectable()
export class DevEmailNotificationProvider implements EmailNotificationProvider {
  private readonly logger = new Logger('DevEmailProvider');
  private readonly captured: EmailNotificationMessage[] = [];

  async send(message: EmailNotificationMessage): Promise<void> {
    this.captured.push(message);
    this.logger.log(`[dev-email] would send "${message.templateKey}" to ${maskEmail(message.to)}`);
    await Promise.resolve();
  }

  /** Test-only: inspect what would have been sent. */
  getCaptured(): readonly EmailNotificationMessage[] {
    return this.captured;
  }

  /** Test-only: reset the buffer between test cases. */
  reset(): void {
    this.captured.length = 0;
  }
}
