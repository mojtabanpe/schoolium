import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateClassDto } from './dto/class.dto';

/** Public shape returned to the Angular apps — matches `SchoolClass` in @schoolium/shared/types. */
export interface ClassView {
  id: string;
  schoolId: string;
  name: string;
  subject: string;
  teacherId?: string;
  capacity: number;
  enrolledCount: number;
  startsAt?: string;
}

@Injectable()
export class ClassesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(schoolId?: string): Promise<ClassView[]> {
    const rows = await this.prisma.schoolClass.findMany({
      where: schoolId ? { schoolId } : undefined,
      include: { _count: { select: { enrollments: true } } },
      orderBy: { name: 'asc' },
    });
    return rows.map((row) => this.toView(row));
  }

  async create(dto: CreateClassDto): Promise<ClassView> {
    const created = await this.prisma.schoolClass.create({
      data: {
        schoolId: dto.schoolId,
        name: dto.name,
        subject: dto.subject,
        teacherId: dto.teacherId,
        capacity: dto.capacity ?? 30,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : undefined,
      },
      include: { _count: { select: { enrollments: true } } },
    });
    return this.toView(created);
  }

  private toView(
    row: {
      id: string;
      schoolId: string;
      name: string;
      subject: string;
      teacherId: string | null;
      capacity: number;
      startsAt: Date | null;
      _count: { enrollments: number };
    },
  ): ClassView {
    return {
      id: row.id,
      schoolId: row.schoolId,
      name: row.name,
      subject: row.subject,
      teacherId: row.teacherId ?? undefined,
      capacity: row.capacity,
      enrolledCount: row._count.enrollments,
      startsAt: row.startsAt?.toISOString(),
    };
  }
}
