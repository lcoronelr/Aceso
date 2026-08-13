import { Injectable, NotFoundException } from '@nestjs/common';
import type { MemberDto } from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { ForbiddenTenantException } from '../common/exceptions/app-exception.js';

@Injectable()
export class MembersService {
  constructor(private readonly prisma: PrismaService) {}

  async listMembers(organizationId: string): Promise<MemberDto[]> {
    const memberships = await this.prisma.organizationMembership.findMany({
      where: { organizationId },
      include: { user: true },
      orderBy: { createdAt: 'asc' },
    });

    return memberships.map((membership) => this.toDto(membership));
  }

  /**
   * A caller may fetch any membership within an organization they
   * administer, or only their own membership row otherwise. The ownership
   * check happens here — at the service/query level — not just in a
   * controller-level guard, so it holds regardless of call path.
   */
  async getMember(
    organizationId: string,
    membershipId: string,
    requesterUserId: string,
    requesterRole: string,
  ): Promise<MemberDto> {
    const membership = await this.prisma.organizationMembership.findFirst({
      where: { id: membershipId, organizationId },
      include: { user: true },
    });

    if (!membership) {
      throw new NotFoundException('Member not found.');
    }

    const isSelf = membership.userId === requesterUserId;
    const isAdmin = requesterRole === 'ORGANIZATION_ADMIN';
    if (!isSelf && !isAdmin) {
      throw new ForbiddenTenantException('You may only view your own membership.');
    }

    return this.toDto(membership);
  }

  private toDto(membership: {
    id: string;
    userId: string;
    role: string;
    status: string;
    user: { email: string; fullName: string };
  }): MemberDto {
    return {
      membershipId: membership.id,
      userId: membership.userId,
      email: membership.user.email,
      fullName: membership.user.fullName,
      role: membership.role as MemberDto['role'],
      status: membership.status as MemberDto['status'],
    };
  }
}
