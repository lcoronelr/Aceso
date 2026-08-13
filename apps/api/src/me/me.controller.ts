import { Controller, Get } from '@nestjs/common';
import type { MyGateDto, MyUnitDto } from '@acceso/types';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthContext } from '../auth/auth-context.js';
import { MeService } from './me.service.js';

@Controller('me')
export class MeController {
  constructor(private readonly meService: MeService) {}

  @Get('units')
  async getMyUnits(@CurrentUser() user: AuthContext): Promise<MyUnitDto[]> {
    return this.meService.getMyUnits(user.userId);
  }

  @Get('gates')
  async getMyGates(@CurrentUser() user: AuthContext): Promise<MyGateDto[]> {
    return this.meService.getMyGates(user.userId);
  }
}
