import { Injectable } from '@nestjs/common';
import type { Prisma } from '@acceso/database';
import type { ListAccessEventsQuery } from '@acceso/validation';
import type {
  AccessEventDto,
  CurrentVisitorDto,
  InvitationType as InvitationTypeDto,
  PaginatedDto,
} from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { buildPaginationMeta, paginationSkip } from '../common/pagination.util.js';

type AccessEventRow = Prisma.AccessEventGetPayload<{
  include: { visitor: true; unit: true; gate: true; invitation: true; guardUser: true };
}>;

/**
 * Bounds how far back GET .../access/current looks for the latest
 * ENTRY/EXIT movement per pass, computed in application code rather than
 * a `DISTINCT ON` query — see currentVisitors() doc comment for why this
 * is an intentional, documented MVP simplification, not an oversight.
 */
const RECENT_MOVEMENT_WINDOW = 500;

@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Tenant-scoped, paginated, filterable access log — ORGANIZATION_ADMIN
   * only, for their own organization (enforced by the controller's
   * OrganizationRolesGuard, not here). Never returns unlimited history;
   * never includes a visitor's document number. See docs/security.md
   * "Admin access log."
   */
  async list(
    organizationId: string,
    query: ListAccessEventsQuery,
  ): Promise<PaginatedDto<AccessEventDto>> {
    const organization = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { timezone: true },
    });
    const where: Prisma.AccessEventWhereInput = { organizationId };

    if (query.gateId) where.gateId = query.gateId;
    if (query.unitId) where.unitId = query.unitId;
    if (query.eventType) where.eventType = query.eventType;
    if (query.search) {
      where.visitor = { fullName: { contains: query.search, mode: 'insensitive' } };
    }
    if (query.from || query.to) {
      where.occurredAt = {
        ...(query.from ? { gte: new Date(query.from) } : {}),
        ...(query.to ? { lte: new Date(query.to) } : {}),
      };
    }

    const [rows, total] = await Promise.all([
      this.prisma.accessEvent.findMany({
        where,
        include: { visitor: true, unit: true, gate: true, invitation: true, guardUser: true },
        orderBy: { occurredAt: 'desc' },
        skip: paginationSkip(query.page, query.limit),
        take: query.limit,
      }),
      this.prisma.accessEvent.count({ where }),
    ]);

    return {
      data: rows.map((row) => this.toDto(row, organization.timezone)),
      pagination: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  /**
   * "Currently inside" derived entirely from AccessEvent history — never
   * a stored, independently-mutable boolean (see docs/database.md
   * "AccessEvent" / docs/security.md "Entry/exit state"). Looks at the
   * most recent RECENT_MOVEMENT_WINDOW ENTRY/EXIT events org-wide,
   * grouped by accessPassId, and keeps whichever movement is latest per
   * pass; a pass whose latest movement is ENTRY (no later EXIT) counts
   * as currently inside.
   *
   * Deliberately app-code grouping rather than a `DISTINCT ON` query:
   * scoped correctness here only needs to be right within a bounded
   * recent window (a visitor whose last movement predates the last 500
   * org-wide movements without ever exiting is a pathological case this
   * MVP endpoint doesn't handle) — see the Phase 6 spec's explicit "keep
   * MVP simple, don't prematurely optimize" guidance. A `DISTINCT ON`
   * raw-SQL version would remove that edge case at the cost of an
   * unbounded full-table scan; that tradeoff is deferred, not silently
   * ignored.
   */
  async currentVisitors(organizationId: string): Promise<CurrentVisitorDto[]> {
    const organization = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { timezone: true },
    });
    const events = await this.prisma.accessEvent.findMany({
      where: { organizationId, eventType: { in: ['ENTRY', 'EXIT'] } },
      orderBy: { occurredAt: 'desc' },
      take: RECENT_MOVEMENT_WINDOW,
      include: { visitor: true, unit: true, gate: true, invitation: true },
    });

    const latestByPass = new Map<string, (typeof events)[number]>();
    for (const event of events) {
      if (!event.accessPassId) continue;
      if (!latestByPass.has(event.accessPassId)) {
        latestByPass.set(event.accessPassId, event);
      }
    }

    return [...latestByPass.values()]
      .filter((event) => event.eventType === 'ENTRY')
      .map((event) => ({
        visitorId: event.visitorId,
        visitorName: event.visitor.fullName,
        organizationTimezone: organization.timezone,
        unitLabel: event.unit.displayName,
        gateName: event.gate.name,
        enteredAt: event.occurredAt.toISOString(),
        passType: (event.invitation?.type ?? 'SINGLE_USE') as InvitationTypeDto,
      }));
  }

  private toDto(row: AccessEventRow, organizationTimezone: string): AccessEventDto {
    return {
      id: row.id,
      occurredAt: row.occurredAt.toISOString(),
      organizationTimezone,
      eventType: row.eventType,
      visitorName: row.visitor.fullName,
      unitLabel: row.unit.displayName,
      gateName: row.gate.name,
      passType: (row.invitation?.type as InvitationTypeDto | undefined) ?? null,
      decisionReason: row.decisionReason,
      guardName: row.guardUser?.fullName ?? null,
    };
  }
}
