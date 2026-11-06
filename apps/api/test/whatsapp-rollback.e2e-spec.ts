import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { createResidentWithUnit } from './utils/fixtures.js';

/**
 * Verifies scripts/whatsapp-rollback/*.sql (docs/operations.md "Rolling back
 * past the WhatsApp outcome migration") against the isolated test database
 * only. The "older worker" predicates below are copied verbatim from commit
 * 38e59e9, the last release whose code predates migration
 * 20261107000000_bind_whatsapp_consent_and_outcomes:
 *   retryDueWhatsApp: channel WHATSAPP, status in (PENDING, FAILED),
 *     attemptCount < 3, scheduledAt null or due, created within 30 min.
 *   deliverWhatsApp: proceeds unless status SENT, attemptCount >= 3, or
 *     scheduledAt in the future.
 */
const OLD_MAX_ATTEMPTS = 3;
const OLD_STATUSES = ['PENDING', 'SENT', 'FAILED'];

function statements(file: string): string[] {
  const sql = readFileSync(resolve('../../scripts/whatsapp-rollback', file), 'utf8'); // vitest runs from apps/api
  return sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(/;\s*(?:\n|$)/)
    .map((statement) => statement.trim())
    .filter(Boolean);
}

describe('WhatsApp rollback procedure (e2e, isolated test database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  const dropArchive = () =>
    prisma.$executeRawUnsafe('DROP TABLE IF EXISTS whatsapp_rollback_archive');

  beforeEach(async () => {
    await dropArchive();
    await resetDatabase(prisma);
  });

  afterEach(dropArchive);

  async function run(file: string) {
    await prisma.$transaction(async (tx) => {
      for (const statement of statements(file)) await tx.$executeRawUnsafe(statement);
    });
  }

  /** One WhatsApp row in every state, all fresh and due: the worst case for a resend. */
  async function seed() {
    const { organization, user } = await createResidentWithUnit(prisma);
    const base = {
      organizationId: organization.id,
      recipientUserId: user.id,
      type: 'VISITOR_ENTERED' as const,
      channel: 'WHATSAPP' as const,
      templateKey: 'visitor_entered',
      payload: { visitorName: 'Visitante', gateName: 'Principal' },
      scheduledAt: new Date(Date.now() - 1000),
    };
    const rows = await Promise.all(
      (
        [
          ['PENDING', 0, null],
          ['FAILED', 1, 'META_130429'],
          ['SENDING', 1, null],
          ['ACCEPTED', 1, null],
          ['UNKNOWN', 1, 'TIMEOUT'],
          ['CANCELLED', 1, 'NOT_A_MEMBER'],
        ] as const
      ).map(([status, attemptCount, failureCode]) =>
        prisma.notification.create({
          data: {
            ...base,
            status,
            attemptCount,
            failureCode,
            providerMessageId: status === 'ACCEPTED' ? 'wamid.1' : null,
          },
        }),
      ),
    );
    const inApp = await prisma.notification.create({
      data: { ...base, channel: 'IN_APP', status: 'SENT', scheduledAt: null },
    });
    return { rows, inApp, byStatus: Object.fromEntries(rows.map((row) => [row.status, row])) };
  }

  const whatsappRows = () =>
    prisma.notification.findMany({ where: { channel: 'WHATSAPP' }, orderBy: { createdAt: 'asc' } });

  /** 38e59e9 retryDueWhatsApp's query, verbatim. */
  const olderSweep = () => {
    const now = new Date();
    return prisma.notification.findMany({
      where: {
        channel: 'WHATSAPP',
        status: { in: ['PENDING', 'FAILED'] },
        attemptCount: { lt: OLD_MAX_ATTEMPTS },
        OR: [{ scheduledAt: null }, { scheduledAt: { lte: now } }],
        createdAt: { gte: new Date(now.getTime() - 30 * 60_000) },
      },
      select: { id: true },
    });
  };

  /** 38e59e9 deliverWhatsApp's guard: true means it would attempt to send. */
  const olderDeliverWouldSend = (row: {
    status: string;
    attemptCount: number;
    scheduledAt: Date | null;
  }) =>
    !(
      row.status === 'SENT' ||
      row.attemptCount >= OLD_MAX_ATTEMPTS ||
      (row.scheduledAt && row.scheduledAt > new Date())
    );

  it('the unsafe old instruction (set everything to FAILED) would resend accepted and cancelled notices', async () => {
    await seed();
    await prisma.notification.updateMany({
      where: { channel: 'WHATSAPP' },
      data: { status: 'FAILED' },
    });
    expect((await olderSweep()).length).toBe(6);
  });

  it('leaves nothing an older worker would send, and nothing an older release cannot read', async () => {
    await seed();
    expect((await olderSweep()).length).toBeGreaterThan(0); // dangerous before preparing

    await run('prepare.sql');

    expect(await olderSweep()).toEqual([]);
    for (const row of await whatsappRows()) {
      expect(OLD_STATUSES).toContain(row.status);
      expect(olderDeliverWouldSend(row)).toBe(false);
    }
    const [checks] = await prisma.$queryRawUnsafe<{ sendable: bigint; unreadable: bigint }[]>(
      statements('verify.sql')
        .map((statement, i) => `(${statement}) AS ${i === 0 ? 'sendable' : 'unreadable'}`)
        .join(', ')
        .replace(/^/, 'SELECT '),
    );
    expect(Number(checks!.sendable)).toBe(0);
    expect(Number(checks!.unreadable)).toBe(0);
  });

  it('preserves the records: accepted becomes SENT, the rest keep their state in failureCode', async () => {
    const { byStatus, inApp } = await seed();
    await run('prepare.sql');

    const after = Object.fromEntries((await whatsappRows()).map((row) => [row.id, row]));
    expect(after[byStatus.ACCEPTED!.id]).toMatchObject({
      status: 'SENT',
      providerMessageId: 'wamid.1',
    });
    expect(after[byStatus.CANCELLED!.id]).toMatchObject({
      status: 'FAILED',
      failureCode: 'ROLLBACK_CANCELLED:NOT_A_MEMBER',
      attemptCount: 3,
    });
    expect(after[byStatus.UNKNOWN!.id]!.failureCode).toBe('ROLLBACK_UNKNOWN:TIMEOUT');
    expect(after[byStatus.SENDING!.id]!.failureCode).toBe('ROLLBACK_SENDING');
    expect(after[byStatus.PENDING!.id]).toMatchObject({
      status: 'FAILED',
      failureCode: 'ROLLBACK_PENDING',
    });
    // In-app notices are untouched.
    expect(await prisma.notification.findUniqueOrThrow({ where: { id: inApp.id } })).toMatchObject({
      status: 'SENT',
      failureCode: null,
    });
    const archived = await prisma.$queryRawUnsafe<{ count: bigint }[]>(
      'SELECT count(*) AS count FROM whatsapp_rollback_archive',
    );
    expect(Number(archived[0]!.count)).toBe(6);
  });

  it('refuses to run twice, so the archive of original states cannot be overwritten', async () => {
    await seed();
    await run('prepare.sql');
    await expect(run('prepare.sql')).rejects.toThrow();
    expect(
      (await whatsappRows()).filter((row) => row.failureCode?.startsWith('ROLLBACK_ROLLBACK')),
    ).toEqual([]);
  });

  it('after rolling forward, restores outcome labels without making anything sendable', async () => {
    const { byStatus } = await seed();
    await run('prepare.sql');

    await run('restore-after-roll-forward.sql');

    const after = Object.fromEntries((await whatsappRows()).map((row) => [row.id, row]));
    expect(after[byStatus.ACCEPTED!.id]!.status).toBe('ACCEPTED');
    expect(after[byStatus.UNKNOWN!.id]).toMatchObject({
      status: 'UNKNOWN',
      failureCode: 'TIMEOUT',
    });
    expect(after[byStatus.CANCELLED!.id]).toMatchObject({
      status: 'CANCELLED',
      failureCode: 'NOT_A_MEMBER',
    });
    expect(after[byStatus.SENDING!.id]).toMatchObject({
      status: 'UNKNOWN',
      failureCode: 'OUTCOME_NOT_RECORDED',
    });
    // Formerly PENDING/FAILED stay exhausted, so the current worker (which
    // retries only PENDING/FAILED below the attempt limit) sends nothing.
    expect(after[byStatus.PENDING!.id]).toMatchObject({ status: 'FAILED', attemptCount: 3 });
    expect(
      await prisma.notification.count({
        where: {
          channel: 'WHATSAPP',
          status: { in: ['PENDING', 'FAILED'] },
          attemptCount: { lt: 3 },
        },
      }),
    ).toBe(0);
  });
});
