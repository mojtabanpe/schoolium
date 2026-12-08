import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateRequestDto } from './dto/request.dto';
import { RequestsService } from './requests.service';
import type { PrismaService } from '../prisma/prisma.service';

describe('SiteRequest UTM validation and persistence', () => {
  it('accepts valid request payload with all 5 UTM fields', async () => {
    const dto = plainToInstance(CreateRequestDto, {
      fullName: 'علی رضایی',
      contact: '09121234567',
      schoolName: 'دبیرستان نمونه',
      plan: 'حرفه‌ای',
      utmSource: 'instagram',
      utmMedium: 'cpc',
      utmCampaign: 'pilot_1405',
      utmContent: 'video_1',
      utmTerm: 'سایت مدرسه',
    });
    const errors = await validate(dto);
    expect(errors).toEqual([]);

    const create = jest.fn().mockResolvedValue({ id: 'req-1', ...dto });
    const service = new RequestsService({
      siteRequest: { create, findMany: jest.fn() },
    } as unknown as PrismaService);
    await service.create(dto);
    expect(create).toHaveBeenCalledWith({ data: dto });
  });

  it('rejects UTM values exceeding 120 characters', async () => {
    const dto = plainToInstance(CreateRequestDto, {
      fullName: 'علی رضایی',
      contact: '09121234567',
      utmSource: 'x'.repeat(121),
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'utmSource')).toBe(true);
  });

  it('remains backward-compatible when UTM fields are omitted', async () => {
    const dto = plainToInstance(CreateRequestDto, {
      fullName: 'سارا احمدی',
      contact: 'sara@school.ir',
    });
    const errors = await validate(dto);
    expect(errors).toEqual([]);
  });
});
