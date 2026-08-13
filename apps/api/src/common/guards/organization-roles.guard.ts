import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { OrganizationMembership } from '@acceso/database';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../../audit/audit.service.js';
import { ForbiddenRoleException, ForbiddenTenantException } from '../exceptions/app-exception.js';
import { ROLES_KEY } from '../decorators/roles.decorator.js';

declare module 'express' {
  interface Request {
    membership?: OrganizationMembership;
  }
}

/**
 * Enforces tenant isolation and organization-role authorization together.
 *
 * The :organizationId route param is NEVER trusted as an authorization
 * claim by itself — it is used only as a lookup key into the caller's own
 * OrganizationMembership rows. If no ACTIVE membership exists for that
 * (user, organization) pair, the request is denied regardless of what
 * organizationId was supplied, which is what makes a malicious or
 * mistaken organizationId harmless: it can only ever resolve to the
 * caller's real memberships, never someone else's.
 *
 * Requires JwtAuthGuard to have already run (reads request.authContext).
 */
@Injectable()
export class OrganizationRolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const authContext = request.authContext;
    if (!authContext) {
      throw new ForbiddenTenantException();
    }

    const rawOrganizationId = request.params.organizationId;
    const organizationId = Array.isArray(rawOrganizationId)
      ? rawOrganizationId[0]
      : rawOrganizationId;
    if (!organizationId) {
      throw new ForbiddenTenantException('This route requires an organizationId.');
    }

    const membership = await this.prisma.organizationMembership.findFirst({
      where: {
        userId: authContext.userId,
        organizationId,
        status: 'ACTIVE',
      },
    });

    if (!membership) {
      await this.audit.record({
        organizationId,
        actorType: 'USER',
        actorId: authContext.userId,
        action: 'AUTHORIZATION_DENIED_TENANT',
        targetType: 'Organization',
        targetId: organizationId,
        requestId: request.id,
      });
      throw new ForbiddenTenantException();
    }

    const requiredRoles = this.reflector.getAllAndOverride<string[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    request.membership = membership;

    if (requiredRoles && requiredRoles.length > 0 && !requiredRoles.includes(membership.role)) {
      await this.audit.record({
        organizationId,
        actorType: 'USER',
        actorId: authContext.userId,
        action: 'AUTHORIZATION_DENIED_ROLE',
        targetType: 'Organization',
        targetId: organizationId,
        metadata: { requiredRoles, actualRole: membership.role },
        requestId: request.id,
      });
      throw new ForbiddenRoleException();
    }

    return true;
  }
}
