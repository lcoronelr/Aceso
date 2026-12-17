import { mkdir, lstat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  EmailDeliveryError,
  type EmailNotificationMessage,
  type EmailNotificationProvider,
} from './email-notification-provider.interface.js';

/** Private operator mailbox. No network delivery and no token-bearing log output. */
export class ManualEmailNotificationProvider implements EmailNotificationProvider {
  constructor(private readonly directory: string) {}

  async send(message: EmailNotificationMessage): Promise<void> {
    try {
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      const directory = await lstat(this.directory);
      if (
        !directory.isDirectory() ||
        directory.isSymbolicLink() ||
        (directory.mode & 0o077) !== 0
      ) {
        throw new Error('Outbox must be an owner-only directory.');
      }
      await writeFile(
        join(this.directory, `${randomUUID()}.json`),
        JSON.stringify(
          {
            createdAt: new Date().toISOString(),
            ...message,
          },
          null,
          2,
        ) + '\n',
        { flag: 'wx', mode: 0o600 },
      );
    } catch {
      throw new EmailDeliveryError('MANUAL_OUTBOX_UNAVAILABLE');
    }
  }
}
