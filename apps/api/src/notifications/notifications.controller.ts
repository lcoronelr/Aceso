import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  listNotificationsQuerySchema,
  updateNotificationPreferencesSchema,
  type ListNotificationsQuery,
  type UpdateNotificationPreferencesRequest,
} from '@acceso/validation';
import type {
  NotificationDto,
  NotificationPreferencesDto,
  PaginatedDto,
  UnreadNotificationCountDto,
} from '@acceso/types';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import type { AuthContext } from '../auth/auth-context.js';
import { NotificationsService } from './notifications.service.js';

/**
 * Resident-owned notifications, scoped entirely by the authenticated
 * user's own id — same self-service pattern as /me/invitations. There is
 * no :organizationId route param and no way to pass another user's id:
 * every query in NotificationsService filters by `recipientUserId:
 * user.userId` at the database level, so a resident can never read or
 * mark another user's notifications regardless of what id they guess.
 */
@Controller('me/notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  async list(
    @CurrentUser() user: AuthContext,
    @Query(new ZodValidationPipe(listNotificationsQuerySchema)) query: ListNotificationsQuery,
  ): Promise<PaginatedDto<NotificationDto>> {
    return this.notificationsService.list(user.userId, query);
  }

  @Get('unread-count')
  async unreadCount(@CurrentUser() user: AuthContext): Promise<UnreadNotificationCountDto> {
    const count = await this.notificationsService.getUnreadCount(user.userId);
    return { count };
  }

  @Get('preferences')
  async getPreferences(@CurrentUser() user: AuthContext): Promise<NotificationPreferencesDto> {
    return this.notificationsService.getPreferencesDto(user.userId);
  }

  @Patch('preferences')
  async updatePreferences(
    @CurrentUser() user: AuthContext,
    @Body(new ZodValidationPipe(updateNotificationPreferencesSchema))
    body: UpdateNotificationPreferencesRequest,
  ): Promise<NotificationPreferencesDto> {
    return this.notificationsService.updatePreferences(user.userId, body);
  }

  @Post(':id/read')
  async markRead(
    @CurrentUser() user: AuthContext,
    @Param('id') notificationId: string,
  ): Promise<{ success: true }> {
    await this.notificationsService.markRead(user.userId, notificationId);
    return { success: true };
  }

  @Post('read-all')
  async markAllRead(@CurrentUser() user: AuthContext): Promise<{ success: true }> {
    await this.notificationsService.markAllRead(user.userId);
    return { success: true };
  }
}
