import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { Role } from '../../generated/prisma/client';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
import { DemoService } from '../demo/demo.service';
import { CreateTeacherDto } from './dto/teacher.dto';
import { TeachersService } from './teachers.service';

@Controller('teachers')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
export class TeachersController {
  constructor(
    private readonly teachers: TeachersService,
    private readonly demo: DemoService,
  ) {}

  @Get()
  async list(
    @Query('schoolId') schoolId?: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.teachers.list(await this.demo.scopedSchoolId(user, schoolId));
  }

  @Post()
  create(@Body() dto: CreateTeacherDto) {
    return this.teachers.create(dto);
  }
}
