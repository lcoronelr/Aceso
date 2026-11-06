import { Injectable } from '@nestjs/common';
import { Prisma } from '@acceso/database';
import type { ListAccessEventsQuery } from '@acceso/validation';
import type {
  AccessEventDto,
  CurrentVisitorDto,
  InvitationType as InvitationTypeDto,
  ManualEntryReason,
  PaginatedDto,
} from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { buildPaginationMeta, paginationSkip } from '../common/pagination.util.js';
import { startOfTodayUtc } from '../common/timezone.util.js';

type AccessEventRow = Prisma.AccessEventGetPayload<{
  include: { visitor: true; unit: true; gate: true; invitation: true; guardUser: true };
}>;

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
    if (query.visitorId) where.visitorId = query.visitorId;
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
   * "Who entered today," derived entirely from AccessEvent history —
   * never a stored, independently-mutable boolean (see docs/database.md
   * "AccessEvent" / docs/security.md "Entry/exit state").
   *
   * Previously "currently inside" (latest movement per pass is ENTRY,
   * i.e. entered and not yet exited). That stopped being meaningful once
   * guard-facing EXIT scanning was removed from the product: with no
   * code path left that ever creates an EXIT AccessEvent, the old query
   * would keep returning every visitor who has ever entered, forever, an
   * unbounded and increasingly wrong list. "Entered today" (the
   * organization's own calendar day, via startOfTodayUtc — never the
   * server's or UTC's) is the meaningful equivalent under an entry-only
   * model.
   */
  async currentVisitors(organizationId: string): Promise<CurrentVisitorDto[]> {
    const organization = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { timezone: true },
    });

    const rows = await this.prisma.accessEvent.findMany({
      where: {
        organizationId,
        eventType: { in: ['ENTRY', 'MANUAL_ENTRY'] },
        occurredAt: { gte: startOfTodayUtc(organization.timezone) },
      },
      include: { visitor: true, unit: true, gate: true, invitation: true },
      orderBy: { occurredAt: 'desc' },
    });

    return rows.map((row) => ({
      visitorId: row.visitorId,
      visitorName: row.visitor.fullName,
      organizationTimezone: organization.timezone,
      unitLabel: row.unit.displayName,
      gateName: row.gate.name,
      enteredAt: row.occurredAt.toISOString(),
      passType: ((row.invitation?.type as InvitationTypeDto | undefined) ??
        'SINGLE_USE') as InvitationTypeDto,
      vehiclePlate: row.vehiclePlate,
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
      ...entryMethodOf(row.metadata),
    };
  }
}

/** See SecurityService.confirmManualEntry: lookup entries carry this metadata. */
export function entryMethodOf(
  metadata: unknown,
): Pick<AccessEventDto, 'entryMethod' | 'manualReason'> {
  const value = (metadata ?? {}) as { method?: string; reason?: ManualEntryReason };
  return value.method === 'MANUAL_LOOKUP'
    ? { entryMethod: 'MANUAL_LOOKUP', manualReason: value.reason ?? 'OTHER' }
    : { entryMethod: 'QR', manualReason: null };
}
