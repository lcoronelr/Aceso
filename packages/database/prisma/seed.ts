/**
 * Local development seed data. Never contains real personal information.
 *
 * Phase 1 scope: only Organization and User exist in the schema so far, so
 * this seeds a demo organization and placeholder users with no credentials
 * or roles. Full seed data (units, roles, guards, fake visitors) is added
 * in Phase 2/3 as those models land, per docs/database.md.
 */
import { PrismaClient } from '../generated/client/index.js';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const organization = await prisma.organization.upsert({
    where: { id: 'demo-org-managua' },
    update: {},
    create: {
      id: 'demo-org-managua',
      name: 'Residencial Demo Managua',
    },
  });

  await prisma.user.upsert({
    where: { email: 'admin@demo.acceso.local' },
    update: {},
    create: {
      email: 'admin@demo.acceso.local',
      fullName: 'Administradora Demo',
    },
  });

  await prisma.user.upsert({
    where: { email: 'resident@demo.acceso.local' },
    update: {},
    create: {
      email: 'resident@demo.acceso.local',
      fullName: 'Residente Demo',
    },
  });

  console.warn(`Seeded organization "${organization.name}" (${organization.id}).`);
}

main()
  .catch((error: unknown) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
