import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from './mail.service';
import { CreateRequestDto } from './dto/request.dto';

@Injectable()
export class RequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  async create(dto: CreateRequestDto) {
    const created = await this.prisma.siteRequest.create({ data: dto });
    // Best-effort: never fail the request because email delivery hiccuped.
    void this.mail.sendRequestNotice(dto).catch(() => undefined);
    return { id: created.id };
  }
}
