import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { createResidentUnitMembership, createUser, setupGateAndPass } from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

/**
 * The resident sees the latest gate attempt next to (never instead of) the
 * pass status: a denial is reported but does not revoke or consume the pass.
 */
describe('Resident view of the latest gate attempt (e2e)', () => {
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
  });

  async function scenario(maxUses: number | null = 1) {
    const setup = await setupGateAndPass(prisma, { maxUses });
    const residentToken = await accessTokenFor(app, setup.resident.email);
    const guardToken = await accessTokenFor(app, setup.guardUser.email);
    const http = () => request(app.getHttpServer());
    const attempt = (identityCheck: 'MATCHED' | 'MISMATCH' | 'NOT_PRESENTED') =>
      http()
        .post(`/api/v1/security/gates/${setup.gate.id}/entries`)
        .set('Authorization', `Bearer ${guardToken}`)
        .send({ token: setup.rawToken, identityCheck, idempotencyKey: randomUUID() });
    const detail = async (token = residentToken) =>
      http()
        .get(`/api/v1/me/invitations/${setup.invitation.id}`)
        .set('Authorization', `Bearer ${token}`);
    const list = async () =>
      (await http().get('/api/v1/me/invitations').set('Authorization', `Bearer ${residentToken}`))
        .body.data as { id: string; accessPass: { latestAttempt?: unknown } | null }[];
    return { ...setup, attempt, detail, list, http, residentToken };
  }

  it('reports no attempt before the visitor reaches the gate', async () => {
    const s = await scenario();
    const response = await s.detail();
    expect(response.body.accessPass).toMatchObject({ status: 'ACTIVE', latestAttempt: null });
  });

  it('shows an ID-not-presented denial while the pass stays active and unconsumed', async () => {
    const s = await scenario();
    expect((await s.attempt('NOT_PRESENTED')).body).toMatchObject({
      decision: 'DENIED',
      reason: 'IDENTITY_NOT_PRESENTED',
    });

    const response = await s.detail();
    expect(response.body.accessPass).toMatchObject({
      status: 'ACTIVE',
      latestAttempt: { outcome: 'DENIED', reason: 'ID_NOT_PRESENTED' },
    });
    expect(Date.parse(response.body.accessPass.latestAttempt.occurredAt)).not.toBeNaN();
    const pass = await prisma.accessPass.findUniqueOrThrow({ where: { id: s.accessPass.id } });
    expect(pass).toMatchObject({ status: 'ACTIVE', useCount: 0 });
    // The list carries the same summary.
    const row = (await s.list()).find((invitation) => invitation.id === s.invitation.id);
    expect(row?.accessPass?.latestAttempt).toMatchObject({
      outcome: 'DENIED',
      reason: 'ID_NOT_PRESENTED',
    });
  });

  it('reports an identity mismatch, then a successful retry supersedes it', async () => {
    const s = await scenario();
    await s.attempt('MISMATCH');
    expect((await s.detail()).body.accessPass.latestAttempt).toMatchObject({
      outcome: 'DENIED',
      reason: 'ID_MISMATCH',
    });

    expect((await s.attempt('MATCHED')).body.decision).toBe('AUTHORIZED');

    const after = (await s.detail()).body.accessPass;
    // Single-use: the confirmed entry (not the denial) used the pass.
    expect(after).toMatchObject({
      status: 'USED',
      latestAttempt: { outcome: 'ENTRY', reason: null },
    });
    expect(after.lastEntryAt).toBe(after.latestAttempt.occurredAt);
  });

  it('shows a later denial after an entry on a multi-use pass', async () => {
    const s = await scenario(null);
    await s.attempt('MATCHED');
    await s.attempt('NOT_PRESENTED');
    expect((await s.detail()).body.accessPass).toMatchObject({
      status: 'ACTIVE',
      latestAttempt: { outcome: 'DENIED', reason: 'ID_NOT_PRESENTED' },
    });
  });

  it('keeps a revoked status after a denial, with the denial still the latest attempt', async () => {
    const s = await scenario();
    await s.attempt('NOT_PRESENTED');
    const revoked = await s
      .http()
      .post(`/api/v1/me/invitations/${s.invitation.id}/pass/revoke`)
      .set('Authorization', `Bearer ${s.residentToken}`)
      .send({});
    expect(revoked.status).toBe(201);
    expect((await s.detail()).body.accessPass).toMatchObject({
      status: 'REVOKED',
      latestAttempt: { outcome: 'DENIED' },
    });
  });

  it('is visible only to the resident who created the invitation', async () => {
    const s = await scenario();
    await s.attempt('NOT_PRESENTED');

    // Another resident of the same home, and a resident of another community.
    const neighbour = await createUser(prisma);
    await prisma.organizationMembership.create({
      data: { userId: neighbour.id, organizationId: s.organization.id, role: 'RESIDENT' },
    });
    await createResidentUnitMembership(prisma, s.organization.id, s.unit.id, neighbour.id);
    const outsider = (await setupGateAndPass(prisma)).resident;

    for (const user of [neighbour, outsider]) {
      const token = await accessTokenFor(app, user.email);
      expect((await s.detail(token)).status).toBe(404);
      const list = await s
        .http()
        .get('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`);
      expect(list.body.data.map((row: { id: string }) => row.id)).not.toContain(s.invitation.id);
    }
  });

  it('never exposes the guard or event internals in the summary', async () => {
    const s = await scenario();
    await s.attempt('NOT_PRESENTED');
    const body = JSON.stringify((await s.detail()).body.accessPass);
    expect(body).not.toContain(s.guardUser.id);
    expect(body).not.toContain(s.guardUser.email);
    expect(body).not.toContain('IDENTITY_NOT_PRESENTED');
    expect(Object.keys((await s.detail()).body.accessPass.latestAttempt).sort()).toEqual([
      'occurredAt',
      'outcome',
      'reason',
    ]);
  });
});
