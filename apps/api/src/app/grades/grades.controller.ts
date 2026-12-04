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
import { TenancyService } from '../tenancy/tenancy.service';
import { GradesService } from './grades.service';
import { CreateGradeDto, UpdateGradeDto } from './dto/grade.dto';

@Controller('grades')
@UseGuards(JwtAuthGuard, RolesGuard)
export class GradesController {
  constructor(
    private readonly grades: GradesService,
    private readonly tenancy: TenancyService,
  ) {}

  @Get()
  async list(
    @Query('classId') classId?: string,
    @Query('studentId') studentId?: string,
    @CurrentUser() user?: AuthUser,
  ) {
    const scope = await this.tenancy.readScope(user);
    return this.grades.list({ classId, studentId, scope });
  }

  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.TEACHER)
  @Post()
  async create(@Body() dto: CreateGradeDto, @CurrentUser() user?: AuthUser) {
    // Resolves student + class, rejects pairs from different schools, and
    // returns the school the write must be authorised against.
    const schoolId = await this.grades.schoolOfPair(dto.studentId, dto.classId);
    await this.tenancy.assertWrite(user, schoolId);
    return this.grades.create(dto);
  }

  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.TEACHER)
  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateGradeDto,
    @CurrentUser() user?: AuthUser,
  ) {
    const grade = await this.grades.findWithContext(id);
    await this.tenancy.assertWrite(user, grade.class.schoolId);
    // Re-pointing a grade at another student/class must stay inside the
    // user's schools too (and the pair must belong to one school).
    if (dto.studentId || dto.classId) {
      const targetSchool = await this.grades.schoolOfPair(
        dto.studentId ?? grade.studentId,
        dto.classId ?? grade.classId,
      );
      await this.tenancy.assertWrite(user, targetSchool);
    }
    return this.grades.update(id, dto);
  }
}
