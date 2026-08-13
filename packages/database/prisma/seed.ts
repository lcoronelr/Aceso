/**
 * Local development seed data. Never contains real personal information.
 *
 * Creates one demo organization and one user per initial role, all sharing
 * the LOCAL-DEVELOPMENT-ONLY password documented in README.md. Never used
 * for staging/production — those environments have no seed step.
 */
import { hashPassword, hashToken } from '@acceso/security';
import { PrismaClient } from '../generated/client/index.js';

const prisma = new PrismaClient();

// Local development only. Never a real credential, never used outside a
// developer's own machine — see README.md "Demo accounts".
const LOCAL_DEV_PASSWORD = 'DevPassword123!';

async function main(): Promise<void> {
  const passwordHash = await hashPassword(LOCAL_DEV_PASSWORD);

  const organization = await prisma.organization.upsert({
    where: { id: 'demo-org-managua' },
    update: {},
    create: {
      id: 'demo-org-managua',
      name: 'Residencial Demo Managua',
    },
  });

  const superAdmin = await prisma.user.upsert({
    where: { email: 'superadmin@acceso.local' },
    update: {},
    create: {
      email: 'superadmin@acceso.local',
      fullName: 'Super Admin Demo',
      passwordHash,
      platformRole: 'PLATFORM_SUPER_ADMIN',
    },
  });

  const orgAdmin = await prisma.user.upsert({
    where: { email: 'admin@demo.acceso.local' },
    update: {},
    create: {
      email: 'admin@demo.acceso.local',
      fullName: 'Administradora Demo',
      passwordHash,
    },
  });

  const resident = await prisma.user.upsert({
    where: { email: 'resident@demo.acceso.local' },
    update: {},
    create: {
      email: 'resident@demo.acceso.local',
      fullName: 'Residente Demo',
      passwordHash,
    },
  });

  const guard = await prisma.user.upsert({
    where: { email: 'guard@demo.acceso.local' },
    update: {},
    create: {
      email: 'guard@demo.acceso.local',
      fullName: 'Guardia Demo',
      passwordHash,
    },
  });

  await prisma.organizationMembership.upsert({
    where: { userId_organizationId: { userId: orgAdmin.id, organizationId: organization.id } },
    update: {},
    create: { userId: orgAdmin.id, organizationId: organization.id, role: 'ORGANIZATION_ADMIN' },
  });

  await prisma.organizationMembership.upsert({
    where: { userId_organizationId: { userId: resident.id, organizationId: organization.id } },
    update: {},
    create: { userId: resident.id, organizationId: organization.id, role: 'RESIDENT' },
  });

  const guardMembership = await prisma.organizationMembership.upsert({
    where: { userId_organizationId: { userId: guard.id, organizationId: organization.id } },
    update: {},
    create: { userId: guard.id, organizationId: organization.id, role: 'SECURITY_GUARD' },
  });

  // Residential structure (Phase 3): a few units, a gate, and the demo
  // resident/guard attached to them, so the admin UI has something to show
  // immediately after `pnpm db:seed`.
  const [, casa34] = await Promise.all(
    [
      { code: '12', displayName: 'Casa 12' },
      { code: '34', displayName: 'Casa 34' },
      { code: '71', displayName: 'Casa 71' },
    ].map(({ code, displayName }) =>
      prisma.unit.upsert({
        where: { organizationId_code: { organizationId: organization.id, code } },
        update: {},
        create: { organizationId: organization.id, code, displayName },
      }),
    ),
  );
  if (!casa34) {
    throw new Error('Expected Casa 34 to be seeded.');
  }

  const mainGate = await prisma.gate.upsert({
    where: { organizationId_code: { organizationId: organization.id, code: 'principal' } },
    update: {},
    create: {
      organizationId: organization.id,
      code: 'principal',
      name: 'Entrada Principal',
    },
  });

  await prisma.residentUnitMembership.upsert({
    where: { unitId_userId: { unitId: casa34.id, userId: resident.id } },
    update: {},
    create: {
      organizationId: organization.id,
      unitId: casa34.id,
      userId: resident.id,
      relationshipType: 'OWNER',
      isPrimary: true,
    },
  });

  await prisma.guardGateAssignment.upsert({
    where: { membershipId_gateId: { membershipId: guardMembership.id, gateId: mainGate.id } },
    update: {},
    create: {
      organizationId: organization.id,
      membershipId: guardMembership.id,
      gateId: mainGate.id,
    },
  });

  // Invitations (Phase 4): one demo invitation from the demo resident, so
  // the /resident UI and GET /invitations/resolve/:token both have
  // something real to show immediately after `pnpm db:seed`. Fixed raw
  // token so the share link is reproducible across reseeds for manual
  // testing — never done this way for a real invitation, whose token is
  // always freshly CSPRNG-generated (see InvitationsService.create).
  const DEMO_INVITATION_RAW_TOKEN = 'demo-invitation-token-do-not-use-in-production';
  const demoValidFrom = new Date();
  const demoValidUntil = new Date(demoValidFrom.getTime() + 24 * 60 * 60 * 1000);
  await prisma.invitation.upsert({
    where: { id: 'demo-invitation-1' },
    update: {},
    create: {
      id: 'demo-invitation-1',
      organizationId: organization.id,
      unitId: casa34.id,
      createdByUserId: resident.id,
      visitorName: 'Visitante Demo',
      type: 'DAY_PASS',
      validFrom: demoValidFrom,
      validUntil: demoValidUntil,
      maxUses: null,
      registrationTokenHash: hashToken(DEMO_INVITATION_RAW_TOKEN),
      registrationTokenExpiresAt: demoValidUntil,
    },
  });

  console.warn(`Seeded organization "${organization.name}" (${organization.id}).`);
  console.warn(
    `Seeded users: ${superAdmin.email} (platform super admin), ${orgAdmin.email} (org admin), ` +
      `${resident.email} (resident of Casa 34), ${guard.email} (guard at Entrada Principal) — ` +
      `password: ${LOCAL_DEV_PASSWORD}`,
  );
  console.warn(
    `Seeded demo invitation. Resolve it at: ` +
      `GET /api/v1/invitations/resolve/${DEMO_INVITATION_RAW_TOKEN}`,
  );
}

main()
  .catch((error: unknown) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
