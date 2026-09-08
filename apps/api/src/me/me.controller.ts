import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { registerMyVehicleSchema, type RegisterMyVehicleRequest } from '@acceso/validation';
import type { MyGateDto, MyUnitDto, MyVehicleDto } from '@acceso/types';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import type { AuthContext } from '../auth/auth-context.js';
import { VehiclesService } from '../vehicles/vehicles.service.js';
import { MeService } from './me.service.js';

@Controller('me')
export class MeController {
  constructor(
    private readonly meService: MeService,
    private readonly vehiclesService: VehiclesService,
  ) {}

  @Get('units')
  async getMyUnits(@CurrentUser() user: AuthContext): Promise<MyUnitDto[]> {
    return this.meService.getMyUnits(user.userId);
  }

  @Get('gates')
  async getMyGates(@CurrentUser() user: AuthContext): Promise<MyGateDto[]> {
    return this.meService.getMyGates(user.userId);
  }

  @Get('vehicles')
  async getMyVehicles(@CurrentUser() user: AuthContext): Promise<MyVehicleDto[]> {
    return this.vehiclesService.listForResident(user.userId);
  }

  @Post('vehicles')
  async registerMyVehicle(
    @Body(new ZodValidationPipe(registerMyVehicleSchema)) body: RegisterMyVehicleRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<MyVehicleDto> {
    return this.vehiclesService.registerForResident(user.userId, body, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }
}
