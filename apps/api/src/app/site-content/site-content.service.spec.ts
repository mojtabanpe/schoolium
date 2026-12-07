import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { OCCASION_RETENTION_DAYS, OCCASIONS_TABLE, SiteContentService } from './site-content.service';

describe('SiteContentService', () => {
  let service: SiteContentService;
  let prisma: Record<string, Record<string, jest.Mock>>;

  const dayKey = (offsetDays: number) =>
    new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

  beforeEach(async () => {
    prisma = {
      appRecord: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SiteContentService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: { get: (_key: string, fallback: string) => fallback } },
      ],
    }).compile();
    service = module.get(SiteContentService);
  });

  it('deletes occasions past the retention window and keeps the recent ones', async () => {
    prisma['appRecord']['findMany'].mockResolvedValue([
      { sourceId: 'old', payload: { date: dayKey(-(OCCASION_RETENTION_DAYS + 5)) } },
      { sourceId: 'just-gone', payload: { date: dayKey(-1) } },
      { sourceId: 'ahead', payload: { date: dayKey(30) } },
    ]);
    await service.pruneOccasions();
    expect(prisma['appRecord']['deleteMany']).toHaveBeenCalledWith({
      where: { sourceTable: OCCASIONS_TABLE, sourceId: { in: ['old'] } },
    });
  });

  it('leaves a row it cannot date alone rather than destroying it', async () => {
    prisma['appRecord']['findMany'].mockResolvedValue([
      { sourceId: 'undated', payload: { title: 'بدون تاریخ' } },
      { sourceId: 'malformed', payload: { date: '۱۴۰۵/۰۵/۰۱' } },
    ]);
    await expect(service.pruneOccasions()).resolves.toContain('نبود');
    expect(prisma['appRecord']['deleteMany']).not.toHaveBeenCalled();
  });
});
