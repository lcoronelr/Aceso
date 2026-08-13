import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import type { MemberDto } from '@acceso/types';
import type { OrganizationMembership } from '@acceso/database';
import { OrganizationRolesGuard } from '../common/guards/organization-roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { CurrentMembership } from '../common/decorators/current-membership.decorator.js';
import type { AuthContext } from '../auth/auth-context.js';
import { MembersService } from './members.service.js';

/**
 * Minimal protected resource used to exercise the Phase 2 authorization
 * guards end to end (role-gated listing + self-or-admin ownership on a
 * single member). Full organization/unit/resident management is Phase 3.
 */
@Controller('organizations/:organizationId/members')
@UseGuards(OrganizationRolesGuard)
export class MembersController {
  constructor(private readonly membersService: MembersService) {}

  @Roles('ORGANIZATION_ADMIN')
  @Get()
  async list(@Param('organizationId') organizationId: string): Promise<MemberDto[]> {
    return this.membersService.listMembers(organizationId);
  }

  @Get(':membershipId')
  async get(
    @Param('organizationId') organizationId: string,
    @Param('membershipId') membershipId: string,
    @CurrentUser() user: AuthContext,
    @CurrentMembership() callerMembership: OrganizationMembership,
  ): Promise<MemberDto> {
    return this.membersService.getMember(
      organizationId,
      membershipId,
      user.userId,
      callerMembership.role,
    );
  }
}
