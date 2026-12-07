import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Permissions } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../auth/roles.guard';
import { EnrollmentEventDto, StudentProfileDto } from './student-file.dto';
import { STUDENT_FILE_PERMISSION, StudentFileService } from './student-file.service';

@Controller('student-file')
@UseGuards(JwtAuthGuard)
export class StudentFileController {
  constructor(private readonly file: StudentFileService) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  /** P7-5 — the assembled file; the service decides who may see it. */
  @Get(':studentId')
  read(@Param('studentId', ParseUUIDPipe) studentId: string, @Req() request: AuthenticatedRequest) {
    return this.file.file(studentId, this.user(request));
  }

  @Put(':studentId/profile')
  @UseGuards(PermissionsGuard)
  @Permissions(STUDENT_FILE_PERMISSION)
  saveProfile(@Param('studentId', ParseUUIDPipe) studentId: string, @Body() body: StudentProfileDto) {
    return this.file.saveProfile(studentId, body);
  }

  @Post(':studentId/history')
  @UseGuards(PermissionsGuard)
  @Permissions(STUDENT_FILE_PERMISSION)
  addEvent(@Param('studentId', ParseUUIDPipe) studentId: string, @Body() body: EnrollmentEventDto, @Req() request: AuthenticatedRequest) {
    return this.file.addEvent(studentId, body, this.user(request));
  }
}
