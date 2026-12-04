import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { SchoolScope } from '../tenancy/tenancy.service';
import { CreateTeacherDto } from './dto/teacher.dto';

@Injectable()
export class TeachersService {
  constructor(private readonly prisma: PrismaService) {}

  list(scope: SchoolScope) {
    return this.prisma.teacher.findMany({
      where: scope ? { schoolId: { in: scope } } : undefined,
      orderBy: { fullName: 'asc' },
    });
  }

  create(dto: CreateTeacherDto) {
    return this.prisma.teacher.create({ data: dto });
  }
}
