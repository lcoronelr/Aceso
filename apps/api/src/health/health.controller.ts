import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import type { HealthCheckResult } from '@acceso/types';
import { Public } from '../common/decorators/public.decorator.js';
import { PrismaHealthIndicator } from './prisma.health-indicator.js';
import { RedisHealthIndicator } from './redis.health-indicator.js';

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly prismaIndicator: PrismaHealthIndicator,
    private readonly redisIndicator: RedisHealthIndicator,
  ) {}

  /**
   * Liveness only: proves the process is up and able to respond. Must not
   * depend on Postgres/Redis, so an orchestrator can tell "process is
   * hung" apart from "a dependency is degraded" (see /health/ready).
   * Public: orchestrators probe this without credentials.
   */
  @Public()
  @Get()
  liveness(): HealthCheckResult {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }

  /**
   * Readiness: verifies the dependencies the API actually needs to serve
   * traffic. Returns a non-2xx status via Terminus when any check fails.
   */
  @Public()
  @Get('ready')
  @HealthCheck()
  readiness() {
    return this.health.check([
      () => this.prismaIndicator.isHealthy('database'),
      () => this.redisIndicator.isHealthy('redis'),
    ]);
  }
}
