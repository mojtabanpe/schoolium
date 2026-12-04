import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateRequestDto } from './dto/request.dto';

@Injectable()
export class RequestsService {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateRequestDto) {
    return this.prisma.siteRequest.create({ data: dto });
  }

  list() {
    return this.prisma.siteRequest.findMany({ orderBy: { createdAt: 'desc' } });
  }
}
