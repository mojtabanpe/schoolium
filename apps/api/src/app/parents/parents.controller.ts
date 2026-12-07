import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Permissions } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../auth/roles.guard';
import { AddParentDto, ParentImportDto } from './parents.dto';
import { PARENTS_PERMISSION, ParentsService } from './parents.service';

/** P11. Parent accounts are the office's to make: the same permission as the student list. */
@Controller('parents')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Permissions(PARENTS_PERMISSION)
export class ParentsController {
  constructor(private readonly parents: ParentsService) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  @Get()
  list() {
    return this.parents.list();
  }

  /** Keep the path in step with `PARENT_IMPORT_PATH` in `main.ts`, which raises its body limit. */
  @Post('import')
  import(@Body() body: ParentImportDto, @Req() request: AuthenticatedRequest) {
    return this.parents.importRows(body.rows, body.commit, this.user(request));
  }

  @Get('students/:studentId')
  ofStudent(@Param('studentId', ParseUUIDPipe) studentId: string) {
    return this.parents.ofStudent(studentId);
  }

  @Post('students/:studentId')
  add(@Param('studentId', ParseUUIDPipe) studentId: string, @Body() body: AddParentDto, @Req() request: AuthenticatedRequest) {
    return this.parents.addToStudent(studentId, body, this.user(request));
  }

  @Delete('students/:studentId/:parentId')
  unlink(
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Param('parentId', ParseUUIDPipe) parentId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.parents.unlink(studentId, parentId, this.user(request));
  }
}
