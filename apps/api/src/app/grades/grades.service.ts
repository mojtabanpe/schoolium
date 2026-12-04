import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { SchoolScope } from '../tenancy/tenancy.service';
import { CreateGradeDto, UpdateGradeDto } from './dto/grade.dto';

@Injectable()
export class GradesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(filter: {
    classId?: string;
    studentId?: string;
    scope: SchoolScope;
  }) {
    const grades = await this.prisma.grade.findMany({
      where: {
        classId: filter.classId,
        studentId: filter.studentId,
        // Intersecting the filters with the school scope means a classId or
        // studentId from another school simply matches nothing.
        class: filter.scope ? { schoolId: { in: filter.scope } } : undefined,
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

  /**
   * Validates a student/class pair (both must exist and belong to the same
   * school) and returns the school a write must be authorised against.
   */
  async schoolOfPair(studentId: string, classId: string): Promise<string> {
    const [student, cls] = await Promise.all([
      this.prisma.student.findUnique({ where: { id: studentId } }),
      this.prisma.schoolClass.findUnique({ where: { id: classId } }),
    ]);
    if (!student) throw new NotFoundException('دانش‌آموز یافت نشد');
    if (!cls) throw new NotFoundException('کلاس یافت نشد');
    if (student.schoolId !== cls.schoolId) {
      throw new BadRequestException(
        'دانش‌آموز و کلاس باید متعلق به یک مدرسه باشند',
      );
    }
    return cls.schoolId;
  }

  /** The grade plus its school context; 404 when it does not exist. */
  async findWithContext(id: string) {
    const grade = await this.prisma.grade.findUnique({
      where: { id },
      include: { class: { select: { schoolId: true } } },
    });
    if (!grade) throw new NotFoundException('نمره یافت نشد');
    return grade;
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
    if (!found) throw new NotFoundException('نمره یافت نشد');
  }
}
