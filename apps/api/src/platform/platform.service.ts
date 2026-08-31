import { Injectable } from '@nestjs/common';
import type { CreateOrganizationRequest } from '@acceso/validation';
import type { CreateOrganizationResponseDto, PlatformOrganizationSummaryDto } from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ProvisioningService } from '../provisioning/provisioning.service.js';
import { OrganizationAdminEmailExistsException } from '../common/exceptions/app-exception.js';
import { startOfTodayUtc } from '../common/timezone.util.js';

export interface CreateOrganizationActor {
  userId: string;
  ipAddress?: string | null;
  requestId?: string | null;
}

@Injectable()
export class PlatformService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly provisioning: ProvisioningService,
  ) {}

  /**
   * The one write this board makes: a brand-new tenant plus its first
   * ORGANIZATION_ADMIN, reusing ProvisioningService's activation-link
   * mechanism (see its doc comment — no email provider exists yet, so the
   * raw activation URL comes back in the response for the super admin to
   * copy and send). Deliberately still narrow — this creates the org
   * shell and its first admin only, nothing about an individual condo's
   * units/gates/residents, keeping this controller's "no write endpoints
   * for managing individual condos" invariant intact.
   *
   * Unlike ProvisioningService's resident/guard callers, this rejects an
   * adminEmail that already belongs to an existing User rather than
   * silently attaching an ORGANIZATION_ADMIN membership to whatever
   * account already holds it — checked, and the organization not
   * created, before any row is written. Onboarding a new organization is
   * expected to create a dedicated identity for its admin; a same-person
   * multi-organization identity is a resident/guard convenience, not
   * something a platform super admin should be able to trigger for a
   * condo they don't otherwise control by simply typing a matching
   * email. See OrganizationAdminEmailExistsException and
   * docs/security.md.
   */
  async createOrganization(
    body: CreateOrganizationRequest,
    actor: CreateOrganizationActor,
  ): Promise<CreateOrganizationResponseDto> {
    const existingUser = await this.prisma.user.findUnique({ where: { email: body.adminEmail } });
    if (existingUser) {
      throw new OrganizationAdminEmailExistsException();
    }

    const organization = await this.prisma.organization.create({
      data: {
        name: body.name,
        timezone: body.timezone,
      },
    });

    await this.audit.record({
      organizationId: organization.id,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'ORGANIZATION_CREATED',
      targetType: 'Organization',
      targetId: organization.id,
      metadata: { name: organization.name },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    const provisioned = await this.provisioning.provisionMembership({
      organizationId: organization.id,
      email: body.adminEmail,
      fullName: body.adminFullName,
      role: 'ORGANIZATION_ADMIN',
      actorUserId: actor.userId,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return {
      organization: {
        id: organization.id,
        name: organization.name,
        timezone: organization.timezone,
        unitsCount: 0,
        residentsCount: 0,
        guardsCount: 0,
        entriesToday: 0,
      },
      admin: { fullName: provisioned.user.fullName, email: provisioned.user.email },
      activation: this.provisioning.toActivationInfoDto(provisioned.activation),
    };
  }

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
