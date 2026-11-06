/**
 * Browser-test fixtures: one fully independent community per Playwright
 * project (desktop Chromium, iPhone-shaped WebKit, Android-shaped
 * Chromium), so projects can run in any order — or concurrently — without
 * sharing accounts, rate-limit buckets, settings, or blocklist state.
 * Accounts/tokens are derived from the project name by
 * tests/e2e/fixtures.ts; keep the two in sync.
 *
 * Refuses to run unless DATABASE_URL names a database ending in `_e2e`:
 * it creates accounts with a published password.
 */
import { hashPassword, hashToken } from '@acceso/security';
import { PrismaClient } from '../generated/client/index.js';

const PASSWORD = 'DevPassword123!';
const DEFAULT_FIXTURES = ['chromium', 'mobile-ios', 'mobile-android'];

function assertE2eDatabase(): void {
  const url = process.env.DATABASE_URL;
  const name = url ? new URL(url).pathname.slice(1) : '';
  if (!name.endsWith('_e2e')) {
    throw new Error(`Refusing to create e2e fixtures in database "${name}" (must end in _e2e).`);
  }
}

const prisma = new PrismaClient();

async function seedFixture(slug: string, passwordHash: string): Promise<void> {
  const id = (suffix: string) => `e2e-${slug}-${suffix}`;
  const email = (role: string) => `${role}.${slug}@e2e.acceso.test`;
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const organization = await prisma.organization.upsert({
    where: { id: id('org') },
    update: {},
    create: { id: id('org'), name: `Comunidad E2E ${slug}` },
  });

  const users = await Promise.all(
    (
      [
        ['admin', 'Administradora E2E', 'ORGANIZATION_ADMIN'],
        ['resident', 'Residente E2E', 'RESIDENT'],
        ['guard', 'Guardia E2E', 'SECURITY_GUARD'],
        // Only for the password-recovery test, which changes its password.
        ['recovery', 'Residente Recuperación E2E', 'RESIDENT'],
      ] as const
    ).map(async ([role, fullName, membershipRole]) => {
      const user = await prisma.user.upsert({
        where: { email: email(role) },
        update: {},
        create: { email: email(role), fullName, passwordHash },
      });
      const membership = await prisma.organizationMembership.upsert({
        where: { userId_organizationId: { userId: user.id, organizationId: organization.id } },
        update: {},
        create: { userId: user.id, organizationId: organization.id, role: membershipRole },
      });
      return { user, membership };
    }),
  );
  const [, resident, guard] = users;

  const units = await Promise.all(
    ['12', '34', '71'].map((code) =>
      prisma.unit.upsert({
        where: { organizationId_code: { organizationId: organization.id, code } },
        update: {},
        create: { organizationId: organization.id, code, displayName: `Casa ${code}` },
      }),
    ),
  );
  const home = units[1]!;

  const gate = await prisma.gate.upsert({
    where: { organizationId_code: { organizationId: organization.id, code: 'principal' } },
    update: {},
    create: { organizationId: organization.id, code: 'principal', name: 'Entrada Principal' },
  });

  await prisma.residentUnitMembership.upsert({
    where: { unitId_userId: { unitId: home.id, userId: resident!.user.id } },
    update: {},
    create: {
      organizationId: organization.id,
      unitId: home.id,
      userId: resident!.user.id,
      relationshipType: 'OWNER',
      isPrimary: true,
    },
  });

  await prisma.guardGateAssignment.upsert({
    where: { membershipId_gateId: { membershipId: guard!.membership.id, gateId: gate.id } },
    update: {},
    create: {
      organizationId: organization.id,
      membershipId: guard!.membership.id,
      gateId: gate.id,
    },
  });

  // A registered visitor with an active pass, for the gate blocklist test.
  const visitor = await prisma.visitor.upsert({
    where: { id: id('visitor') },
    update: {},
    create: {
      id: id('visitor'),
      organizationId: organization.id,
      fullName: `Carlos Visitante ${slug}`,
    },
  });
  const invitation = await prisma.invitation.upsert({
    where: { id: id('invitation') },
    update: {},
    create: {
      id: id('invitation'),
      organizationId: organization.id,
      unitId: home.id,
      createdByUserId: resident!.user.id,
      visitorName: visitor.fullName,
      type: 'DAY_PASS',
      status: 'REGISTERED',
      validFrom: now,
      validUntil: tomorrow,
      registrationTokenHash: hashToken(`e2e-invitation-${slug}`),
      registrationTokenExpiresAt: tomorrow,
      registeredAt: now,
    },
  });
  await prisma.accessPass.upsert({
    where: { id: id('pass') },
    update: {},
    create: {
      id: id('pass'),
      organizationId: organization.id,
      invitationId: invitation.id,
      visitorId: visitor.id,
      unitId: home.id,
      status: 'ACTIVE',
      tokenHash: hashToken(`e2e-pass-${slug}`),
      validFrom: now,
      validUntil: tomorrow,
    },
  });
}

async function main(): Promise<void> {
  assertE2eDatabase();
  const fixtures = (process.env.E2E_FIXTURES ?? DEFAULT_FIXTURES.join(','))
    .split(',')
    .map((slug) => slug.trim())
    .filter(Boolean);
  const passwordHash = await hashPassword(PASSWORD);
  for (const slug of fixtures) {
    await seedFixture(slug, passwordHash);
  }
  process.stdout.write(`Seeded e2e fixtures: ${fixtures.join(', ')}\n`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
