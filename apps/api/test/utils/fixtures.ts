import { hashPassword } from '@acceso/security';
import type { OrganizationRole, UserStatus } from '@acceso/database';
import type { PrismaService } from '../../src/prisma/prisma.service.js';

export const TEST_PASSWORD = 'Test-Password-123!';

let counter = 0;
function unique(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now()}-${counter}`;
}

export async function createOrganization(prisma: PrismaService, name = 'Test Org') {
  return prisma.organization.create({ data: { name: `${name} ${unique('org')}` } });
}

export async function createUser(
  prisma: PrismaService,
  overrides: { status?: UserStatus; platformRole?: 'PLATFORM_SUPER_ADMIN' | null } = {},
) {
  const passwordHash = await hashPassword(TEST_PASSWORD);
  return prisma.user.create({
    data: {
      email: `${unique('user')}@test.acceso.local`,
      fullName: 'Test User',
      passwordHash,
      status: overrides.status ?? 'ACTIVE',
      platformRole: overrides.platformRole ?? null,
    },
  });
}

export async function createMembership(
  prisma: PrismaService,
  userId: string,
  organizationId: string,
  role: OrganizationRole,
) {
  return prisma.organizationMembership.create({
    data: { userId, organizationId, role, status: 'ACTIVE' },
  });
}

/** Creates an organization plus a user with a given role already a member of it. */
export async function createUserWithMembership(
  prisma: PrismaService,
  role: OrganizationRole,
  organizationId?: string,
) {
  const organization = organizationId ? { id: organizationId } : await createOrganization(prisma);
  const user = await createUser(prisma);
  const membership = await createMembership(prisma, user.id, organization.id, role);
  return { user, organization, membership };
}

export async function createUnit(
  prisma: PrismaService,
  organizationId: string,
  overrides: { code?: string; displayName?: string } = {},
) {
  const code = overrides.code ?? unique('unit');
  return prisma.unit.create({
    data: {
      organizationId,
      code,
      displayName: overrides.displayName ?? `Unit ${code}`,
    },
  });
}

export async function createGate(
  prisma: PrismaService,
  organizationId: string,
  overrides: { code?: string; name?: string } = {},
) {
  const code = overrides.code ?? unique('gate');
  return prisma.gate.create({
    data: {
      organizationId,
      code,
      name: overrides.name ?? `Gate ${code}`,
    },
  });
}
