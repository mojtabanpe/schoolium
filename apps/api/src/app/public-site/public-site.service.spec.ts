import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { PublicSiteService } from './public-site.service';

describe('PublicSiteService', () => {
  let service: PublicSiteService;
  let prisma: { school: { findFirst: jest.Mock } };

  beforeEach(() => {
    prisma = {
      school: {
        findFirst: jest.fn(),
      },
    };
    service = new PublicSiteService(prisma as unknown as PrismaService);
  });

  it('extracts demo from demo.schoolium.ir host', () => {
    expect(
      service.extractSubdomainFromRequest({
        headers: { host: 'demo.schoolium.ir' },
      }),
    ).toBe('demo');
  });

  it('returns school context for a published subdomain', async () => {
    prisma.school.findFirst.mockResolvedValue({
      subdomain: 'habib-jiroft',
      name: 'مدرسه حبیب',
      city: 'جیرفت',
      published: true,
      isDemo: false,
    });
    const ctx = await service.resolveBySubdomain('habib-jiroft');
    expect(ctx.city).toBe('جیرفت');
    expect(ctx.isDemo).toBe(false);
  });

  it('404 for unknown subdomain', async () => {
    prisma.school.findFirst.mockResolvedValue(null);
    await expect(service.resolveBySubdomain('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
