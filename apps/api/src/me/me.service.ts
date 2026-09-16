import { Injectable } from '@nestjs/common';
import type { MyGateDto, MyUnitDto } from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';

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

    return links.map((link) => ({
      unitId: link.unitId,
      organizationId: link.organizationId,
      organizationName: link.organization.name,
      organizationTimezone: link.organization.timezone,
      code: link.unit.code,
      displayName: link.unit.displayName,
      relationshipType: link.relationshipType,
      isPrimary: link.isPrimary,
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
