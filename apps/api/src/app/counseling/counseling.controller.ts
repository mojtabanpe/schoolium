import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Role } from '../../generated/prisma/enums';
import { Confidential, Permissions } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ConfidentialGuard, PermissionsGuard } from '../auth/roles.guard';
import { BookAppointmentDto, OpenThreadDto, ReplaceAvailabilityDto, ThreadMessageDto, UpdateAppointmentDto } from './counseling.dto';
import { COUNSELING_PERMISSION, CounselingService } from './counseling.service';

/**
 * Everything here is confidential (P3-2): `ConfidentialGuard` admits only counsellors
 * and the families they serve, with **no super-admin bypass**, and the service scopes
 * every query to the caller's own rows on top of that.
 */
@Controller('counseling')
@UseGuards(JwtAuthGuard, ConfidentialGuard)
@Confidential({ permission: COUNSELING_PERMISSION, roles: [Role.STUDENT, Role.PARENT] })
export class CounselingController {
  constructor(private readonly counseling: CounselingService) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  @Get('counselors')
  counselors() { return this.counseling.counselors(); }

  @Get('availability')
  availability(@Query('counselorId') counselorId?: string) { return this.counseling.availability(counselorId); }

  @Put('availability')
  @UseGuards(PermissionsGuard)
  @Permissions(COUNSELING_PERMISSION)
  replaceAvailability(@Body() body: ReplaceAvailabilityDto, @Req() request: AuthenticatedRequest) {
    return this.counseling.replaceAvailability(body, this.user(request));
  }

  @Get('slots/:counselorId')
  slots(@Param('counselorId', ParseUUIDPipe) counselorId: string, @Query('days') days?: string) {
    const window = Number(days);
    return this.counseling.slots(counselorId, Number.isFinite(window) && window > 0 && window <= 60 ? window : 14);
  }

  @Get('appointments')
  appointments(@Req() request: AuthenticatedRequest) { return this.counseling.appointments(this.user(request)); }

  @Post('appointments')
  book(@Body() body: BookAppointmentDto, @Req() request: AuthenticatedRequest) {
    return this.counseling.book(body, this.user(request));
  }

  @Patch('appointments/:id')
  updateAppointment(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateAppointmentDto, @Req() request: AuthenticatedRequest) {
    return this.counseling.updateAppointment(id, body, this.user(request));
  }

  @Get('threads')
  threads(@Req() request: AuthenticatedRequest) { return this.counseling.threads(this.user(request)); }

  @Post('threads')
  openThread(@Body() body: OpenThreadDto, @Req() request: AuthenticatedRequest) {
    return this.counseling.openThread(body, this.user(request));
  }

  @Get('threads/:id')
  thread(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest) {
    return this.counseling.thread(id, this.user(request));
  }

  @Post('threads/:id/messages')
  reply(@Param('id', ParseUUIDPipe) id: string, @Body() body: ThreadMessageDto, @Req() request: AuthenticatedRequest) {
    return this.counseling.reply(id, body, this.user(request));
  }

  @Patch('threads/:id/close')
  closeThread(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest) {
    return this.counseling.closeThread(id, this.user(request));
  }
}
