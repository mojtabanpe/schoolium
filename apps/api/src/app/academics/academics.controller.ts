import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Permissions } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../auth/roles.guard';
import { ReplaceCurriculumDto, ReplaceScheduleDto } from './academics.dto';
import { AcademicsService } from './academics.service';

@Controller('academics')
@UseGuards(JwtAuthGuard)
export class AcademicsController {
  constructor(private readonly academics: AcademicsService) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  /**
   * P9-9 — what a class studies and who teaches each subject. Every role reads it and
   * the service scopes the rows: a family gets their own class, staff get any.
   */
  @Get('curriculum')
  curriculum(@Query('classId') classId: string | undefined, @Req() request: AuthenticatedRequest) {
    return this.academics.curriculum(classId || undefined, this.user(request));
  }

  /** The caller's own teaching load — which subject in which class. */
  @Get('curriculum/mine')
  myCurriculum(@Req() request: AuthenticatedRequest) {
    return this.academics.teachingLoad(this.user(request).id);
  }

  @Put('curriculum/:classId')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_classes')
  replaceCurriculum(
    @Param('classId', ParseUUIDPipe) classId: string,
    @Body() body: ReplaceCurriculumDto,
  ) {
    return this.academics.replaceCurriculum(classId, body);
  }

  /** Asked before a subject is deleted on «دروس». */
  @Get('subjects/:subjectId/usage')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_classes')
  subjectUsage(@Param('subjectId', ParseUUIDPipe) subjectId: string) {
    return this.academics.subjectUsage(subjectId);
  }

  @Get('repository/classes')
  repositoryClasses(@Req() request: AuthenticatedRequest) { return this.academics.repositoryClasses(this.user(request)); }

  /** The classes a teacher teaches in — what every teacher class picker offers. */
  @Get('classes/mine')
  myClasses(@Req() request: AuthenticatedRequest) { return this.academics.teachingClasses(this.user(request)); }

  /** P2-10 — every role reads it; the service scopes the rows. */
  @Get('schedule')
  schedule(@Query('classId') classId: string | undefined, @Req() request: AuthenticatedRequest) {
    return this.academics.schedule(classId, this.user(request));
  }

  @Get('schedule/mine')
  mySchedule(@Req() request: AuthenticatedRequest) {
    return this.academics.teacherSchedule(this.user(request).id);
  }

  @Put('schedule/:classId')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_classes')
  replaceSchedule(@Param('classId', ParseUUIDPipe) classId: string, @Body() body: ReplaceScheduleDto) {
    return this.academics.replaceSchedule(classId, body);
  }

  /** A student's own grades, or a parent's children's — see `AcademicsService.myGrades`. */
  @Get('grades/mine')
  myGrades(@Req() request: AuthenticatedRequest) {
    return this.academics.myGrades(this.user(request));
  }

  /** P2-12 */
  @Get('report-card/:studentId')
  reportCard(
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Query('academicYear') academicYear: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.academics.reportCard(studentId, this.user(request), academicYear);
  }

  /** P2-13 */
  @Get('progress/:studentId')
  progress(@Param('studentId', ParseUUIDPipe) studentId: string, @Req() request: AuthenticatedRequest) {
    return this.academics.progress(studentId, this.user(request));
  }

  /** P2-14 */
  @Get('upcoming')
  upcoming(@Query('days') days: string | undefined, @Req() request: AuthenticatedRequest) {
    const window = Number(days);
    return this.academics.upcoming(this.user(request), Number.isFinite(window) && window > 0 && window <= 120 ? window : 30);
  }
}
