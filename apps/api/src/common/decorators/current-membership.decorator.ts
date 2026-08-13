import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { OrganizationMembership } from '@acceso/database';

/**
 * Extracts the caller's own OrganizationMembership row for the route's
 * :organizationId, as resolved by OrganizationRolesGuard. Only usable on
 * routes behind that guard.
 */
export const CurrentMembership = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): OrganizationMembership => {
    const request = ctx.switchToHttp().getRequest<Request>();
    if (!request.membership) {
      throw new Error('CurrentMembership() used on a route without OrganizationRolesGuard');
    }
    return request.membership;
  },
);
