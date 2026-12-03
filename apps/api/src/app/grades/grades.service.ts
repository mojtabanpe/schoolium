import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateGradeDto } from './dto/grade.dto';

@Injectable()
export class GradesService {
  constructor(private readonly prisma: PrismaService) {}

  list(filter: { classId?: string; studentId?: string }) {
    return this.prisma.grade.findMany({
      where: {
        classId: filter.classId,
        studentId: filter.studentId,
      },
      orderBy: { id: 'asc' },
    });
  }

  create(dto: CreateGradeDto) {
    return this.prisma.grade.create({
      data: { ...dto, weight: dto.weight ?? 1 },
    });
  }
}
