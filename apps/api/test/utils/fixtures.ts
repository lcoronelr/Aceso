import { hashPassword, hashToken } from '@acceso/security';
import type { InvitationType, OrganizationRole, UserStatus } from '@acceso/database';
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

export async function createResidentUnitMembership(
  prisma: PrismaService,
  organizationId: string,
  unitId: string,
  userId: string,
  overrides: { status?: 'ACTIVE' | 'INACTIVE' } = {},
) {
  return prisma.residentUnitMembership.create({
    data: {
      organizationId,
      unitId,
      userId,
      relationshipType: 'OWNER',
      isPrimary: true,
      status: overrides.status ?? 'ACTIVE',
    },
  });
}

/** Convenience bundle: an organization, a RESIDENT user, a unit, and an active link between them. */
export async function createResidentWithUnit(prisma: PrismaService) {
  const organization = await createOrganization(prisma);
  const { user, membership } = await createUserWithMembership(prisma, 'RESIDENT', organization.id);
  const unit = await createUnit(prisma, organization.id);
  await createResidentUnitMembership(prisma, organization.id, unit.id, user.id);
  return { organization, user, membership, unit };
}

export const TEST_INVITATION_RAW_TOKEN = 'test-raw-invitation-token';

/**
 * Low-level direct-DB invitation creation, for tests that need to set up
 * a specific state (expired, revoked, etc.) without going through
 * InvitationsService's policy validation. Uses a fixed raw token by
 * default so resolve-token tests can reference it directly; pass
 * `rawToken` to create more than one in the same test.
 */
export async function createInvitation(
  prisma: PrismaService,
  organizationId: string,
  unitId: string,
  createdByUserId: string,
  overrides: {
    rawToken?: string;
    type?: InvitationType;
    status?: 'PENDING_REGISTRATION' | 'REGISTERED' | 'REVOKED';
    validFrom?: Date;
    validUntil?: Date;
    registrationTokenExpiresAt?: Date;
    revokedAt?: Date | null;
    revokedByUserId?: string | null;
  } = {},
) {
  const now = new Date();
  const validFrom = overrides.validFrom ?? new Date(now.getTime() - 60 * 60 * 1000);
  const validUntil = overrides.validUntil ?? new Date(now.getTime() + 60 * 60 * 1000);
  const rawToken = overrides.rawToken ?? `${TEST_INVITATION_RAW_TOKEN}-${unique('token')}`;

  return prisma.invitation
    .create({
      data: {
        organizationId,
        unitId,
        createdByUserId,
        visitorName: 'Test Visitor',
        type: overrides.type ?? 'SINGLE_USE',
        status: overrides.status ?? 'PENDING_REGISTRATION',
        validFrom,
        validUntil,
        maxUses: 1,
        registrationTokenHash: hashToken(rawToken),
        registrationTokenExpiresAt: overrides.registrationTokenExpiresAt ?? validUntil,
        revokedAt: overrides.revokedAt ?? null,
        revokedByUserId: overrides.revokedByUserId ?? null,
      },
    })
    .then((invitation) => ({ invitation, rawToken }));
}
