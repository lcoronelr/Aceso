/** Operator-only bootstrap. No HTTP endpoint, fixed password, or promotion of existing users. */
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { hashPassword } from '@acceso/security';
import { PrismaClient } from '../generated/client/index.js';

const prisma = new PrismaClient();
async function main() {
  if (!process.stdin.isTTY)
    throw new Error('Run this command in an interactive operator terminal.');
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  let email: string, fullName: string;
  try {
    email = (await prompt.question('First administrator email: ')).trim().toLowerCase();
    fullName = (await prompt.question('Administrator display name: ')).trim();
  } finally {
    prompt.close();
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !fullName)
    throw new Error('Enter a valid email and display name.');
  const password = randomBytes(24).toString('base64url');
  const passwordHash = await hashPassword(password);
  const directory = fileURLToPath(new URL('../../../.local/', import.meta.url));
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const path = `${directory}/administrator-${randomBytes(8).toString('hex')}.json`;
  let written = false;
  try {
    await prisma.$transaction(async (tx) => {
      // Serialize bootstrap attempts; never reset or promote an existing account.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(78190423)`;
      if (await tx.user.count())
        throw new Error(
          'Bootstrap requires an empty user database. Use existing account recovery instead.',
        );
      const user = await tx.user.create({
        data: { email, fullName, passwordHash, platformRole: 'PLATFORM_SUPER_ADMIN' },
      });
      await tx.auditEvent.create({
        data: {
          actorType: 'SYSTEM',
          action: 'INSTALLATION_ADMIN_CREATED',
          targetType: 'User',
          targetId: user.id,
        },
      });
      await writeFile(path, JSON.stringify({ email, password }, null, 2) + '\n', {
        flag: 'wx',
        mode: 0o600,
      });
      written = true;
    });
  } catch (error) {
    if (written) await unlink(path);
    throw error;
  }
  process.stdout.write(
    `Administrator created. Read the private credential file locally: ${path}\n`,
  );
  process.stdout.write(
    'Sign in, create your community in /platform, then store the password securely and remove the file.\n',
  );
}
main()
  .catch(() => {
    console.error(
      'Administrator bootstrap failed. It requires an empty migrated database and an interactive terminal. No credentials were printed.',
    );
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
