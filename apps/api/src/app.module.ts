import { Module } from '@nestjs/common';
import { EnvModule } from './config/env.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './redis/redis.module.js';
import { HealthModule } from './health/health.module.js';

@Module({
  imports: [EnvModule, PrismaModule, RedisModule, HealthModule],
})
export class AppModule {}
