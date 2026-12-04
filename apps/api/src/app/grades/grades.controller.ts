import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Role } from '../../generated/prisma/client';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
import { DemoService } from '../demo/demo.service';
import { GradesService } from './grades.service';
import { CreateGradeDto, UpdateGradeDto } from './dto/grade.dto';

@Controller('grades')
@UseGuards(JwtAuthGuard, RolesGuard)
export class GradesController {
  constructor(
    private readonly grades: GradesService,
    private readonly demo: DemoService,
  ) {}

  @Get()
  async list(
    @Query('classId') classId?: string,
    @Query('studentId') studentId?: string,
    @CurrentUser() user?: AuthUser,
  ) {
    const schoolId = await this.demo.scopedSchoolId(user);
    return this.grades.list({ classId, studentId, schoolId });
  }

  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.TEACHER)
  @Post()
  create(@Body() dto: CreateGradeDto) {
    return this.grades.create(dto);
  }

  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.TEACHER)
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateGradeDto) {
    return this.grades.update(id, dto);
  }
}
