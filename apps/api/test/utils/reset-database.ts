import type { PrismaService } from '../../src/prisma/prisma.service.js';

/**
 * Deletes all Phase 2 rows in FK-safe (children-first) order, so each
 * integration test starts from a clean, known state against the real
 * test database rather than mocking tenant isolation.
 */
export async function resetDatabase(prisma: PrismaService): Promise<void> {
  await prisma.refreshToken.deleteMany();
  await prisma.session.deleteMany();
  await prisma.auditEvent.deleteMany();
  await prisma.organizationMembership.deleteMany();
  await prisma.user.deleteMany();
  await prisma.organization.deleteMany();
}
