import { Injectable } from '@nestjs/common';
import { Prisma } from '@acceso/database';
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
 * Row shape returned by the raw `DISTINCT ON` query in currentVisitors().
 * Deliberately narrow — only what CurrentVisitorDto needs — so the raw
 * SQL doesn't have to reason about relation includes.
 */
interface LatestMovementRow {
  visitorId: string;
  visitorFullName: string;
  unitDisplayName: string;
  gateName: string;
  occurredAt: Date;
  eventType: 'ENTRY' | 'EXIT';
  passType: InvitationTypeDto | null;
  vehiclePlate: string | null;
}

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
   * "AccessEvent" / docs/security.md "Entry/exit state").
   *
   * Phase 7: replaces the Phase 6 bounded-500-event application-code
   * window (which silently lost track of a visitor whose last movement
   * predated the window) with a `DISTINCT ON ("accessPassId")` query —
   * for every pass that has ever moved through this organization, take
   * only its single most recent ENTRY/EXIT row, then keep the ones whose
   * latest movement was an ENTRY. This is correct regardless of how many
   * historical AccessEvents the organization has accumulated: Postgres
   * satisfies `DISTINCT ON` + a matching `ORDER BY` from the
   * `[organizationId, accessPassId, occurredAt]` index (see schema.prisma)
   * with an index skip-scan, not a full-table scan, so cost tracks the
   * number of *distinct passes* that have ever moved, not total event
   * volume. Narrowly-scoped, fully-parameterized raw SQL — same
   * justification as SecurityService's atomic redemption UPDATE: Prisma's
   * query builder has no `DISTINCT ON` equivalent.
   */
  async currentVisitors(organizationId: string): Promise<CurrentVisitorDto[]> {
    const organization = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { timezone: true },
    });

    const rows = await this.prisma.$queryRaw<LatestMovementRow[]>(Prisma.sql`
      SELECT DISTINCT ON (ae."accessPassId")
        ae."visitorId"          AS "visitorId",
        v."fullName"            AS "visitorFullName",
        u."displayName"         AS "unitDisplayName",
        g."name"                AS "gateName",
        ae."occurredAt"         AS "occurredAt",
        ae."eventType"          AS "eventType",
        i."type"                AS "passType",
        ap."vehiclePlate"       AS "vehiclePlate"
      FROM "access_events" ae
      JOIN "visitors" v ON v."id" = ae."visitorId"
      JOIN "units" u ON u."id" = ae."unitId"
      JOIN "gates" g ON g."id" = ae."gateId"
      LEFT JOIN "invitations" i ON i."id" = ae."invitationId"
      LEFT JOIN "access_passes" ap ON ap."id" = ae."accessPassId"
      WHERE ae."organizationId" = ${organizationId}
        AND ae."accessPassId" IS NOT NULL
        AND ae."eventType" IN ('ENTRY', 'EXIT')
      ORDER BY ae."accessPassId", ae."occurredAt" DESC
    `);

    return rows
      .filter((row) => row.eventType === 'ENTRY')
      .map((row) => ({
        visitorId: row.visitorId,
        visitorName: row.visitorFullName,
        organizationTimezone: organization.timezone,
        unitLabel: row.unitDisplayName,
        gateName: row.gateName,
        enteredAt: row.occurredAt.toISOString(),
        passType: (row.passType ?? 'SINGLE_USE') as InvitationTypeDto,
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
    };
  }
}
