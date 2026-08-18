import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@acceso/database';
import type { ListGuardsQuery, ProvisionGuardRequest } from '@acceso/validation';
import type {
  ActivationInfoDto,
  GateAssignmentSummaryDto,
  GuardMembershipDto,
  PaginatedDto,
  ProvisionGuardResponseDto,
} from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ProvisioningService } from '../provisioning/provisioning.service.js';
import { buildPaginationMeta, paginationSkip } from '../common/pagination.util.js';

interface ActorContext {
  userId: string;
  ipAddress?: string | null;
  requestId?: string | null;
}

type MembershipWithUser = Prisma.OrganizationMembershipGetPayload<{ include: { user: true } }>;
type GateLink = Prisma.GuardGateAssignmentGetPayload<{ include: { gate: true } }>;

@Injectable()
export class GuardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly provisioning: ProvisioningService,
  ) {}

  async list(
    organizationId: string,
    query: ListGuardsQuery,
  ): Promise<PaginatedDto<GuardMembershipDto>> {
    const where: Prisma.OrganizationMembershipWhereInput = {
      organizationId,
      role: 'SECURITY_GUARD',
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

    const gateLinks = await this.gateLinksForMemberships(rows.map((row) => row.id));

    return {
      data: rows.map((row) =>
        this.toDto(
          row,
          gateLinks.filter((link) => link.membershipId === row.id),
        ),
      ),
      pagination: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async provision(
    organizationId: string,
    body: ProvisionGuardRequest,
    actor: ActorContext,
  ): Promise<ProvisionGuardResponseDto> {
    const result = await this.provisioning.provisionMembership({
      organizationId,
      email: body.email,
      fullName: body.fullName,
      role: 'SECURITY_GUARD',
      actorUserId: actor.userId,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    let gates: GateAssignmentSummaryDto[] = [];
    if (body.gateId) {
      const detail = await this.assignToGate(
        organizationId,
        body.gateId,
        result.membership.id,
        actor,
      );
      gates = detail.gates;
    }

    return {
      membership: {
        membershipId: result.membership.id,
        userId: result.user.id,
        email: result.user.email,
        fullName: result.user.fullName,
        status: result.membership.status,
        accountActivated: result.user.passwordHash !== null,
        gates,
        createdAt: result.membership.createdAt.toISOString(),
      },
      activation: this.provisioning.toActivationInfoDto(result.activation),
    };
  }

  async getDetail(organizationId: string, membershipId: string): Promise<GuardMembershipDto> {
    const membership = await this.prisma.organizationMembership.findFirst({
      where: { id: membershipId, organizationId, role: 'SECURITY_GUARD' },
      include: { user: true },
    });
    if (!membership) {
      throw new NotFoundException('Guard not found.');
    }

    const gateLinks = await this.gateLinksForMemberships([membership.id]);
    return this.toDto(membership, gateLinks);
  }

  async updateStatus(
    organizationId: string,
    membershipId: string,
    status: 'ACTIVE' | 'DISABLED' | undefined,
    actor: ActorContext,
  ): Promise<GuardMembershipDto> {
    if (status) {
      const result = await this.prisma.organizationMembership.updateMany({
        where: { id: membershipId, organizationId, role: 'SECURITY_GUARD' },
        data: { status },
      });
      if (result.count === 0) {
        throw new NotFoundException('Guard not found.');
      }

      await this.audit.record({
        organizationId,
        actorType: 'USER',
        actorId: actor.userId,
        action: 'GUARD_MEMBERSHIP_UPDATED',
        targetType: 'OrganizationMembership',
        targetId: membershipId,
        metadata: { status },
        ipAddress: actor.ipAddress,
        requestId: actor.requestId,
      });
    }

    return this.getDetail(organizationId, membershipId);
  }

  async assignToGate(
    organizationId: string,
    gateId: string,
    membershipId: string,
    actor: ActorContext,
  ): Promise<GuardMembershipDto> {
    const membership = await this.prisma.organizationMembership.findFirst({
      where: { id: membershipId, organizationId, role: 'SECURITY_GUARD', status: 'ACTIVE' },
    });
    if (!membership) {
      throw new NotFoundException('Guard not found.');
    }

    const gate = await this.prisma.gate.findFirst({ where: { id: gateId, organizationId } });
    if (!gate) {
      throw new NotFoundException('Gate not found.');
    }

    const link = await this.prisma.guardGateAssignment.upsert({
      where: { membershipId_gateId: { membershipId, gateId } },
      create: { organizationId, membershipId, gateId },
      update: { status: 'ACTIVE' },
    });

    await this.audit.record({
      organizationId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'GUARD_ASSIGNED_TO_GATE',
      targetType: 'GuardGateAssignment',
      targetId: link.id,
      metadata: { gateId, membershipId },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return this.getDetail(organizationId, membershipId);
  }

  async removeFromGate(
    organizationId: string,
    gateId: string,
    membershipId: string,
    actor: ActorContext,
  ): Promise<void> {
    const membership = await this.prisma.organizationMembership.findFirst({
      where: { id: membershipId, organizationId, role: 'SECURITY_GUARD' },
    });
    if (!membership) {
      throw new NotFoundException('Guard not found.');
    }

    const result = await this.prisma.guardGateAssignment.updateMany({
      where: { organizationId, gateId, membershipId, status: 'ACTIVE' },
      data: { status: 'INACTIVE' },
    });
    if (result.count === 0) {
      throw new NotFoundException('This guard is not currently assigned to this gate.');
    }

    await this.audit.record({
      organizationId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'GUARD_REMOVED_FROM_GATE',
      targetType: 'Gate',
      targetId: gateId,
      metadata: { membershipId },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });
  }

  async resendActivation(
    organizationId: string,
    membershipId: string,
    actor: ActorContext,
  ): Promise<ActivationInfoDto> {
    const membership = await this.prisma.organizationMembership.findFirst({
      where: { id: membershipId, organizationId, role: 'SECURITY_GUARD' },
    });
    if (!membership) {
      throw new NotFoundException('Guard not found.');
    }

    const activation = await this.provisioning.regenerateActivation(membership.userId, {
      organizationId,
      actorUserId: actor.userId,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });
    return this.provisioning.toActivationInfoDto(activation);
  }

  private async gateLinksForMemberships(membershipIds: string[]): Promise<GateLink[]> {
    if (membershipIds.length === 0) {
      return [];
    }
    return this.prisma.guardGateAssignment.findMany({
      where: { membershipId: { in: membershipIds }, status: 'ACTIVE' },
      include: { gate: true },
    });
  }

  private toDto(membership: MembershipWithUser, gateLinks: GateLink[]): GuardMembershipDto {
    return {
      membershipId: membership.id,
      userId: membership.userId,
      email: membership.user.email,
      fullName: membership.user.fullName,
      status: membership.status,
      accountActivated: membership.user.passwordHash !== null,
      gates: gateLinks.map((link) => ({
        gateId: link.gateId,
        code: link.gate.code,
        name: link.gate.name,
      })),
      createdAt: membership.createdAt.toISOString(),
    };
  }
}
