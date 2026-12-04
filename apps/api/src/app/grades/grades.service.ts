import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateGradeDto, UpdateGradeDto } from './dto/grade.dto';

@Injectable()
export class GradesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(filter: {
    classId?: string;
    studentId?: string;
    schoolId?: string;
  }) {
    const grades = await this.prisma.grade.findMany({
      where: {
        classId: filter.classId,
        studentId: filter.studentId,
        class: filter.schoolId ? { schoolId: filter.schoolId } : undefined,
      },
      orderBy: { id: 'asc' },
      include: {
        student: { select: { fullName: true } },
        class: { select: { name: true } },
      },
    });
    return grades.map(({ student, class: cls, ...grade }) => ({
      ...grade,
      studentName: student?.fullName,
      className: cls?.name,
    }));
  }

  create(dto: CreateGradeDto) {
    return this.prisma.grade.create({
      data: { ...dto, weight: dto.weight ?? 1 },
    });
  }

  async update(id: string, dto: UpdateGradeDto) {
    await this.ensureExists(id);
    return this.prisma.grade.update({ where: { id }, data: dto });
  }

  private async ensureExists(id: string) {
    const found = await this.prisma.grade.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Grade not found');
  }
}
