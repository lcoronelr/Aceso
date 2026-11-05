import { Injectable } from '@nestjs/common';
import type { MyGateDto, MyUnitDto, ResidentInvitationPolicyDto } from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { resolveOrganizationPolicy } from '../common/organization-policy.util.js';

/**
 * Backs GET /me/units and GET /me/gates. Scoped entirely by the
 * authenticated user's own id — there is no :organizationId route param
 * to worry about trusting, since "mine" is inherently self-scoped, and a
 * user can have relationships across multiple organizations at once.
 */
@Injectable()
export class MeService {
  constructor(private readonly prisma: PrismaService) {}

  async getMyUnits(userId: string): Promise<MyUnitDto[]> {
    const links = await this.prisma.residentUnitMembership.findMany({
      where: {
        userId,
        status: 'ACTIVE',
        unit: { status: 'ACTIVE' },
        organization: { memberships: { some: { userId, role: 'RESIDENT', status: 'ACTIVE' } } },
      },
      include: { unit: true, organization: true },
      orderBy: { createdAt: 'asc' },
    });

    const policies = new Map<string, ResidentInvitationPolicyDto>();
    for (const organizationId of new Set(links.map((link) => link.organizationId))) {
      const policy = await resolveOrganizationPolicy(this.prisma, organizationId);
      policies.set(organizationId, {
        maxInvitationDurationHours: policy.maxInvitationDurationHours,
        maxFutureInvitationDays: policy.maxFutureInvitationDays,
        allowDayPass: policy.allowDayPass,
        allowRecurringAccess: policy.allowRecurringAccess,
        allowResidentVehiclePlate: policy.allowResidentVehiclePlate,
        maxRecurringDurationDays: policy.maxRecurringDurationDays,
        maxRecurringVisitsCap: policy.maxRecurringVisitsCap,
      });
    }

    return links.map((link) => ({
      unitId: link.unitId,
      organizationId: link.organizationId,
      organizationName: link.organization.name,
      organizationTimezone: link.organization.timezone,
      code: link.unit.code,
      displayName: link.unit.displayName,
      relationshipType: link.relationshipType,
      isPrimary: link.isPrimary,
      invitationPolicy: policies.get(link.organizationId)!,
    }));
  }

  async getMyGates(userId: string): Promise<MyGateDto[]> {
    const links = await this.prisma.guardGateAssignment.findMany({
      where: {
        status: 'ACTIVE',
        gate: { status: 'ACTIVE' },
        membership: { userId, role: 'SECURITY_GUARD', status: 'ACTIVE' },
      },
      include: { gate: true, organization: true },
      orderBy: { createdAt: 'asc' },
    });

    return links.map((link) => ({
      gateId: link.gateId,
      organizationId: link.organizationId,
      organizationName: link.organization.name,
      code: link.gate.code,
      name: link.gate.name,
    }));
  }
}
