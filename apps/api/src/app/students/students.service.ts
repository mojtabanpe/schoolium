import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStudentDto } from './dto/student.dto';

@Injectable()
export class StudentsService {
  constructor(private readonly prisma: PrismaService) {}

  list(schoolId?: string) {
    return this.prisma.student.findMany({
      where: schoolId ? { schoolId } : undefined,
      orderBy: { fullName: 'asc' },
    });
  }

  findOne(id: string) {
    return this.prisma.student.findUnique({ where: { id } });
  }

  create(dto: CreateStudentDto) {
    return this.prisma.student.create({ data: dto });
  }
}
