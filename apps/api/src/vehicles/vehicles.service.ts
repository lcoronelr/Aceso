import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@acceso/database';
import type {
  CreateVehicleRequest,
  ListVehiclesQuery,
  RegisterMyVehicleRequest,
} from '@acceso/validation';
import type { MyVehicleDto, PaginatedDto, VehicleDetailDto, VehicleDto } from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ForbiddenTenantException } from '../common/exceptions/app-exception.js';
import { buildPaginationMeta, paginationSkip } from '../common/pagination.util.js';

interface ActorContext {
  userId: string;
  ipAddress?: string | null;
  requestId?: string | null;
}

/**
 * Vehicle / VisitorVehicle / ResidentVehicle — a plate-recognition
 * registry, additive to (never a replacement for) the free-text
 * vehiclePlate columns already on Invitation/AccessPass/AccessEvent.
 * See schema.prisma's doc comment on Vehicle for why those stay
 * untouched. Two ways a Vehicle/link gets created:
 *   - A resident self-registers their own car (registerForResident,
 *     backs POST /me/vehicles) — the primary, expected path.
 *   - A visitor registers with a plate (findOrCreateForVisitor, called
 *     from VisitorRegistrationService) — fully automatic, no UI of its
 *     own; this is what makes a repeat visitor's car "recognized"
 *     across visits with zero admin/resident action required.
 * An admin can also directly register a vehicle (create) for cases
 * like staff/contractor vehicles that aren't tied to any resident or
 * visitor yet.
 */
@Injectable()
export class VehiclesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(organizationId: string, query: ListVehiclesQuery): Promise<PaginatedDto<VehicleDto>> {
    const where: Prisma.VehicleWhereInput = {
      organizationId,
      ...(query.search ? { plate: { contains: query.search, mode: 'insensitive' } } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.vehicle.findMany({
        where,
        include: { _count: { select: { residentVehicles: true, visitorVehicles: true } } },
        orderBy: { createdAt: 'desc' },
        skip: paginationSkip(query.page, query.limit),
        take: query.limit,
      }),
      this.prisma.vehicle.count({ where }),
    ]);

    return {
      data: rows.map((row) => this.toDto(row)),
      pagination: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async create(
    organizationId: string,
    body: CreateVehicleRequest,
    actor: ActorContext,
  ): Promise<VehicleDto> {
    let vehicle;
    try {
      vehicle = await this.prisma.vehicle.create({
        data: { organizationId, plate: body.plate, description: body.description },
      });
    } catch (error) {
      throw this.mapUniqueConstraintError(error);
    }

    await this.audit.record({
      organizationId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'VEHICLE_CREATED',
      targetType: 'Vehicle',
      targetId: vehicle.id,
      metadata: { plate: vehicle.plate },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return this.toDto({ ...vehicle, _count: { residentVehicles: 0, visitorVehicles: 0 } });
  }

  async getDetail(organizationId: string, vehicleId: string): Promise<VehicleDetailDto> {
    const vehicle = await this.prisma.vehicle.findFirst({
      where: { id: vehicleId, organizationId },
      include: {
        _count: { select: { residentVehicles: true, visitorVehicles: true } },
        residentVehicles: { include: { user: true }, orderBy: { createdAt: 'asc' } },
        visitorVehicles: { include: { visitor: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!vehicle) {
      throw new NotFoundException('Vehicle not found.');
    }

    return {
      ...this.toDto(vehicle),
      residents: vehicle.residentVehicles.map((link) => ({
        userId: link.userId,
        fullName: link.user.fullName,
        email: link.user.email,
      })),
      visitors: vehicle.visitorVehicles.map((link) => ({
        visitorId: link.visitorId,
        fullName: link.visitor.fullName,
      })),
    };
  }

  /** GET /me/vehicles — every vehicle the caller has registered, across every organization they're a resident of. */
  async listForResident(userId: string): Promise<MyVehicleDto[]> {
    const links = await this.prisma.residentVehicle.findMany({
      where: {
        userId,
        organization: { memberships: { some: { userId, role: 'RESIDENT', status: 'ACTIVE' } } },
      },
      include: { vehicle: true, organization: true },
      orderBy: { createdAt: 'desc' },
    });

    return links.map((link) => ({
      id: link.vehicle.id,
      plate: link.vehicle.plate,
      description: link.vehicle.description,
      organizationId: link.organizationId,
      organizationName: link.organization.name,
      createdAt: link.createdAt.toISOString(),
    }));
  }

  /**
   * POST /me/vehicles. `unitId`, not `organizationId`, is the trust
   * boundary — the resident portal has no organization context of its
   * own (see MeService), and this mirrors InvitationsService
   * .assertResidentOwnsUnit exactly: a client naming a unit they don't
   * actively reside in is rejected, never used to infer which
   * organization to write into.
   */
  async registerForResident(
    userId: string,
    body: RegisterMyVehicleRequest,
    actor: ActorContext,
  ): Promise<MyVehicleDto> {
    const link = await this.prisma.residentUnitMembership.findFirst({
      where: {
        userId,
        unitId: body.unitId,
        status: 'ACTIVE',
        unit: { status: 'ACTIVE' },
        organization: { memberships: { some: { userId, role: 'RESIDENT', status: 'ACTIVE' } } },
      },
      include: { unit: true, organization: true },
    });
    if (!link) {
      throw new ForbiddenTenantException('You are not an active resident of this unit.');
    }

    const vehicle = await this.prisma.vehicle.upsert({
      where: { organizationId_plate: { organizationId: link.organizationId, plate: body.plate } },
      create: {
        organizationId: link.organizationId,
        plate: body.plate,
        description: body.description,
      },
      update: body.description ? { description: body.description } : {},
    });

    const residentVehicle = await this.prisma.residentVehicle.upsert({
      where: { vehicleId_userId: { vehicleId: vehicle.id, userId } },
      create: { organizationId: link.organizationId, vehicleId: vehicle.id, userId },
      update: {},
    });

    await this.audit.record({
      organizationId: link.organizationId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'RESIDENT_VEHICLE_REGISTERED',
      targetType: 'Vehicle',
      targetId: vehicle.id,
      metadata: { plate: vehicle.plate, unitId: body.unitId },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return {
      id: vehicle.id,
      plate: vehicle.plate,
      description: vehicle.description,
      organizationId: link.organizationId,
      organizationName: link.organization.name,
      createdAt: residentVehicle.createdAt.toISOString(),
    };
  }

  /**
   * System-driven, not a controller action: called from
   * VisitorRegistrationService when a visitor registers with a plate.
   * Find-or-create both the Vehicle and the VisitorVehicle link — a
   * repeat visitor arriving with the same plate reuses the same rows
   * rather than accumulating duplicates. No audit event: this fires on
   * every visitor registration with a plate, the same "high-volume,
   * not itself security-sensitive" reasoning that keeps AccessEvent
   * creation unaudited too (the registration itself is already
   * audited, in VisitorRegistrationService).
   */
  async findOrCreateForVisitor(
    organizationId: string,
    plate: string,
    visitorId: string,
  ): Promise<void> {
    const vehicle = await this.prisma.vehicle.upsert({
      where: { organizationId_plate: { organizationId, plate } },
      create: { organizationId, plate },
      update: {},
    });

    await this.prisma.visitorVehicle.upsert({
      where: { vehicleId_visitorId: { vehicleId: vehicle.id, visitorId } },
      create: { organizationId, vehicleId: vehicle.id, visitorId },
      update: {},
    });
  }

  private toDto(vehicle: {
    id: string;
    organizationId: string;
    plate: string;
    description: string | null;
    createdAt: Date;
    _count: { residentVehicles: number; visitorVehicles: number };
  }): VehicleDto {
    return {
      id: vehicle.id,
      organizationId: vehicle.organizationId,
      plate: vehicle.plate,
      description: vehicle.description,
      residentCount: vehicle._count.residentVehicles,
      visitorCount: vehicle._count.visitorVehicles,
      createdAt: vehicle.createdAt.toISOString(),
    };
  }

  private mapUniqueConstraintError(error: unknown): Error {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'P2002'
    ) {
      return new ConflictException(
        'A vehicle with this plate already exists in this organization.',
      );
    }
    return error as Error;
  }
}
