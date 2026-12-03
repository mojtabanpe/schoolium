import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTeacherDto } from './dto/teacher.dto';

@Injectable()
export class TeachersService {
  constructor(private readonly prisma: PrismaService) {}

  list(schoolId?: string) {
    return this.prisma.teacher.findMany({
      where: schoolId ? { schoolId } : undefined,
      orderBy: { fullName: 'asc' },
    });
  }

  create(dto: CreateTeacherDto) {
    return this.prisma.teacher.create({ data: dto });
  }
}
