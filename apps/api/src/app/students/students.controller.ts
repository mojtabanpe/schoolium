import {
  Body,
  Controller,
  Get,
  NotFoundException,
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
import { CreateStudentDto, UpdateStudentDto } from './dto/student.dto';
import { StudentsService } from './students.service';

@Controller('students')
@UseGuards(JwtAuthGuard)
export class StudentsController {
  constructor(
    private readonly students: StudentsService,
    private readonly demo: DemoService,
  ) {}

  @Get()
  async list(
    @Query('schoolId') schoolId?: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.students.list(await this.demo.scopedSchoolId(user, schoolId));
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @CurrentUser() user?: AuthUser) {
    const student = await this.students.findOne(id);
    if (!student) {
      throw new NotFoundException('دانش‌آموز یافت نشد');
    }
    await this.demo.assertReadAccess(user, student.schoolId);
    return student;
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.TEACHER)
  @Post()
  create(@Body() dto: CreateStudentDto) {
    return this.students.create(dto);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.TEACHER)
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateStudentDto) {
    return this.students.update(id, dto);
  }
}
