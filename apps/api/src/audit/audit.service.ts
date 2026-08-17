import { Injectable, Logger } from '@nestjs/common';
import { redactSensitiveData } from '@acceso/security';
import type { ListAuditEventsQuery } from '@acceso/validation';
import type { AuditEventDto, PaginatedDto } from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { buildPaginationMeta, paginationSkip } from '../common/pagination.util.js';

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

  /**
   * Organization-admin-facing view — tenant-scoped by construction
   * (`organizationId` is always in the WHERE clause, never optional),
   * so this can never return another organization's events or the
   * platform-wide events that carry `organizationId: null` (platform
   * super-admin actions, cross-tenant provisioning). Metadata was
   * already redacted at write time by `record()`; this is read-only.
   */
  async list(
    organizationId: string,
    query: ListAuditEventsQuery,
  ): Promise<PaginatedDto<AuditEventDto>> {
    const where = { organizationId, ...(query.action ? { action: query.action } : {}) };

    const [rows, total] = await Promise.all([
      this.prisma.auditEvent.findMany({
        where,
        include: { actor: true },
        orderBy: { createdAt: 'desc' },
        skip: paginationSkip(query.page, query.limit),
        take: query.limit,
      }),
      this.prisma.auditEvent.count({ where }),
    ]);

    return {
      data: rows.map((row) => ({
        id: row.id,
        actorType: row.actorType as 'USER' | 'SYSTEM',
        actorName: row.actor?.fullName ?? null,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        metadata: row.metadata as Record<string, unknown> | null,
        createdAt: row.createdAt.toISOString(),
      })),
      pagination: buildPaginationMeta(query.page, query.limit, total),
    };
  }
}
