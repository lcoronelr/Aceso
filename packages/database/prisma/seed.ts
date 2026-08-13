/**
 * Local development seed data. Never contains real personal information.
 *
 * Creates one demo organization and one user per initial role, all sharing
 * the LOCAL-DEVELOPMENT-ONLY password documented in README.md. Never used
 * for staging/production — those environments have no seed step.
 */
import { hashPassword } from '@acceso/security';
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

  await prisma.organizationMembership.upsert({
    where: { userId_organizationId: { userId: guard.id, organizationId: organization.id } },
    update: {},
    create: { userId: guard.id, organizationId: organization.id, role: 'SECURITY_GUARD' },
  });

  console.warn(`Seeded organization "${organization.name}" (${organization.id}).`);
  console.warn(
    `Seeded users: ${superAdmin.email} (platform super admin), ${orgAdmin.email} (org admin), ` +
      `${resident.email} (resident), ${guard.email} (guard) — password: ${LOCAL_DEV_PASSWORD}`,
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
