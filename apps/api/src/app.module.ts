import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { EnvModule } from './config/env.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './redis/redis.module.js';
import { HealthModule } from './health/health.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { OrganizationsModule } from './organizations/organizations.module.js';
import { ProvisioningModule } from './provisioning/provisioning.module.js';
import { UnitsModule } from './units/units.module.js';
import { GatesModule } from './gates/gates.module.js';
import { ResidentsModule } from './residents/residents.module.js';
import { GuardsModule } from './guards/guards.module.js';
import { MeModule } from './me/me.module.js';
import { InvitationsModule } from './invitations/invitations.module.js';
import { AccessPassesModule } from './access-passes/access-passes.module.js';
import { VisitorRegistrationModule } from './visitor-registration/visitor-registration.module.js';
import { SecurityModule } from './security/security.module.js';
import { AccessModule } from './access/access.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { VisitorsModule } from './visitors/visitors.module.js';
import { VehiclesModule } from './vehicles/vehicles.module.js';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware.js';
import { RequestLoggingMiddleware } from './common/logging/request-logging.middleware.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { PlatformSuperAdminGuard } from './common/guards/platform-super-admin.guard.js';

@Module({
  imports: [
    EnvModule,
    PrismaModule,
    RedisModule,
    AuditModule,
    HealthModule,
    AuthModule,
    OrganizationsModule,
    ProvisioningModule,
    UnitsModule,
    GatesModule,
    ResidentsModule,
    GuardsModule,
    MeModule,
    InvitationsModule,
    AccessPassesModule,
    VisitorRegistrationModule,
    SecurityModule,
    AccessModule,
    NotificationsModule,
    PlatformModule,
    VisitorsModule,
    VehiclesModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // Order matters: JwtAuthGuard populates request.authContext, which
    // PlatformSuperAdminGuard (and controller-level guards further down
    // the chain) depend on.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PlatformSuperAdminGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Nest runs middleware in .apply() argument order per route, so req.id
    // is always set before RequestLoggingMiddleware reads it.
    consumer.apply(RequestIdMiddleware, RequestLoggingMiddleware).forRoutes('*');
  }
}
