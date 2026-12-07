import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('ready')
  async ready() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { database: 'ready', service: 'gam-api', status: 'ok' };
  }
}
