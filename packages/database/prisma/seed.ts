/** Synthetic local demo. No fixed passwords, tokens, or external service accounts. */
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '@acceso/security';
import { PrismaClient } from '../generated/client/index.js';

const prisma = new PrismaClient();
const directory = fileURLToPath(new URL('../../../.local/', import.meta.url));
const credentialFile = `${directory}/demo-credentials.json`;
const accounts = [
  { email: 'superadmin@acceso.local', name: 'Installation Admin Demo', role: null },
  { email: 'admin@demo.acceso.local', name: 'Community Admin Demo', role: 'ORGANIZATION_ADMIN' },
  { email: 'resident@demo.acceso.local', name: 'Resident Demo', role: 'RESIDENT' },
  { email: 'guard@demo.acceso.local', name: 'Guard Demo', role: 'SECURITY_GUARD' },
] as const;

async function main() {
  if (process.env.NODE_ENV !== 'development')
    throw new Error('Demo seed requires NODE_ENV=development.');
  const database = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(database.hostname)) {
    throw new Error('Demo seed refuses remote databases.');
  }
  const existing = await prisma.user.count({
    where: { email: { notIn: accounts.map((a) => a.email) } },
  });
  if (existing) throw new Error('Demo seed refuses databases containing non-demo accounts.');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  let credentials: { password: string; accounts: string[] };
  try {
    credentials = JSON.parse(await readFile(credentialFile, 'utf8'));
    if (typeof credentials.password !== 'string' || credentials.password.length < 24) {
      throw new Error(
        'Invalid demo credentials file. Restore it or remove it to generate a new password.',
      );
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    credentials = {
      password: randomBytes(24).toString('base64url'),
      accounts: accounts.map((a) => a.email),
    };
    await writeFile(credentialFile, JSON.stringify(credentials, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
  }
  const passwordHash = await hashPassword(credentials.password);
  await prisma.$transaction(async (tx) => {
    const organization = await tx.organization.upsert({
      where: { id: 'demo-org' },
      update: {},
      create: { id: 'demo-org', name: 'Demo Community' },
    });
    const unit = await tx.unit.upsert({
      where: { organizationId_code: { organizationId: organization.id, code: '101' } },
      update: {},
      create: { organizationId: organization.id, code: '101', displayName: 'Home 101' },
    });
    const gate = await tx.gate.upsert({
      where: { organizationId_code: { organizationId: organization.id, code: 'main' } },
      update: {},
      create: { organizationId: organization.id, code: 'main', name: 'Main entrance' },
    });
    for (const account of accounts) {
      const user = await tx.user.upsert({
        where: { email: account.email },
        update: { passwordHash },
        create: {
          email: account.email,
          fullName: account.name,
          passwordHash,
          platformRole: account.role === null ? 'PLATFORM_SUPER_ADMIN' : null,
        },
      });
      if (!account.role) continue;
      const membership = await tx.organizationMembership.upsert({
        where: { userId_organizationId: { userId: user.id, organizationId: organization.id } },
        update: {},
        create: { userId: user.id, organizationId: organization.id, role: account.role },
      });
      if (account.role === 'RESIDENT')
        await tx.residentUnitMembership.upsert({
          where: { unitId_userId: { unitId: unit.id, userId: user.id } },
          update: {},
          create: {
            organizationId: organization.id,
            unitId: unit.id,
            userId: user.id,
            relationshipType: 'OWNER',
            isPrimary: true,
          },
        });
      if (account.role === 'SECURITY_GUARD')
        await tx.guardGateAssignment.upsert({
          where: { membershipId_gateId: { membershipId: membership.id, gateId: gate.id } },
          update: {},
          create: { organizationId: organization.id, membershipId: membership.id, gateId: gate.id },
        });
    }
  });
  process.stdout.write(
    'Demo ready. Read .local/demo-credentials.json locally to sign in. Never publish that file.\n',
  );
}
main()
  .catch(() => {
    console.error(
      'Demo setup failed. Check the database, environment and private credentials file. No credentials were printed.',
    );
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
