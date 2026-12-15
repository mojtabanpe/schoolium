import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { PrismaService } from '../prisma/prisma.service';
import { TenantService } from './tenant.service';

const SCHOOL_A = '11111111-1111-4111-8111-111111111111';
const SCHOOL_B = '22222222-2222-4222-8222-222222222222';

describe('TenantService (multi-tenant resolution)', () => {
  let service: TenantService;
  let prisma: {
    schoolMembership: { findFirst: jest.Mock };
    school: { findFirst: jest.Mock };
  };

  beforeEach(() => {
    prisma = {
      schoolMembership: { findFirst: jest.fn().mockResolvedValue(null) },
      school: {
        findFirst: jest
          .fn()
          .mockImplementation(
            ({
              where,
            }: {
              where: { subdomain?: string; published?: boolean };
            }) => {
              if (where.subdomain === 'school-a' && where.published)
                return Promise.resolve({ id: SCHOOL_A });
              if (where.subdomain === 'school-b' && where.published)
                return Promise.resolve({ id: SCHOOL_B });
              if (where.subdomain === 'demo' && where.published)
                return Promise.resolve({ id: SCHOOL_A });
              if (!where.subdomain && where.published)
                return Promise.resolve({ id: SCHOOL_A });
              return Promise.resolve(null);
            },
          ),
      },
    };
    service = new TenantService(prisma as unknown as PrismaService);
  });

  it('always resolves an authenticated user from their JWT schoolId, ignoring spoofed Host headers', async () => {
    const userA = {
      id: 'u-a',
      role: Role.ADMIN,
      schoolId: SCHOOL_A,
      permissions: [],
    } as AuthenticatedUser;
    const reqForB = {
      headers: {
        host: 'school-b.schoolium.ir',
        'x-school-subdomain': 'school-b',
      },
    };
    await expect(service.resolveForRequest(userA, reqForB)).resolves.toBe(
      SCHOOL_A,
    );
  });

  it('falls back to SchoolMembership when JWT lacks schoolId, and rejects non-SUPER_ADMIN with no membership', async () => {
    const userNoJwtSchool = {
      id: 'u-b',
      role: Role.TEACHER,
      permissions: [],
    } as AuthenticatedUser;
    prisma.schoolMembership.findFirst.mockResolvedValueOnce({
      schoolId: SCHOOL_B,
    });
    await expect(
      service.resolveForRequest(userNoJwtSchool, {
        headers: { host: 'school-a.schoolium.ir' },
      }),
    ).resolves.toBe(SCHOOL_B);

    const orphanUser = {
      id: 'u-orphan',
      role: Role.ADMIN,
      permissions: [],
    } as AuthenticatedUser;
    prisma.schoolMembership.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.resolveForRequest(orphanUser, {
        headers: { host: 'school-a.schoolium.ir' },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('extracts demo.schoolium.ir as tenant subdomain (not blocked for host resolution)', () => {
    expect(
      service.extractSubdomain({ headers: { host: 'demo.schoolium.ir' } }),
    ).toBe('demo');
  });

  it('resolves public requests strictly from Host subdomain (A vs B) and fails closed (404) on unknown subdomain', async () => {
    await expect(
      service.resolveForRequest(undefined, {
        headers: { host: 'school-a.schoolium.ir' },
      }),
    ).resolves.toBe(SCHOOL_A);
    await expect(
      service.resolveForRequest(undefined, {
        headers: { host: 'school-b.schoolium.ir' },
      }),
    ).resolves.toBe(SCHOOL_B);
    await expect(
      service.resolveForRequest(undefined, {
        headers: { host: 'unknown.schoolium.ir' },
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
