import { Global, Inject, Module, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { ENV } from '../config/env.module.js';
import type { Env } from '@acceso/config';
import { REDIS_CLIENT } from './redis.constants.js';
import { RateLimiterService } from './rate-limiter.service.js';

export { REDIS_CLIENT };

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ENV],
      useFactory: (env: Env) =>
        new Redis(env.REDIS_URL, {
          // Fail fast instead of buffering commands indefinitely against a
          // dead Redis instance during local dev / CI.
          maxRetriesPerRequest: 2,
          lazyConnect: false,
        }),
    },
    RateLimiterService,
  ],
  exports: [REDIS_CLIENT, RateLimiterService],
})
export class RedisModule implements OnModuleDestroy {
  constructor(@Inject(REDIS_CLIENT) private readonly client: Redis) {}

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }
}
