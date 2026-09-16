import { ConflictException, Injectable } from '@nestjs/common';
import type { CreateOrganizationRequest, InviteAdministratorRequest } from '@acceso/validation';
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

  async createOrganization(
    body: CreateOrganizationRequest,
    actor: CreateOrganizationActor,
  ): Promise<CreateOrganizationResponseDto> {
    const result = await this.prisma
      .$transaction(async (tx) => {
        const existing = await tx.user.findUnique({ where: { email: body.adminEmail } });
        if (existing && body.adminAccountMode !== 'EXISTING')
          throw new OrganizationAdminEmailExistsException();
        if (!existing && body.adminAccountMode === 'EXISTING')
          throw new ConflictException(
            'No existing account matches this email. Choose a new account.',
          );
        const organization = await tx.organization.create({
          data: { name: body.name, timezone: body.timezone },
        });
        const provisioned = await this.provisioning.provisionInTransaction(tx, {
          organizationId: organization.id,
          email: body.adminEmail,
          fullName: body.adminFullName,
          role: 'ORGANIZATION_ADMIN',
          actorUserId: actor.userId,
        });
        return { organization, provisioned };
      })
      .catch((error: unknown) => {
        if (typeof error === 'object' && error && 'code' in error && error.code === 'P2002')
          throw new ConflictException('This account was just created. Refresh before retrying.');
        throw error;
      });
    await this.audit.record({
      organizationId: result.organization.id,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'ORGANIZATION_CREATED',
      targetType: 'Organization',
      targetId: result.organization.id,
      metadata: { name: result.organization.name },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });
    await this.provisioning.completeProvision(result.provisioned, {
      organizationId: result.organization.id,
      actorUserId: actor.userId,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });
    return {
      organization: {
        ...result.organization,
        unitsCount: 0,
        residentsCount: 0,
        guardsCount: 0,
        entriesToday: 0,
      },
      admin: { fullName: result.provisioned.user.fullName, email: result.provisioned.user.email },
      activation: this.provisioning.toActivationInfoDto(result.provisioned.activation),
    };
  }

  async inviteAdministrator(
    organizationId: string,
    body: InviteAdministratorRequest,
    actorUserId: string,
  ) {
    const existing = await this.prisma.user.findUnique({ where: { email: body.adminEmail } });
    if (existing && body.adminAccountMode !== 'EXISTING')
      throw new OrganizationAdminEmailExistsException();
    if (!existing && body.adminAccountMode === 'EXISTING')
      throw new ConflictException('No existing account matches this email.');
    const result = await this.provisioning.provisionMembership({
      organizationId,
      email: body.adminEmail,
      fullName: body.adminFullName,
      role: 'ORGANIZATION_ADMIN',
      actorUserId,
    });
    return this.provisioning.toActivationInfoDto(result.activation);
  }

  listAdminInvitations(organizationId: string) {
    return this.provisioning.listAdminInvitations(organizationId);
  }
  manageAdminInvitation(
    organizationId: string,
    membershipId: string,
    action: 'resend' | 'revoke',
    actorId: string,
  ) {
    return this.provisioning.manageAdminInvitation(organizationId, membershipId, action, actorId);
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
