import { SetMetadata } from '@nestjs/common';
import type { OrganizationRole } from '@acceso/database';

export const ROLES_KEY = 'organizationRoles';

/**
 * Declares which organization-scoped roles may access a route. Read by
 * OrganizationRolesGuard, which resolves the caller's *actual* membership
 * for the route's :organizationId from the database and checks it against
 * this list — the decorator never grants access by itself.
 */
export const Roles = (...roles: OrganizationRole[]) => SetMetadata(ROLES_KEY, roles);
