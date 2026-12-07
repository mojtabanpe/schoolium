import { Controller, Get, Param, ParseUUIDPipe, Patch, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { NotificationChannel, NotificationDeliveryStatus, Role } from '../../generated/prisma/enums';
import { Permissions, Roles } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard, RolesGuard } from '../auth/roles.guard';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  @Get()
  list(@Req() request: AuthenticatedRequest) { return this.notifications.list(this.user(request).id); }

  @Get('unread-count')
  unreadCount(@Req() request: AuthenticatedRequest) { return this.notifications.unreadCount(this.user(request).id); }

  @Patch(':id/read')
  markRead(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest) {
    return this.notifications.markRead(id, this.user(request).id);
  }

  @Patch('read-all')
  markAllRead(@Req() request: AuthenticatedRequest) { return this.notifications.markAllRead(this.user(request).id); }

  @Get('outbox')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(Role.ADMIN)
  @Permissions('manage_announcements')
  outbox(
    @Query('channel') channel?: NotificationChannel,
    @Query('status') status?: NotificationDeliveryStatus,
  ) {
    return this.notifications.outbox(
      channel && channel in NotificationChannel ? channel : undefined,
      status && status in NotificationDeliveryStatus ? status : undefined,
    );
  }
}
