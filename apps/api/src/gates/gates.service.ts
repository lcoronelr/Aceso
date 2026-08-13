import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@acceso/database';
import type { CreateGateRequest, ListGatesQuery, UpdateGateRequest } from '@acceso/validation';
import type { GateDetailDto, GateDto, PaginatedDto } from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { buildPaginationMeta, paginationSkip } from '../common/pagination.util.js';

interface ActorContext {
  userId: string;
  ipAddress?: string | null;
  requestId?: string | null;
}

const GATE_CODE_CONFLICT_MESSAGE = 'A gate with this code already exists in this organization.';

@Injectable()
export class GatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(organizationId: string, query: ListGatesQuery): Promise<PaginatedDto<GateDto>> {
    const where: Prisma.GateWhereInput = {
      organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { code: { contains: query.search, mode: 'insensitive' } },
              { name: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.gate.findMany({
        where,
        include: { _count: { select: { guards: { where: { status: 'ACTIVE' } } } } },
        orderBy: { name: 'asc' },
        skip: paginationSkip(query.page, query.limit),
        take: query.limit,
      }),
      this.prisma.gate.count({ where }),
    ]);

    return {
      data: rows.map((row) => this.toDto(row)),
      pagination: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async create(
    organizationId: string,
    body: CreateGateRequest,
    actor: ActorContext,
  ): Promise<GateDto> {
    let gate;
    try {
      gate = await this.prisma.gate.create({
        data: {
          organizationId,
          name: body.name,
          code: body.code,
          description: body.description,
        },
      });
    } catch (error) {
      throw this.mapUniqueConstraintError(error);
    }

    await this.audit.record({
      organizationId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'GATE_CREATED',
      targetType: 'Gate',
      targetId: gate.id,
      metadata: { code: gate.code, name: gate.name },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return this.toDto({ ...gate, _count: { guards: 0 } });
  }

  async getDetail(organizationId: string, gateId: string): Promise<GateDetailDto> {
    const gate = await this.prisma.gate.findFirst({
      where: { id: gateId, organizationId },
      include: {
        guards: {
          where: { status: 'ACTIVE' },
          include: { membership: { include: { user: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!gate) {
      throw new NotFoundException('Gate not found.');
    }

    return {
      ...this.toDto({ ...gate, _count: { guards: gate.guards.length } }),
      guards: gate.guards.map((assignment) => ({
        membershipId: assignment.membershipId,
        userId: assignment.membership.userId,
        fullName: assignment.membership.user.fullName,
        email: assignment.membership.user.email,
      })),
    };
  }

  async update(
    organizationId: string,
    gateId: string,
    body: UpdateGateRequest,
    actor: ActorContext,
  ): Promise<GateDto> {
    let gate;
    try {
      gate = await this.prisma.gate.update({
        where: { id_organizationId: { id: gateId, organizationId } },
        data: body,
        include: { _count: { select: { guards: { where: { status: 'ACTIVE' } } } } },
      });
    } catch (error) {
      if (this.isNotFoundError(error)) {
        throw new NotFoundException('Gate not found.');
      }
      throw this.mapUniqueConstraintError(error);
    }

    await this.audit.record({
      organizationId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'GATE_UPDATED',
      targetType: 'Gate',
      targetId: gate.id,
      metadata: { fields: Object.keys(body) },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return this.toDto(gate);
  }

  private toDto(gate: {
    id: string;
    organizationId: string;
    name: string;
    code: string;
    description: string | null;
    status: string;
    createdAt: Date;
    updatedAt: Date;
    _count: { guards: number };
  }): GateDto {
    return {
      id: gate.id,
      organizationId: gate.organizationId,
      name: gate.name,
      code: gate.code,
      description: gate.description,
      status: gate.status as GateDto['status'],
      guardCount: gate._count.guards,
      createdAt: gate.createdAt.toISOString(),
      updatedAt: gate.updatedAt.toISOString(),
    };
  }

  private isNotFoundError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'P2025'
    );
  }

  private mapUniqueConstraintError(error: unknown): Error {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'P2002'
    ) {
      return new ConflictException(GATE_CODE_CONFLICT_MESSAGE);
    }
    return error as Error;
  }
}
