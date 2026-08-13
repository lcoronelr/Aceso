import { Injectable } from '@nestjs/common';
import { HealthCheckError, HealthIndicator, type HealthIndicatorResult } from '@nestjs/terminus';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class PrismaHealthIndicator extends HealthIndicator {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    try {
      // A trivial read/write round trip, not just SELECT 1, so readiness
      // actually proves the schema/migrations are usable, not merely that
      // a TCP connection is open.
      await this.prisma.healthCheck.create({ data: {} });
      return this.getStatus(key, true);
    } catch (error) {
      const status = this.getStatus(key, false, { message: (error as Error).message });
      // Terminus only marks a check as failed when the indicator throws;
      // a resolved promise is always treated as "up" regardless of its
      // status field.
      throw new HealthCheckError('Prisma health check failed', status);
    }
  }
}
