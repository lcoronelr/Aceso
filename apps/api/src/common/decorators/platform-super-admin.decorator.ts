import { SetMetadata } from '@nestjs/common';

export const REQUIRE_PLATFORM_SUPER_ADMIN_KEY = 'requirePlatformSuperAdmin';

/**
 * Marks a route as an explicit, audited platform-super-admin pathway.
 * There is deliberately no automatic super-admin bypass built into
 * OrganizationRolesGuard: a platform super admin has no
 * OrganizationMembership row, so tenant-scoped routes deny them by
 * default. Sensitive cross-tenant access must opt in here, where it is
 * always audited (see PlatformSuperAdminGuard).
 */
export const RequirePlatformSuperAdmin = () => SetMetadata(REQUIRE_PLATFORM_SUPER_ADMIN_KEY, true);
