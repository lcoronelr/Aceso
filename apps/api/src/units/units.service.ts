import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@acceso/database';
import type { CreateUnitRequest, ListUnitsQuery, UpdateUnitRequest } from '@acceso/validation';
import type { PaginatedDto, UnitDetailDto, UnitDto } from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { buildPaginationMeta, paginationSkip } from '../common/pagination.util.js';

interface ActorContext {
  userId: string;
  ipAddress?: string | null;
  requestId?: string | null;
}

const UNIT_CODE_CONFLICT_MESSAGE = 'A unit with this code already exists in this organization.';

@Injectable()
export class UnitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(organizationId: string, query: ListUnitsQuery): Promise<PaginatedDto<UnitDto>> {
    const where: Prisma.UnitWhereInput = {
      organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { code: { contains: query.search, mode: 'insensitive' } },
              { displayName: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.unit.findMany({
        where,
        include: { _count: { select: { residents: { where: { status: 'ACTIVE' } } } } },
        orderBy: { displayName: 'asc' },
        skip: paginationSkip(query.page, query.limit),
        take: query.limit,
      }),
      this.prisma.unit.count({ where }),
    ]);

    return {
      data: rows.map((row) => this.toDto(row)),
      pagination: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async create(
    organizationId: string,
    body: CreateUnitRequest,
    actor: ActorContext,
  ): Promise<UnitDto> {
    let unit;
    try {
      unit = await this.prisma.unit.create({
        data: {
          organizationId,
          code: body.code,
          displayName: body.displayName,
          building: body.building,
          floor: body.floor,
          unitNumber: body.unitNumber,
          lotNumber: body.lotNumber,
        },
      });
    } catch (error) {
      throw this.mapUniqueConstraintError(error);
    }

    await this.audit.record({
      organizationId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'UNIT_CREATED',
      targetType: 'Unit',
      targetId: unit.id,
      metadata: { code: unit.code, displayName: unit.displayName },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return this.toDto({ ...unit, _count: { residents: 0 } });
  }

  async getDetail(organizationId: string, unitId: string): Promise<UnitDetailDto> {
    const unit = await this.prisma.unit.findFirst({
      where: { id: unitId, organizationId },
      include: {
        residents: {
          where: { status: 'ACTIVE' },
          include: { user: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!unit) {
      throw new NotFoundException('Unit not found.');
    }

    return {
      ...this.toDto({ ...unit, _count: { residents: unit.residents.length } }),
      residents: unit.residents.map((residency) => ({
        membershipId: residency.id,
        userId: residency.userId,
        fullName: residency.user.fullName,
        email: residency.user.email,
        relationshipType: residency.relationshipType,
        isPrimary: residency.isPrimary,
      })),
    };
  }

  async update(
    organizationId: string,
    unitId: string,
    body: UpdateUnitRequest,
    actor: ActorContext,
  ): Promise<UnitDto> {
    // Tenant scope is embedded directly in the WHERE clause via the
    // (id, organizationId) composite unique — a unit belonging to another
    // organization simply doesn't match and Prisma throws P2025 (not a
    // separate "fetch, then check organizationId in application code" step.
    let unit;
    try {
      unit = await this.prisma.unit.update({
        where: { id_organizationId: { id: unitId, organizationId } },
        data: body,
        include: { _count: { select: { residents: { where: { status: 'ACTIVE' } } } } },
      });
    } catch (error) {
      if (this.isNotFoundError(error)) {
        throw new NotFoundException('Unit not found.');
      }
      throw this.mapUniqueConstraintError(error);
    }

    await this.audit.record({
      organizationId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'UNIT_UPDATED',
      targetType: 'Unit',
      targetId: unit.id,
      metadata: { fields: Object.keys(body) },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return this.toDto(unit);
  }

  private toDto(unit: {
    id: string;
    organizationId: string;
    code: string;
    displayName: string;
    building: string | null;
    floor: string | null;
    unitNumber: string | null;
    lotNumber: string | null;
    status: string;
    createdAt: Date;
    updatedAt: Date;
    _count: { residents: number };
  }): UnitDto {
    return {
      id: unit.id,
      organizationId: unit.organizationId,
      code: unit.code,
      displayName: unit.displayName,
      building: unit.building,
      floor: unit.floor,
      unitNumber: unit.unitNumber,
      lotNumber: unit.lotNumber,
      status: unit.status as UnitDto['status'],
      residentCount: unit._count.residents,
      createdAt: unit.createdAt.toISOString(),
      updatedAt: unit.updatedAt.toISOString(),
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
      return new ConflictException(UNIT_CODE_CONFLICT_MESSAGE);
    }
    return error as Error;
  }
}
