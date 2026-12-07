import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Permissions } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../auth/roles.guard';
import { BehaviorReportDto, UpdateBehaviorReportDto } from './behavior.dto';
import { BEHAVIOR_PERMISSION, BehaviorService } from './behavior.service';

@Controller('behavior')
@UseGuards(JwtAuthGuard)
export class BehaviorController {
  constructor(private readonly behavior: BehaviorService) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  /** Readable by everyone; the service decides which rows that means. */
  @Get()
  list(@Query('studentId') studentId: string | undefined, @Req() request: AuthenticatedRequest) {
    return this.behavior.list({ studentId }, this.user(request));
  }

  @Post()
  @UseGuards(PermissionsGuard)
  @Permissions(BEHAVIOR_PERMISSION)
  create(@Body() body: BehaviorReportDto, @Req() request: AuthenticatedRequest) {
    return this.behavior.create(body, this.user(request));
  }

  @Patch(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(BEHAVIOR_PERMISSION)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateBehaviorReportDto, @Req() request: AuthenticatedRequest) {
    return this.behavior.update(id, body, this.user(request));
  }

  @Post(':id/share')
  @UseGuards(PermissionsGuard)
  @Permissions(BEHAVIOR_PERMISSION)
  share(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest) {
    return this.behavior.share(id, this.user(request));
  }

  @Patch(':id/acknowledge')
  acknowledge(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest) {
    return this.behavior.acknowledge(id, this.user(request));
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(BEHAVIOR_PERMISSION)
  remove(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest) {
    return this.behavior.remove(id, this.user(request));
  }
}
