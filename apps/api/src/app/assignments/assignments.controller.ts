import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Role } from '../../generated/prisma/enums';
import { Permissions, Roles } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard, RolesGuard } from '../auth/roles.guard';
import { AttachRubricDto, GradeSubmissionDto, RubricDto, SubmitAssignmentDto } from './assignments.dto';
import { AssignmentsService } from './assignments.service';

@Controller('assignments')
@UseGuards(JwtAuthGuard)
export class AssignmentsController {
  constructor(private readonly assignments: AssignmentsService) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  @Get('rubrics')
  rubrics() { return this.assignments.rubrics(); }

  @Post('rubrics')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_assignments')
  createRubric(@Body() body: RubricDto, @Req() request: AuthenticatedRequest) {
    return this.assignments.createRubric(body, this.user(request));
  }

  @Delete('rubrics/:id')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(Role.ADMIN)
  @Permissions('manage_assignments')
  retireRubric(@Param('id', ParseUUIDPipe) id: string) { return this.assignments.retireRubric(id); }

  @Get('report')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_assignments')
  report(@Query('classId') classId: string | undefined, @Req() request: AuthenticatedRequest) {
    return this.assignments.report({ classId }, this.user(request));
  }

  /** A student's or parent's own list, across every class they belong to. */
  @Get('mine')
  myAssignments(@Req() request: AuthenticatedRequest) {
    return this.assignments.myAssignments(this.user(request));
  }

  @Put('submissions/:id/grade')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_assignments')
  grade(@Param('id', ParseUUIDPipe) id: string, @Body() body: GradeSubmissionDto, @Req() request: AuthenticatedRequest) {
    return this.assignments.grade(id, body, this.user(request));
  }

  @Get(':assignmentId/submissions')
  submissions(@Param('assignmentId', ParseUUIDPipe) assignmentId: string, @Req() request: AuthenticatedRequest) {
    return this.assignments.submissions(assignmentId, this.user(request));
  }

  @Post(':assignmentId/submissions')
  submit(@Param('assignmentId', ParseUUIDPipe) assignmentId: string, @Body() body: SubmitAssignmentDto, @Req() request: AuthenticatedRequest) {
    return this.assignments.submit(assignmentId, body, this.user(request));
  }

  @Put(':assignmentId/rubric')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_assignments')
  attachRubric(@Param('assignmentId', ParseUUIDPipe) assignmentId: string, @Body() body: AttachRubricDto, @Req() request: AuthenticatedRequest) {
    return this.assignments.attachRubric(assignmentId, body, this.user(request));
  }
}
