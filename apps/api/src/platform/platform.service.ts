import { Injectable } from '@nestjs/common';
import type { PlatformOrganizationSummaryDto } from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { startOfTodayUtc } from '../common/timezone.util.js';

@Injectable()
export class PlatformService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * One row per organization on the platform — deliberately only counts,
   * same "avoid vanity analytics / no unbounded queries" principle as
   * OrganizationSettingsService.getDashboardSummary. "Entries today" is
   * computed per organization in *that organization's own* IANA
   * timezone (via startOfTodayUtc), not a single global cutoff — two
   * condos in different timezones don't share the same "today," the
   * same reasoning that made AccessService.currentVisitors timezone-aware
   * per organization rather than server-wide.
   */
  async listOrganizations(): Promise<PlatformOrganizationSummaryDto[]> {
    const organizations = await this.prisma.organization.findMany({
      select: { id: true, name: true, timezone: true },
      orderBy: { name: 'asc' },
    });

    const [unitCounts, residentCounts, guardCounts] = await Promise.all([
      this.prisma.unit.groupBy({ by: ['organizationId'], _count: { _all: true } }),
      this.prisma.organizationMembership.groupBy({
        by: ['organizationId'],
        where: { role: 'RESIDENT' },
        _count: { _all: true },
      }),
      this.prisma.organizationMembership.groupBy({
        by: ['organizationId'],
        where: { role: 'SECURITY_GUARD' },
        _count: { _all: true },
      }),
    ]);

    const unitCountByOrg = new Map(unitCounts.map((row) => [row.organizationId, row._count._all]));
    const residentCountByOrg = new Map(
      residentCounts.map((row) => [row.organizationId, row._count._all]),
    );
    const guardCountByOrg = new Map(
      guardCounts.map((row) => [row.organizationId, row._count._all]),
    );

    // One small, indexed COUNT per organization — bounded by the number of
    // organizations on the platform, not by event volume, so this stays
    // cheap regardless of how much access-event history accumulates.
    const entriesTodayByOrg = await Promise.all(
      organizations.map((org) =>
        this.prisma.accessEvent.count({
          where: {
            organizationId: org.id,
            eventType: 'ENTRY',
            occurredAt: { gte: startOfTodayUtc(org.timezone) },
          },
        }),
      ),
    );

    return organizations.map((org, index) => ({
      id: org.id,
      name: org.name,
      timezone: org.timezone,
      unitsCount: unitCountByOrg.get(org.id) ?? 0,
      residentsCount: residentCountByOrg.get(org.id) ?? 0,
      guardsCount: guardCountByOrg.get(org.id) ?? 0,
      entriesToday: entriesTodayByOrg[index] ?? 0,
    }));
  }
}
