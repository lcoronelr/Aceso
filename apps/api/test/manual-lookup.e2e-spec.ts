import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { resetRateLimits } from './utils/reset-rate-limits.js';
import {
  createAccessPass,
  createInvitation,
  createUnit,
  createUserWithMembership,
  createVisitor,
  setupGateAndPass,
} from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

/**
 * No-QR fallback, policy "pass lookup only": the pass the resident issued
 * is the only authorization basis, the identity check is mandatory, and
 * the entry is marked MANUAL_LOOKUP with reason and authorizer.
 */
describe('Gate pass lookup without QR (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    await resetRateLimits(app);
  });

  async function scenario(overrides: Parameters<typeof setupGateAndPass>[1] = {}) {
    const setup = await setupGateAndPass(prisma, overrides);
    await prisma.visitor.update({
      where: { id: setup.visitor.id },
      data: { fullName: 'Ana María Pérez' },
    });
    const token = await accessTokenFor(app, setup.guardUser.email);
    const http = () => request(app.getHttpServer());
    const lookup = (body: object) =>
      http()
        .post(`/api/v1/security/gates/${setup.gate.id}/lookup`)
        .set('Authorization', `Bearer ${token}`)
        .send(body);
    const manualEntry = (body: object) =>
      http()
        .post(`/api/v1/security/gates/${setup.gate.id}/manual-entries`)
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: 'PHONE_UNAVAILABLE', idempotencyKey: randomUUID(), ...body });
    return { ...setup, token, lookup, manualEntry };
  }

  it('finds a usable pass by home and part of the visitor name, case-insensitively', async () => {
    const { lookup, unit, accessPass } = await scenario();

    const response = await lookup({ unitId: unit.id, visitorName: 'maría' });

    expect(response.status).toBe(201);
    expect(response.body).toEqual([
      expect.objectContaining({
        accessPassId: accessPass.id,
        visitorName: 'Ana María Pérez',
        unitLabel: unit.displayName,
      }),
    ]);
  });

  it('never lists passes for another home, another community, or that cannot be used now', async () => {
    const { lookup, organization, unit, resident } = await scenario();
    const otherHome = await createUnit(prisma, organization.id);
    for (const [unitId, overrides] of [
      [otherHome.id, {}],
      [unit.id, { status: 'REVOKED' as const }],
      [unit.id, { validUntil: new Date(Date.now() - 60_000) }],
    ] as const) {
      const visitor = await createVisitor(prisma, organization.id, { fullName: 'Ana Otra' });
      const { invitation: other } = await createInvitation(
        prisma,
        organization.id,
        unitId,
        resident.id,
      );
      await createAccessPass(prisma, organization.id, other.id, visitor.id, unitId, overrides);
    }
    const blocked = await createVisitor(prisma, organization.id, { fullName: 'Ana Bloqueada' });
    await prisma.visitor.update({ where: { id: blocked.id }, data: { status: 'BLOCKED' } });
    const { invitation: blockedInvitation } = await createInvitation(
      prisma,
      organization.id,
      unit.id,
      resident.id,
    );
    await createAccessPass(prisma, organization.id, blockedInvitation.id, blocked.id, unit.id);
    // A visitor with the same name in a different community.
    const elsewhere = await setupGateAndPass(prisma);
    await prisma.visitor.update({
      where: { id: elsewhere.visitor.id },
      data: { fullName: 'Ana Externa' },
    });

    const response = await lookup({ unitId: unit.id, visitorName: 'Ana' });

    expect(response.body.map((c: { visitorName: string }) => c.visitorName)).toEqual([
      'Ana María Pérez',
    ]);
  });

  it('requires both the home and at least two letters of the name', async () => {
    const { lookup, unit } = await scenario();
    expect((await lookup({ unitId: unit.id, visitorName: 'A' })).status).toBe(400);
    expect((await lookup({ visitorName: 'Ana' })).status).toBe(400);
  });

  it('is limited to gates the guard is assigned to', async () => {
    const { token } = await scenario();
    const other = await setupGateAndPass(prisma);
    const response = await request(app.getHttpServer())
      .post(`/api/v1/security/gates/${other.gate.id}/lookup`)
      .set('Authorization', `Bearer ${token}`)
      .send({ unitId: other.unit.id, visitorName: 'Test' });
    expect(response.status).toBe(403);
  });

  it('requires a matched document even when the community does not normally ask for one', async () => {
    const { manualEntry, accessPass, organization } = await scenario();
    await prisma.organizationPolicy.create({
      data: { organizationId: organization.id, requireGateIdentityCheck: false },
    });

    const notPresented = await manualEntry({
      accessPassId: accessPass.id,
      identityCheck: 'NOT_PRESENTED',
    });
    expect(notPresented.body).toMatchObject({
      decision: 'DENIED',
      reason: 'IDENTITY_NOT_PRESENTED',
    });

    const matched = await manualEntry({ accessPassId: accessPass.id, identityCheck: 'MATCHED' });
    expect(matched.body.decision).toBe('AUTHORIZED');
  });

  it('records the entry as a manual lookup with reason and the authorizing resident', async () => {
    const { manualEntry, accessPass, resident, organization, guardUser } = await scenario();

    const response = await manualEntry({
      accessPassId: accessPass.id,
      identityCheck: 'MATCHED',
      reason: 'QR_UNREADABLE',
    });
    expect(response.body.decision).toBe('AUTHORIZED');

    const event = await prisma.accessEvent.findFirstOrThrow({ where: { eventType: 'ENTRY' } });
    expect(event).toMatchObject({ guardUserId: guardUser.id, identityCheckResult: 'MATCHED' });
    expect(event.metadata).toEqual({
      method: 'MANUAL_LOOKUP',
      reason: 'QR_UNREADABLE',
      authorizedByUserId: resident.id,
    });
    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: { action: 'MANUAL_LOOKUP_ENTRY_CONFIRMED' },
    });
    expect(audit.metadata).toMatchObject({
      reason: 'QR_UNREADABLE',
      authorizedByUserId: resident.id,
    });

    // Distinguishable in the administrator's access log.
    const { user: admin } = await createUserWithMembership(
      prisma,
      'ORGANIZATION_ADMIN',
      organization.id,
    );
    const log = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/access`)
      .set('Authorization', `Bearer ${await accessTokenFor(app, admin.email)}`);
    expect(log.body.data[0]).toMatchObject({
      eventType: 'ENTRY',
      entryMethod: 'MANUAL_LOOKUP',
      manualReason: 'QR_UNREADABLE',
    });
  });

  it('consumes a single-use pass exactly like a QR entry, and is idempotent per key', async () => {
    const { manualEntry, accessPass, rawToken, gate, token } = await scenario({ maxUses: 1 });
    const key = randomUUID();

    const first = await manualEntry({
      accessPassId: accessPass.id,
      identityCheck: 'MATCHED',
      idempotencyKey: key,
    });
    const retry = await manualEntry({
      accessPassId: accessPass.id,
      identityCheck: 'MATCHED',
      idempotencyKey: key,
    });
    expect(retry.body.event.id).toBe(first.body.event.id);

    const viaQr = await request(app.getHttpServer())
      .post(`/api/v1/security/gates/${gate.id}/entries`)
      .set('Authorization', `Bearer ${token}`)
      .send({ token: rawToken, identityCheck: 'MATCHED', idempotencyKey: randomUUID() });
    expect(viaQr.body).toMatchObject({ decision: 'DENIED', reason: 'PASS_USED' });
  });

  it('cannot admit with a pass id from another community', async () => {
    const { manualEntry } = await scenario();
    const foreign = await setupGateAndPass(prisma);

    const response = await manualEntry({
      accessPassId: foreign.accessPass.id,
      identityCheck: 'MATCHED',
    });

    expect(response.body.decision).toBe('INVALID');
    expect(await prisma.accessEvent.count({ where: { accessPassId: foreign.accessPass.id } })).toBe(
      0,
    );
  });

  it('denies a pass revoked after the lookup', async () => {
    const { manualEntry, accessPass } = await scenario();
    await prisma.accessPass.update({
      where: { id: accessPass.id },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });
    const response = await manualEntry({ accessPassId: accessPass.id, identityCheck: 'MATCHED' });
    expect(response.body.decision).toBe('DENIED');
  });

  it('audits each search by home and result count, never the typed name', async () => {
    const { lookup, unit } = await scenario();
    await lookup({ unitId: unit.id, visitorName: 'Pérez' });

    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: { action: 'MANUAL_LOOKUP_SEARCHED' },
    });
    expect(audit).toMatchObject({
      targetId: unit.id,
      metadata: expect.objectContaining({ results: 1 }),
    });
    expect(JSON.stringify(audit)).not.toContain('Pérez');
  });
});
