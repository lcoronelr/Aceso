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

  // Second gate (Phase 7 pilot seed): demonstrates the gate selector on
  // /security when a guard is assigned to more than one gate, and gives
  // the admin gates list something beyond a single row. No guard is
  // assigned here by default — Entrada Principal remains the one the
  // demo guard actually operates.
  await prisma.gate.upsert({
    where: { organizationId_code: { organizationId: organization.id, code: 'servicio' } },
    update: {},
    create: {
      organizationId: organization.id,
      code: 'servicio',
      name: 'Entrada de Servicio',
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

  // Visitor registration + access pass (Phase 5): a second demo
  // invitation that's already REGISTERED, with its own Visitor,
  // VisitorIdentity, ConsentRecord, and AccessPass — so the resident UI's
  // "registered" state and the /p/[token] QR pass view both have
  // something real to show immediately after `pnpm db:seed`, without
  // requiring a manual registration first. Fixed raw pass token for the
  // same reproducibility reason as DEMO_INVITATION_RAW_TOKEN above — a
  // real pass token is always freshly CSPRNG-generated.
  const DEMO_REGISTERED_INVITATION_RAW_TOKEN = 'demo-registered-invitation-token-do-not-use';
  const DEMO_PASS_RAW_TOKEN = 'demo-access-pass-token-do-not-use-in-production';
  const demoRegisteredValidFrom = new Date();
  const demoRegisteredValidUntil = new Date(
    demoRegisteredValidFrom.getTime() + 24 * 60 * 60 * 1000,
  );

  const demoVisitor = await prisma.visitor.upsert({
    where: { id: 'demo-visitor-1' },
    update: {},
    create: {
      id: 'demo-visitor-1',
      organizationId: organization.id,
      fullName: 'Carlos Visitante Demo',
      phone: null,
    },
  });

  await prisma.visitorIdentity.upsert({
    where: { id: 'demo-visitor-identity-1' },
    update: {},
    create: {
      id: 'demo-visitor-identity-1',
      organizationId: organization.id,
      visitorId: demoVisitor.id,
      documentType: 'CEDULA',
      documentNumberLast4: '9001',
      documentLookupHash: null,
      verificationStatus: 'SELF_REPORTED',
    },
  });

  const demoRegisteredInvitation = await prisma.invitation.upsert({
    where: { id: 'demo-invitation-registered-1' },
    update: {},
    create: {
      id: 'demo-invitation-registered-1',
      organizationId: organization.id,
      unitId: casa34.id,
      createdByUserId: resident.id,
      visitorName: 'Carlos Visitante Demo',
      type: 'DAY_PASS',
      status: 'REGISTERED',
      validFrom: demoRegisteredValidFrom,
      validUntil: demoRegisteredValidUntil,
      maxUses: null,
      registrationTokenHash: hashToken(DEMO_REGISTERED_INVITATION_RAW_TOKEN),
      registrationTokenExpiresAt: demoRegisteredValidUntil,
      registeredAt: new Date(),
    },
  });

  await prisma.consentRecord.upsert({
    where: { id: 'demo-consent-1' },
    update: {},
    create: {
      id: 'demo-consent-1',
      organizationId: organization.id,
      visitorId: demoVisitor.id,
      invitationId: demoRegisteredInvitation.id,
      consentType: 'DATA_PROCESSING',
      policyVersion: 'aviso-privacidad-2026-10-v1',
    },
  });

  await prisma.accessPass.upsert({
    where: { id: 'demo-access-pass-1' },
    update: {},
    create: {
      id: 'demo-access-pass-1',
      organizationId: organization.id,
      invitationId: demoRegisteredInvitation.id,
      visitorId: demoVisitor.id,
      unitId: casa34.id,
      status: 'ACTIVE',
      tokenHash: hashToken(DEMO_PASS_RAW_TOKEN),
      validFrom: demoRegisteredValidFrom,
      validUntil: demoRegisteredValidUntil,
      maxUses: null,
    },
  });

  // Access event (Phase 6): one demo ENTRY against the demo access pass,
  // so /admin/access (both the log and "currently inside" list) has
  // something real to show immediately after `pnpm db:seed`, and so the
  // demo guard's login lands on a /security portal whose gate has actual
  // history. Never sets useCount/status on the AccessPass itself here —
  // this is purely a historical event row, not a re-run of the atomic
  // redemption transaction (which only SecurityService performs).
  await prisma.accessEvent.upsert({
    where: { id: 'demo-access-event-entry-1' },
    update: {},
    create: {
      id: 'demo-access-event-entry-1',
      organizationId: organization.id,
      visitorId: demoVisitor.id,
      accessPassId: 'demo-access-pass-1',
      invitationId: demoRegisteredInvitation.id,
      unitId: casa34.id,
      gateId: mainGate.id,
      guardUserId: guard.id,
      guardMembershipId: guardMembership.id,
      eventType: 'ENTRY',
      identityCheckResult: 'MATCHED',
    },
  });

  // Notification (Phase 7): the in-app notification a real ENTRY would
  // have queued for the resident — written directly here since seed.ts
  // bypasses SecurityService entirely, but shaped identically to what
  // NotificationsService.queueAndDispatch produces, so /resident/
  // notifications has something real to show immediately after
  // `pnpm db:seed`.
  await prisma.notification.upsert({
    where: { id: 'demo-notification-entry-1' },
    update: {},
    create: {
      id: 'demo-notification-entry-1',
      organizationId: organization.id,
      recipientUserId: resident.id,
      type: 'VISITOR_ENTERED',
      channel: 'IN_APP',
      status: 'SENT',
      templateKey: 'visitor_entered',
      payload: {
        visitorName: demoVisitor.fullName,
        gateName: mainGate.name,
        occurredAt: new Date().toISOString(),
      },
      sentAt: new Date(),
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
  console.warn(
    `Seeded demo REGISTERED invitation + access pass. Visitor form: /i/${DEMO_REGISTERED_INVITATION_RAW_TOKEN} ` +
      `(already registered) — QR pass view: /p/${DEMO_PASS_RAW_TOKEN}`,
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
