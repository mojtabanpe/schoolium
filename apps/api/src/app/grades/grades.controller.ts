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
import { Roles } from '../auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
import { GradesService } from './grades.service';
import { CreateGradeDto, UpdateGradeDto } from './dto/grade.dto';

@Controller('grades')
@UseGuards(JwtAuthGuard, RolesGuard)
export class GradesController {
  constructor(private readonly grades: GradesService) {}

  @Get()
  list(
    @Query('classId') classId?: string,
    @Query('studentId') studentId?: string,
  ) {
    return this.grades.list({ classId, studentId });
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
