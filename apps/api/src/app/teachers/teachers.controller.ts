import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { Role } from '../../generated/prisma/client';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
import { TenancyService } from '../tenancy/tenancy.service';
import { CreateTeacherDto } from './dto/teacher.dto';
import { TeachersService } from './teachers.service';

@Controller('teachers')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
export class TeachersController {
  constructor(
    private readonly teachers: TeachersService,
    private readonly tenancy: TenancyService,
  ) {}

  @Get()
  async list(
    @Query('schoolId') schoolId?: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.teachers.list(await this.tenancy.readScope(user, schoolId));
  }

  @Post()
  async create(@Body() dto: CreateTeacherDto, @CurrentUser() user?: AuthUser) {
    await this.tenancy.assertWrite(user, dto.schoolId);
    return this.teachers.create(dto);
  }
}
