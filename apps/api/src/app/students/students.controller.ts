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
import { TenancyService } from '../tenancy/tenancy.service';
import { CreateStudentDto, UpdateStudentDto } from './dto/student.dto';
import { StudentsService } from './students.service';

@Controller('students')
@UseGuards(JwtAuthGuard)
export class StudentsController {
  constructor(
    private readonly students: StudentsService,
    private readonly tenancy: TenancyService,
  ) {}

  @Get()
  async list(
    @Query('schoolId') schoolId?: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.students.list(await this.tenancy.readScope(user, schoolId));
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @CurrentUser() user?: AuthUser) {
    const student = await this.students.findOne(id);
    if (!student) {
      throw new NotFoundException('دانش‌آموز یافت نشد');
    }
    await this.tenancy.assertRead(user, student.schoolId);
    return student;
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.TEACHER)
  @Post()
  async create(@Body() dto: CreateStudentDto, @CurrentUser() user?: AuthUser) {
    await this.tenancy.assertWrite(user, dto.schoolId);
    return this.students.create(dto);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.TEACHER)
  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateStudentDto,
    @CurrentUser() user?: AuthUser,
  ) {
    const existing = await this.students.findOne(id);
    if (!existing) {
      throw new NotFoundException('دانش‌آموز یافت نشد');
    }
    await this.tenancy.assertWrite(user, existing.schoolId);
    // Moving a student to another school requires membership there too.
    if (dto.schoolId && dto.schoolId !== existing.schoolId) {
      await this.tenancy.assertWrite(user, dto.schoolId);
    }
    return this.students.update(id, dto);
  }
}
