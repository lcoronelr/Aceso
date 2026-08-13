import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuditService } from '../../audit/audit.service.js';
import { ForbiddenRoleException, UnauthenticatedException } from '../exceptions/app-exception.js';
import { REQUIRE_PLATFORM_SUPER_ADMIN_KEY } from '../decorators/platform-super-admin.decorator.js';

/**
 * Gate for the explicit platform-super-admin pathway (see
 * @RequirePlatformSuperAdmin). Every successful pass through this guard is
 * audited, per "platform super admins must not automatically bypass
 * sensitive-data controls without explicit audited pathways."
 */
@Injectable()
export class PlatformSuperAdminGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<boolean>(REQUIRE_PLATFORM_SUPER_ADMIN_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const authContext = request.authContext;
    if (!authContext) {
      throw new UnauthenticatedException();
    }

    if (authContext.platformRole !== 'PLATFORM_SUPER_ADMIN') {
      throw new ForbiddenRoleException('Platform super admin access required.');
    }

    await this.audit.record({
      actorType: 'USER',
      actorId: authContext.userId,
      action: 'PLATFORM_ADMIN_SENSITIVE_ACCESS',
      targetType: 'Route',
      targetId: request.url,
      requestId: request.id,
    });

    return true;
  }
}
