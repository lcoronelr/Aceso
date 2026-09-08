import { hashIdentityLookup, hashPassword, hashToken } from '@acceso/security';
import type {
  AccessPassStatus,
  DocumentType,
  InvitationType,
  OrganizationRole,
  UserStatus,
} from '@acceso/database';
import type { PrismaService } from '../../src/prisma/prisma.service.js';

/**
 * Reads the same env var VisitorRegistrationService reads (via
 * @acceso/config), so a fixture-created VisitorIdentity's
 * documentLookupHash matches what the running app would compute for the
 * same document — required for identity-reuse tests to be meaningful.
 */
function identityHashSecret(): string {
  const secret = process.env.IDENTITY_HASH_SECRET;
  if (!secret) {
    throw new Error('IDENTITY_HASH_SECRET must be set to run these fixtures.');
  }
  return secret;
}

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
    maxUses?: number | null;
    recurrenceRuleId?: string | null;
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
        maxUses: 'maxUses' in overrides ? overrides.maxUses : 1,
        registrationTokenHash: hashToken(rawToken),
        registrationTokenExpiresAt: overrides.registrationTokenExpiresAt ?? validUntil,
        revokedAt: overrides.revokedAt ?? null,
        revokedByUserId: overrides.revokedByUserId ?? null,
        recurrenceRuleId: overrides.recurrenceRuleId ?? null,
      },
    })
    .then((invitation) => ({ invitation, rawToken }));
}

export async function createVisitor(
  prisma: PrismaService,
  organizationId: string,
  overrides: { fullName?: string; phone?: string } = {},
) {
  return prisma.visitor.create({
    data: {
      organizationId,
      fullName: overrides.fullName ?? 'Test Visitor',
      phone: overrides.phone ?? null,
    },
  });
}

/**
 * Computes the exact same documentLookupHash the running app would for
 * this (organizationId, documentType, documentNumber) — see
 * VisitorRegistrationService.computeDocumentLookupHash. Lets identity-
 * reuse tests set up a pre-existing VisitorIdentity and then assert a
 * real registration request against the same document reuses it.
 */
export function testDocumentLookupHash(
  organizationId: string,
  documentType: DocumentType,
  documentNumber: string,
): string {
  const normalized = documentNumber.replace(/[\s.-]/g, '').toUpperCase();
  return hashIdentityLookup(
    identityHashSecret(),
    `${organizationId}:${documentType}:${normalized}`,
  );
}

export async function createVisitorIdentity(
  prisma: PrismaService,
  organizationId: string,
  visitorId: string,
  overrides: { documentType?: DocumentType; documentNumber?: string } = {},
) {
  const documentType = overrides.documentType ?? 'CEDULA';
  const documentNumber = overrides.documentNumber ?? '001-010190-0001A';
  const documentLookupHash = testDocumentLookupHash(organizationId, documentType, documentNumber);
  const normalized = documentNumber.replace(/[\s.-]/g, '').toUpperCase();

  return prisma.visitorIdentity.create({
    data: {
      organizationId,
      visitorId,
      documentType,
      documentNumberLast4: normalized.slice(-4),
      documentLookupHash,
      verificationStatus: 'SELF_REPORTED',
    },
  });
}

/** Direct-DB RecurrenceRule creation, for attaching to a fixture Invitation/AccessPass in recurring-access tests. */
export async function createRecurrenceRule(
  prisma: PrismaService,
  organizationId: string,
  overrides: {
    daysOfWeek?: number[];
    startTime?: string;
    endTime?: string;
    maxVisits?: number | null;
  } = {},
) {
  return prisma.recurrenceRule.create({
    data: {
      organizationId,
      daysOfWeek: overrides.daysOfWeek ?? [0, 1, 2, 3, 4, 5, 6],
      startTime: overrides.startTime ?? '00:00',
      endTime: overrides.endTime ?? '23:59',
      maxVisits: overrides.maxVisits ?? null,
    },
  });
}

export const TEST_PASS_RAW_TOKEN = 'test-raw-pass-token';

/**
 * Low-level direct-DB access-pass creation, for tests that need to set
 * up a specific pass state (expired, revoked, used) without going
 * through the full registration transaction.
 */
export async function createAccessPass(
  prisma: PrismaService,
  organizationId: string,
  invitationId: string,
  visitorId: string,
  unitId: string,
  overrides: {
    rawToken?: string;
    status?: AccessPassStatus;
    validFrom?: Date;
    validUntil?: Date;
    maxUses?: number | null;
    revokedAt?: Date | null;
    revokedByUserId?: string | null;
    recurrenceRuleId?: string | null;
  } = {},
) {
  const now = new Date();
  const validFrom = overrides.validFrom ?? new Date(now.getTime() - 60 * 60 * 1000);
  const validUntil = overrides.validUntil ?? new Date(now.getTime() + 60 * 60 * 1000);
  const rawToken = overrides.rawToken ?? `${TEST_PASS_RAW_TOKEN}-${unique('pass-token')}`;

  return prisma.accessPass
    .create({
      data: {
        organizationId,
        invitationId,
        visitorId,
        unitId,
        status: overrides.status ?? 'ACTIVE',
        tokenHash: hashToken(rawToken),
        validFrom,
        validUntil,
        // `?? 1` would be wrong here: an explicit `maxUses: null` (Phase
        // 6 DAY_PASS-style "unlimited") is a real, distinct override
        // from "not provided at all" — nullish coalescing treats both
        // the same, silently forcing every explicit null back to 1.
        maxUses: 'maxUses' in overrides ? overrides.maxUses : 1,
        revokedAt: overrides.revokedAt ?? null,
        revokedByUserId: overrides.revokedByUserId ?? null,
        recurrenceRuleId: overrides.recurrenceRuleId ?? null,
      },
    })
    .then((accessPass) => ({ accessPass, rawToken }));
}

/** Convenience bundle: an organization, a SECURITY_GUARD user, a gate, and an active assignment between them. */
export async function createGuardWithGate(prisma: PrismaService, organizationId?: string) {
  const organization = organizationId ? { id: organizationId } : await createOrganization(prisma);
  const { user, membership } = await createUserWithMembership(
    prisma,
    'SECURITY_GUARD',
    organization.id,
  );
  const gate = await createGate(prisma, organization.id);
  const assignment = await prisma.guardGateAssignment.create({
    data: { organizationId: organization.id, membershipId: membership.id, gateId: gate.id },
  });
  return { organization, user, membership, gate, assignment };
}

/**
 * Full Phase 6 scenario: a resident+unit (visit destination), a
 * registered visitor with an AccessPass, and a guard assigned to a gate
 * in the *same* organization — everything a scan/entry/exit test needs
 * in one call. Pass state is overridable the same way createAccessPass
 * already allows.
 */
export async function setupGateAndPass(
  prisma: PrismaService,
  overrides: Parameters<typeof createAccessPass>[5] = {},
) {
  const { organization, unit, user: resident } = await createResidentWithUnit(prisma);
  const { invitation } = await createInvitation(prisma, organization.id, unit.id, resident.id, {
    status: 'REGISTERED',
  });
  const visitor = await createVisitor(prisma, organization.id);
  const { accessPass, rawToken } = await createAccessPass(
    prisma,
    organization.id,
    invitation.id,
    visitor.id,
    unit.id,
    overrides,
  );
  const {
    user: guardUser,
    membership: guardMembership,
    gate,
  } = await createGuardWithGate(prisma, organization.id);

  return {
    organization,
    unit,
    resident,
    invitation,
    visitor,
    accessPass,
    rawToken,
    guardUser,
    guardMembership,
    gate,
  };
}
