import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { Role } from '../../generated/prisma/client';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
import { DemoService } from '../demo/demo.service';
import { ClassesService } from './classes.service';
import { CreateClassDto } from './dto/class.dto';

@Controller('classes')
export class ClassesController {
  constructor(
    private readonly classes: ClassesService,
    private readonly demo: DemoService,
  ) {}

  @UseGuards(JwtAuthGuard)
  @Get()
  async list(
    @Query('schoolId') schoolId?: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.classes.list(await this.demo.scopedSchoolId(user, schoolId));
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.TEACHER)
  @Post()
  create(@Body() dto: CreateClassDto) {
    return this.classes.create(dto);
  }
}
