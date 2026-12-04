import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { SchoolScope } from '../tenancy/tenancy.service';
import { CreateSchoolDto, UpdateSchoolDto } from './dto/school.dto';

@Injectable()
export class SchoolsService {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateSchoolDto) {
    return this.prisma.school.create({ data: dto });
  }

  findAll(scope: SchoolScope) {
    return this.prisma.school.findMany({
      where: scope ? { id: { in: scope } } : undefined,
      orderBy: { createdAt: 'desc' },
    });
  }

  findOne(id: string) {
    return this.prisma.school.findUnique({ where: { id } });
  }

  update(id: string, dto: UpdateSchoolDto) {
    return this.prisma.school.update({ where: { id }, data: dto });
  }
}
