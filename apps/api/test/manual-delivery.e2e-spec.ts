import 'reflect-metadata';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { hashToken } from '@acceso/security';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { PasswordResetService } from '../src/auth/password-reset.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { createUserWithMembership } from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

describe('Manual account delivery', () => {
  let app: INestApplication, prisma: PrismaService, directory: string;
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'acceso-manual-integration-'));
    app = await createTestApp({ EMAIL_PROVIDER: 'manual', EMAIL_OUTBOX_DIR: directory });
    prisma = app.get(PrismaService);
  });
  beforeEach(async () => {
    await resetDatabase(prisma);
    await Promise.all((await readdir(directory)).map((name) => rm(join(directory, name))));
  });
  afterAll(async () => {
    await app?.close();
    await rm(directory, { recursive: true, force: true });
  });
  async function messages() {
    return Promise.all(
      (await readdir(directory)).map(async (name) =>
        JSON.parse(await readFile(join(directory, name), 'utf8')),
      ),
    );
  }
  it('labels provisioned links as manual rather than claiming email delivery', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);
    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/residents`)
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'new@example.test', fullName: 'Test Resident' });
    expect(response.status).toBe(201);
    expect(response.body.activation.deliveryStatus).toBe('MANUAL');
    const [message] = await messages();
    expect(message.templateKey).toBe('account_activation');
    expect(message.payload.activationUrl).toBe(response.body.activation.activationUrl);
  });
  it('keeps recovery tokens private, avoids enumeration, and permits one reset only', async () => {
    const { user } = await createUserWithMembership(prisma, 'RESIDENT');
    const http = request(app.getHttpServer());
    const known = await http
      .post('/api/v1/auth/password-reset/request')
      .send({ email: user.email });
    await app.get(PasswordResetService).drain();
    const unknown = await http
      .post('/api/v1/auth/password-reset/request')
      .send({ email: 'missing@example.test' });
    await app.get(PasswordResetService).drain();
    expect(known.status).toBe(204);
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    const outbox = await messages();
    expect(outbox).toHaveLength(1);
    const raw = new URL(outbox[0].payload.resetUrl).searchParams.get('token')!;
    expect(JSON.stringify(known.body)).not.toContain(raw);
    const stored = await prisma.passwordResetToken.findFirstOrThrow({ where: { userId: user.id } });
    expect(stored.tokenHash).toBe(hashToken(raw));
    const service = app.get(PasswordResetService);
    await service.complete(raw, 'integration-only-new-password', {});
    await expect(service.complete(raw, 'integration-only-new-password', {})).rejects.toThrow();
  });
});
