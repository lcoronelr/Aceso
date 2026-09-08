import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, Visitor } from '@acceso/database';
import type { ListVisitorsQuery } from '@acceso/validation';
import type { PaginatedDto, VisitorDetailDto, VisitorDto } from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../access/access.service.js';
import { buildPaginationMeta, paginationSkip } from '../common/pagination.util.js';

interface ActorContext {
  userId: string;
  ipAddress?: string | null;
  requestId?: string | null;
}

const RECENT_EVENTS_LIMIT = 5;

/**
 * Admin-facing visitor directory — the missing half of blocklist
 * enforcement. `Visitor.status = BLOCKED` has been checked at
 * scan/entry time since access-decision.util.ts existed
 * (VISITOR_BLOCKED, denied before pass-time validity); this is the
 * first place anything can ever set it.
 */
@Injectable()
export class VisitorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly accessService: AccessService,
  ) {}

  async list(organizationId: string, query: ListVisitorsQuery): Promise<PaginatedDto<VisitorDto>> {
    const where: Prisma.VisitorWhereInput = {
      organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search ? { fullName: { contains: query.search, mode: 'insensitive' } } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.visitor.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: paginationSkip(query.page, query.limit),
        take: query.limit,
      }),
      this.prisma.visitor.count({ where }),
    ]);

    return {
      data: rows.map((row) => this.toDto(row)),
      pagination: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async getDetail(organizationId: string, visitorId: string): Promise<VisitorDetailDto> {
    const visitor = await this.prisma.visitor.findFirst({
      where: { id: visitorId, organizationId },
    });
    if (!visitor) {
      throw new NotFoundException('Visitor not found.');
    }

    const recentEvents = await this.accessService.list(organizationId, {
      page: 1,
      limit: RECENT_EVENTS_LIMIT,
      visitorId,
    });

    return { ...this.toDto(visitor), recentEvents: recentEvents.data };
  }

  async updateStatus(
    organizationId: string,
    visitorId: string,
    status: 'ACTIVE' | 'BLOCKED',
    actor: ActorContext,
  ): Promise<VisitorDetailDto> {
    // organizationId scoped directly in the WHERE — never a
    // lookup-then-check — so this can only ever touch a visitor
    // belonging to the caller's own organization.
    const result = await this.prisma.visitor.updateMany({
      where: { id: visitorId, organizationId },
      data: { status },
    });
    if (result.count === 0) {
      throw new NotFoundException('Visitor not found.');
    }

    await this.audit.record({
      organizationId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'VISITOR_STATUS_UPDATED',
      targetType: 'Visitor',
      targetId: visitorId,
      metadata: { status },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return this.getDetail(organizationId, visitorId);
  }

  private toDto(visitor: Visitor): VisitorDto {
    return {
      id: visitor.id,
      fullName: visitor.fullName,
      phone: visitor.phone,
      status: visitor.status,
      createdAt: visitor.createdAt.toISOString(),
    };
  }
}
