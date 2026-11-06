import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Env } from '@acceso/config';
import { ENV } from '../config/env.module.js';
import { NotificationsService } from './notifications.service.js';

const RETRY_INTERVAL_MS = 30_000;
const PURGE_INTERVAL_MS = 60 * 60_000;

/**
 * In-process timers for WhatsApp retries and retention. Safe with several
 * API instances: each delivery attempt is claimed atomically, and the purge
 * is idempotent. Off under NODE_ENV=test, where tests call the methods
 * directly for deterministic timing.
 */
@Injectable()
export class NotificationsWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('NotificationsWorker');
  private readonly timers: NodeJS.Timeout[] = [];

  constructor(
    private readonly notifications: NotificationsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit(): void {
    if (this.env.NODE_ENV === 'test') return;
    if (this.notifications.whatsappAvailable) {
      this.every(RETRY_INTERVAL_MS, () => this.notifications.retryDueWhatsApp());
    }
    this.every(PURGE_INTERVAL_MS, () => this.notifications.purgeOldWhatsApp());
  }

  onModuleDestroy(): void {
    for (const timer of this.timers) clearInterval(timer);
  }

  private every(intervalMs: number, task: () => Promise<number>): void {
    const timer = setInterval(() => {
      task().catch((error: unknown) =>
        this.logger.error(`Notification maintenance failed: ${(error as Error).name}`),
      );
    }, intervalMs);
    timer.unref();
    this.timers.push(timer);
  }
}
