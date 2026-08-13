import { Injectable, Logger } from '@nestjs/common';
import { redactSensitiveData } from '@acceso/security';
import { PrismaService } from '../prisma/prisma.service.js';

export interface AuditEventInput {
  organizationId?: string | null;
  actorType: 'USER' | 'SYSTEM';
  actorId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  requestId?: string | null;
}

/**
 * Append-only audit trail for security-sensitive actions (docs/security.md).
 * Metadata is redacted before it ever reaches the database or a log line —
 * defense in depth against a call site accidentally passing a secret.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger('Audit');

  constructor(private readonly prisma: PrismaService) {}

  async record(input: AuditEventInput): Promise<void> {
    const metadata = input.metadata ? (redactSensitiveData(input.metadata) as object) : undefined;

    try {
      await this.prisma.auditEvent.create({
        data: {
          organizationId: input.organizationId ?? null,
          actorType: input.actorType,
          actorId: input.actorId ?? null,
          action: input.action,
          targetType: input.targetType ?? null,
          targetId: input.targetId ?? null,
          metadata,
          ipAddress: input.ipAddress ?? null,
          requestId: input.requestId ?? null,
        },
      });
    } catch (error) {
      // Audit logging must never take down the request it's observing.
      // Losing an audit row is bad; a 500 on a successful login because
      // the audit write hiccuped is worse.
      this.logger.error(
        `Failed to record audit event "${input.action}": ${(error as Error).message}`,
      );
    }
  }
}
