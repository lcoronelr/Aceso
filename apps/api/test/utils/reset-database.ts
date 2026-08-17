import type { PrismaService } from '../../src/prisma/prisma.service.js';

/**
 * Deletes all rows in FK-safe (children-first) order, so each integration
 * test starts from a clean, known state against the real test database
 * rather than mocking tenant isolation.
 */
export async function resetDatabase(prisma: PrismaService): Promise<void> {
  await prisma.refreshToken.deleteMany();
  await prisma.session.deleteMany();
  await prisma.activationToken.deleteMany();
  await prisma.auditEvent.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.notificationPreference.deleteMany();
  await prisma.accessEvent.deleteMany();
  await prisma.consentRecord.deleteMany();
  await prisma.accessPass.deleteMany();
  await prisma.visitorIdentity.deleteMany();
  await prisma.visitor.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.guardGateAssignment.deleteMany();
  await prisma.residentUnitMembership.deleteMany();
  await prisma.organizationMembership.deleteMany();
  await prisma.gate.deleteMany();
  await prisma.unit.deleteMany();
  await prisma.organizationPolicy.deleteMany();
  await prisma.user.deleteMany();
  await prisma.organization.deleteMany();
}
