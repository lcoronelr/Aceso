import { Injectable } from '@nestjs/common';
import type { PilotMetricsDto } from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';

function medianMinutes(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return Math.round(
    sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2,
  );
}

function byKey(rows: { key: string | null; count: number }[]): Record<string, number> {
  return Object.fromEntries(rows.map((row) => [row.key ?? 'UNKNOWN', row.count]));
}

/**
 * Pilot measurements derived from data the app already keeps — no extra
 * tracking. Entry-confirmation latency and scans that never reach an entry
 * are measured from the structured logs instead (docs/operations.md
 * "Pilot measurements").
 */
@Injectable()
export class PilotMetricsService {
  constructor(private readonly prisma: PrismaService) {}

  async forOrganization(organizationId: string, days: number): Promise<PilotMetricsDto> {
    const to = new Date();
    const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
    const period = { gte: from, lte: to };

    const [
      created,
      registered,
      revoked,
      expiredUnregistered,
      registrations,
      confirmed,
      denials,
      inApp,
      whatsapp,
      activationsPending,
      activationsExpired,
      activationEmailFailures,
      imports,
    ] = await Promise.all([
      this.prisma.invitation.count({ where: { organizationId, createdAt: period } }),
      this.prisma.invitation.count({ where: { organizationId, registeredAt: period } }),
      this.prisma.invitation.count({ where: { organizationId, revokedAt: period } }),
      this.prisma.invitation.count({
        where: { organizationId, registeredAt: null, revokedAt: null, validUntil: period },
      }),
      // Prisma, not raw SQL: the columns are naive UTC timestamps, and raw
      // Date parameters would be shifted by the session time zone.
      this.prisma.invitation.findMany({
        where: { organizationId, registeredAt: period },
        select: { createdAt: true, registeredAt: true },
      }),
      this.prisma.accessEvent.count({
        where: { organizationId, eventType: 'ENTRY', occurredAt: period },
      }),
      this.prisma.accessEvent.groupBy({
        by: ['decisionReason'],
        where: { organizationId, eventType: 'DENIED', occurredAt: period },
        _count: { _all: true },
      }),
      this.prisma.notification.count({
        where: { organizationId, channel: 'IN_APP', createdAt: period },
      }),
      this.prisma.notification.groupBy({
        by: ['status', 'failureCode'],
        where: { organizationId, channel: 'WHATSAPP', createdAt: period },
        _count: { _all: true },
      }),
      this.prisma.activationToken.count({
        where: {
          membership: { organizationId },
          usedAt: null,
          revokedAt: null,
          expiresAt: { gt: to },
        },
      }),
      this.prisma.activationToken.count({
        where: { membership: { organizationId }, usedAt: null, revokedAt: null, expiresAt: period },
      }),
      this.prisma.activationToken.count({
        where: { membership: { organizationId }, deliveryStatus: 'FAILED', createdAt: period },
      }),
      this.prisma.auditEvent.findMany({
        where: { organizationId, action: 'RESIDENT_IMPORT_COMPLETED', createdAt: period },
        select: { metadata: true },
      }),
    ]);

    const failedWhatsApp = whatsapp.filter((row) => row.status === 'FAILED');
    const whatsappCount = (status: string) =>
      whatsapp
        .filter((row) => row.status === status)
        .reduce((sum, row) => sum + row._count._all, 0);
    return {
      from: from.toISOString(),
      to: to.toISOString(),
      invitations: {
        created,
        registered,
        revoked,
        expiredUnregistered,
        medianMinutesToRegister: medianMinutes(
          registrations.map(
            (row) => (row.registeredAt!.getTime() - row.createdAt.getTime()) / 60_000,
          ),
        ),
      },
      entries: {
        confirmed,
        denied: denials.reduce((sum, row) => sum + row._count._all, 0),
        deniedByReason: byKey(
          denials.map((row) => ({ key: row.decisionReason, count: row._count._all })),
        ),
      },
      notifications: {
        inApp,
        whatsappAccepted: whatsappCount('ACCEPTED'),
        whatsappFailed: whatsappCount('FAILED'),
        whatsappUnknown: whatsappCount('UNKNOWN'),
        whatsappCancelled: whatsappCount('CANCELLED'),
        whatsappFailedByCode: byKey(
          failedWhatsApp.map((row) => ({ key: row.failureCode, count: row._count._all })),
        ),
      },
      support: {
        activationsPending,
        activationsExpired,
        activationEmailFailures,
        importsRun: imports.length,
        importRowErrors: imports.reduce(
          (sum, event) => sum + Number((event.metadata as { errors?: number } | null)?.errors ?? 0),
          0,
        ),
      },
    };
  }
}
