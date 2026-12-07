import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ParentMeetingStatus, Role } from '../../generated/prisma/enums';
import { Permissions, Roles } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard, RolesGuard } from '../auth/roles.guard';
import { AttendanceSettingsDto, DeleteExcuseDto, ParentMeetingUpdateDto, ReplacePeriodsDto, ReviewExcuseDto, RollCallDto, SubmitExcuseDto } from './attendance.dto';
import { AttendanceService } from './attendance.service';

@Controller('attendance')
@UseGuards(JwtAuthGuard)
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  @Get('periods') periods() { return this.attendance.periods(); }

  @Put('periods')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(Role.ADMIN)
  @Permissions('manage_attendance')
  replacePeriods(@Body() body: ReplacePeriodsDto) { return this.attendance.replacePeriods(body); }

  @Get('settings') settings() { return this.attendance.settings(); }

  @Put('settings')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(Role.ADMIN)
  @Permissions('manage_attendance')
  updateSettings(@Body() body: AttendanceSettingsDto) { return this.attendance.updateSettings(body); }

  @Post('roll-call')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_attendance')
  rollCall(@Body() body: RollCallDto, @Req() request: AuthenticatedRequest) {
    return this.attendance.rollCall(body, this.user(request));
  }

  @Get('sessions')
  sessions(@Query('classId') classId: string | undefined, @Query('date') date: string | undefined, @Req() request: AuthenticatedRequest) {
    return this.attendance.sessions({ classId, date }, this.user(request));
  }

  @Get('analytics')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(Role.ADMIN, Role.STAFF)
  @Permissions('manage_attendance')
  analytics(@Query('month') month?: string) { return this.attendance.analytics(month); }

  @Get('report')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF, Role.TEACHER)
  report(
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Query('classId') classId: string | undefined,
    @Query('periodId') periodId: string | undefined,
    @Query('status') status: string | undefined,
    @Query('search') search: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.attendance.report(
      { from, to, classId, periodId, status, search },
      this.user(request),
    );
  }

  @Get('excuses')
  excuses(@Req() request: AuthenticatedRequest) { return this.attendance.excuses(this.user(request)); }

  @Post('records/:recordId/excuse')
  submitExcuse(@Param('recordId', ParseUUIDPipe) recordId: string, @Body() body: SubmitExcuseDto, @Req() request: AuthenticatedRequest) {
    return this.attendance.submitExcuse(recordId, body, this.user(request));
  }

  @Post('records/:recordId/excused')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(Role.ADMIN, Role.STAFF)
  @Permissions('manage_attendance')
  excuseRecord(@Param('recordId', ParseUUIDPipe) recordId: string, @Body() body: { note?: string }, @Req() request: AuthenticatedRequest) {
    return this.attendance.excuseRecord(recordId, typeof body?.note === 'string' ? body.note.slice(0, 500) : undefined, this.user(request));
  }

  @Patch('excuses/:id/review')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(Role.ADMIN, Role.STAFF)
  @Permissions('manage_attendance')
  reviewExcuse(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReviewExcuseDto, @Req() request: AuthenticatedRequest) {
    return this.attendance.reviewExcuse(id, body, this.user(request));
  }

  @Delete('excuses/:id')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(Role.ADMIN)
  @Permissions('manage_attendance')
  deleteExcuse(@Param('id', ParseUUIDPipe) id: string, @Body() body: DeleteExcuseDto, @Req() request: AuthenticatedRequest) {
    return this.attendance.deleteExcuse(id, body, this.user(request));
  }

  @Get('parent-meetings')
  parentMeetings(@Query('status') status: string | undefined, @Req() request: AuthenticatedRequest) {
    return this.attendance.parentMeetings(
      this.user(request),
      status && status in ParentMeetingStatus ? (status as ParentMeetingStatus) : undefined,
    );
  }

  /** The nightly job does this on its own; the endpoint is for a deputy who wants it now. */
  @Post('parent-meetings/generate')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(Role.ADMIN)
  @Permissions('manage_attendance')
  generateParentMeetings(@Query('month') month?: string) { return this.attendance.generateParentMeetings(month); }

  @Patch('parent-meetings/:id')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(Role.ADMIN)
  @Permissions('manage_attendance')
  updateParentMeeting(@Param('id', ParseUUIDPipe) id: string, @Body() body: ParentMeetingUpdateDto, @Req() request: AuthenticatedRequest) {
    return this.attendance.updateParentMeeting(id, body, this.user(request));
  }
}
