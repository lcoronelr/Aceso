import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, ResidentRelationshipType } from '@acceso/database';
import type { ListResidentsQuery, ProvisionResidentRequest } from '@acceso/validation';
import type {
  ActivationInfoDto,
  PaginatedDto,
  ProvisionResidentResponseDto,
  ResidentMembershipDto,
  UnitAssignmentSummaryDto,
} from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  ProvisioningService,
  type ProvisionOptions,
} from '../provisioning/provisioning.service.js';
import { buildPaginationMeta, paginationSkip } from '../common/pagination.util.js';

interface ActorContext {
  userId: string;
  ipAddress?: string | null;
  requestId?: string | null;
}

type MembershipWithUser = Prisma.OrganizationMembershipGetPayload<{ include: { user: true } }>;
type UnitLink = Prisma.ResidentUnitMembershipGetPayload<{ include: { unit: true } }>;

@Injectable()
export class ResidentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly provisioning: ProvisioningService,
  ) {}

  async list(
    organizationId: string,
    query: ListResidentsQuery,
  ): Promise<PaginatedDto<ResidentMembershipDto>> {
    const where: Prisma.OrganizationMembershipWhereInput = {
      organizationId,
      role: 'RESIDENT',
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            user: {
              OR: [
                { fullName: { contains: query.search, mode: 'insensitive' } },
                { email: { contains: query.search, mode: 'insensitive' } },
              ],
            },
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.organizationMembership.findMany({
        where,
        include: { user: true },
        orderBy: { createdAt: 'asc' },
        skip: paginationSkip(query.page, query.limit),
        take: query.limit,
      }),
      this.prisma.organizationMembership.count({ where }),
    ]);

    const unitLinks = await this.unitLinksForUsers(
      organizationId,
      rows.map((row) => row.userId),
    );

    return {
      data: rows.map((row) =>
        this.toDto(
          row,
          unitLinks.filter((link) => link.userId === row.userId),
        ),
      ),
      pagination: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async provision(
    organizationId: string,
    body: ProvisionResidentRequest,
    actor: ActorContext,
    options: ProvisionOptions = {},
  ): Promise<ProvisionResidentResponseDto> {
    let units: UnitAssignmentSummaryDto[] = [];
    let assignmentId: string | undefined;
    const result = await this.provisioning.provisionMembership(
      {
        organizationId,
        email: body.email,
        fullName: body.fullName,
        role: 'RESIDENT',
        actorUserId: actor.userId,
        ipAddress: actor.ipAddress,
        requestId: actor.requestId,
      },
      async (tx, provisioned) => {
        if (!body.unitId || !body.relationshipType) return;
        const unit = await tx.unit.findFirst({
          where: { id: body.unitId, organizationId, status: 'ACTIVE' },
        });
        if (!unit) throw new NotFoundException('Unit not found or inactive.');
        const link = await tx.residentUnitMembership.create({
          data: {
            organizationId,
            unitId: unit.id,
            userId: provisioned.user.id,
            relationshipType: body.relationshipType,
            isPrimary: body.isPrimary ?? false,
          },
        });
        assignmentId = link.id;
        units = [
          {
            unitId: unit.id,
            code: unit.code,
            displayName: unit.displayName,
            relationshipType: link.relationshipType,
            isPrimary: link.isPrimary,
          },
        ];
      },
      options,
    );
    if (assignmentId)
      await this.audit.record({
        organizationId,
        actorType: 'USER',
        actorId: actor.userId,
        action: 'RESIDENT_ASSIGNED_TO_UNIT',
        targetType: 'ResidentUnitMembership',
        targetId: assignmentId,
        metadata: {
          unitId: body.unitId,
          membershipId: result.membership.id,
          relationshipType: body.relationshipType,
          isPrimary: body.isPrimary ?? false,
        },
        ipAddress: actor.ipAddress,
        requestId: actor.requestId,
      });

    return {
      membership: {
        membershipId: result.membership.id,
        userId: result.user.id,
        email: result.user.email,
        fullName: result.user.fullName,
        status: result.membership.status,
        accountActivated: result.user.passwordHash !== null,
        units,
        createdAt: result.membership.createdAt.toISOString(),
      },
      activation: this.provisioning.toActivationInfoDto(result.activation),
    };
  }

  async getDetail(organizationId: string, membershipId: string): Promise<ResidentMembershipDto> {
    const membership = await this.prisma.organizationMembership.findFirst({
      where: { id: membershipId, organizationId, role: 'RESIDENT' },
      include: { user: true },
    });
    if (!membership) {
      throw new NotFoundException('Resident not found.');
    }

    const unitLinks = await this.unitLinksForUsers(organizationId, [membership.userId]);
    return this.toDto(membership, unitLinks);
  }

  async updateStatus(
    organizationId: string,
    membershipId: string,
    status: 'ACTIVE' | 'DISABLED' | undefined,
    actor: ActorContext,
  ): Promise<ResidentMembershipDto> {
    if (status) {
      // Role scoped directly in the WHERE so this can only ever touch a
      // RESIDENT membership in this organization — not a lookup-then-check.
      const result = await this.prisma.organizationMembership.updateMany({
        where: { id: membershipId, organizationId, role: 'RESIDENT' },
        data: { status },
      });
      if (result.count === 0) {
        throw new NotFoundException('Resident not found.');
      }

      await this.audit.record({
        organizationId,
        actorType: 'USER',
        actorId: actor.userId,
        action: 'RESIDENT_MEMBERSHIP_UPDATED',
        targetType: 'OrganizationMembership',
        targetId: membershipId,
        metadata: { status },
        ipAddress: actor.ipAddress,
        requestId: actor.requestId,
      });
    }

    return this.getDetail(organizationId, membershipId);
  }

  async assignToUnit(
    organizationId: string,
    unitId: string,
    membershipId: string,
    relationshipType: ResidentRelationshipType,
    isPrimary: boolean,
    actor: ActorContext,
  ): Promise<ResidentMembershipDto> {
    const membership = await this.prisma.organizationMembership.findFirst({
      where: { id: membershipId, organizationId, role: 'RESIDENT', status: 'ACTIVE' },
    });
    if (!membership) {
      throw new NotFoundException('Resident not found.');
    }

    const unit = await this.prisma.unit.findFirst({ where: { id: unitId, organizationId } });
    if (!unit) {
      throw new NotFoundException('Unit not found.');
    }

    const link = await this.prisma.residentUnitMembership.upsert({
      where: { unitId_userId: { unitId, userId: membership.userId } },
      create: {
        organizationId,
        unitId,
        userId: membership.userId,
        relationshipType,
        isPrimary,
      },
      update: { relationshipType, isPrimary, status: 'ACTIVE' },
    });

    await this.audit.record({
      organizationId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'RESIDENT_ASSIGNED_TO_UNIT',
      targetType: 'ResidentUnitMembership',
      targetId: link.id,
      metadata: { unitId, membershipId, relationshipType, isPrimary },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return this.getDetail(organizationId, membershipId);
  }

  async removeFromUnit(
    organizationId: string,
    unitId: string,
    membershipId: string,
    actor: ActorContext,
  ): Promise<void> {
    const membership = await this.prisma.organizationMembership.findFirst({
      where: { id: membershipId, organizationId, role: 'RESIDENT' },
    });
    if (!membership) {
      throw new NotFoundException('Resident not found.');
    }

    const result = await this.prisma.residentUnitMembership.updateMany({
      where: { organizationId, unitId, userId: membership.userId, status: 'ACTIVE' },
      data: { status: 'INACTIVE' },
    });
    if (result.count === 0) {
      throw new NotFoundException('This resident is not currently assigned to this unit.');
    }

    await this.audit.record({
      organizationId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'RESIDENT_REMOVED_FROM_UNIT',
      targetType: 'Unit',
      targetId: unitId,
      metadata: { membershipId },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });
  }

  private async unitLinksForUsers(organizationId: string, userIds: string[]): Promise<UnitLink[]> {
    if (userIds.length === 0) {
      return [];
    }
    return this.prisma.residentUnitMembership.findMany({
      where: { organizationId, userId: { in: userIds }, status: 'ACTIVE' },
      include: { unit: true },
    });
  }

  async resendActivation(
    organizationId: string,
    membershipId: string,
    actor: ActorContext,
  ): Promise<ActivationInfoDto> {
    const membership = await this.prisma.organizationMembership.findFirst({
      where: { id: membershipId, organizationId, role: 'RESIDENT' },
    });
    if (!membership) {
      throw new NotFoundException('Resident not found.');
    }

    const activation = await this.provisioning.regenerateActivation(membership.userId, {
      organizationId,
      actorUserId: actor.userId,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });
    return this.provisioning.toActivationInfoDto(activation);
  }

  private toDto(membership: MembershipWithUser, unitLinks: UnitLink[]): ResidentMembershipDto {
    return {
      membershipId: membership.id,
      userId: membership.userId,
      email: membership.user.email,
      fullName: membership.user.fullName,
      status: membership.status,
      accountActivated: membership.user.passwordHash !== null,
      units: unitLinks.map((link) => ({
        unitId: link.unitId,
        code: link.unit.code,
        displayName: link.unit.displayName,
        relationshipType: link.relationshipType,
        isPrimary: link.isPrimary,
      })),
      createdAt: membership.createdAt.toISOString(),
    };
  }
}
