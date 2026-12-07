import {
  Controller,
  Get,
  Optional,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  NotificationChannel,
  NotificationDeliveryStatus,
  Role,
} from '../../generated/prisma/enums';
import { Permissions, Roles } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard, RolesGuard } from '../auth/roles.guard';
import { TenantService } from '../tenant/tenant.service';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    @Optional() private readonly tenant?: TenantService,
  ) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  private async schoolId(
    request: AuthenticatedRequest,
  ): Promise<string | undefined> {
    const user = this.user(request);
    if (this.tenant) return this.tenant.resolveForRequest(user, request);
    return user.schoolId ?? undefined;
  }

  @Get()
  async list(@Req() request: AuthenticatedRequest) {
    return this.notifications.list(
      this.user(request).id,
      await this.schoolId(request),
    );
  }

  @Get('unread-count')
  async unreadCount(@Req() request: AuthenticatedRequest) {
    return this.notifications.unreadCount(
      this.user(request).id,
      await this.schoolId(request),
    );
  }

  @Patch(':id/read')
  async markRead(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.notifications.markRead(
      id,
      this.user(request).id,
      await this.schoolId(request),
    );
  }

  @Patch('read-all')
  async markAllRead(@Req() request: AuthenticatedRequest) {
    return this.notifications.markAllRead(
      this.user(request).id,
      await this.schoolId(request),
    );
  }

  @Get('outbox')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(Role.ADMIN)
  @Permissions('manage_announcements')
  async outbox(
    @Req() request: AuthenticatedRequest,
    @Query('channel') channel?: NotificationChannel,
    @Query('status') status?: NotificationDeliveryStatus,
  ) {
    const schoolId = await this.schoolId(request);
    return this.notifications.outbox(
      channel && channel in NotificationChannel ? channel : undefined,
      status && status in NotificationDeliveryStatus ? status : undefined,
      schoolId,
    );
  }
}
