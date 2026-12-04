import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { Role } from '../../generated/prisma/client';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
import { TenancyService } from '../tenancy/tenancy.service';
import { ClassesService } from './classes.service';
import { CreateClassDto } from './dto/class.dto';

@Controller('classes')
export class ClassesController {
  constructor(
    private readonly classes: ClassesService,
    private readonly tenancy: TenancyService,
  ) {}

  @UseGuards(JwtAuthGuard)
  @Get()
  async list(
    @Query('schoolId') schoolId?: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.classes.list(await this.tenancy.readScope(user, schoolId));
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.TEACHER)
  @Post()
  async create(@Body() dto: CreateClassDto, @CurrentUser() user?: AuthUser) {
    await this.tenancy.assertWrite(user, dto.schoolId);
    return this.classes.create(dto);
  }
}
