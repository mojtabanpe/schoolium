import { ForbiddenException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.decorators';
import { TenancyService } from '../tenancy/tenancy.service';
import { SchoolsController } from './schools.controller';

function setup(memberSchools: string[] = ['s-1']) {
  const prisma = {
    schoolMembership: {
      findMany: jest
        .fn()
        .mockResolvedValue(memberSchools.map((schoolId) => ({ schoolId }))),
      findUnique: jest.fn(
        ({
          where,
        }: {
          where: { userId_schoolId: { userId: string; schoolId: string } };
        }) =>
          Promise.resolve(
            memberSchools.includes(where.userId_schoolId.schoolId)
              ? { schoolRole: 'ADMIN' }
              : null,
          ),
      ),
    },
  };
  const demo = {
    isDemo: jest.fn().mockReturnValue(false),
    schoolId: jest.fn().mockResolvedValue('s-demo'),
  };
  const tenancy = new TenancyService(prisma as never, demo as never);
  const schools = {
    findAll: jest.fn().mockResolvedValue([]),
    findOne: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const controller = new SchoolsController(schools as never, tenancy);
  return { controller, schools };
}

const schoolAdmin: AuthUser = {
  id: 'u-1',
  username: 'schadmin',
  role: 'ADMIN',
};
const platform: AuthUser = {
  id: 'u-root',
  username: 'admin',
  role: 'SUPER_ADMIN',
};

describe('SchoolsController tenancy', () => {
  it('anonymous callers get the full public directory', async () => {
    const { controller, schools } = setup();
    await controller.findAll(null);
    expect(schools.findAll).toHaveBeenCalledWith(undefined);
  });

  it('school users only see their member schools in the directory', async () => {
    const { controller, schools } = setup(['s-1']);
    await controller.findAll(schoolAdmin);
    expect(schools.findAll).toHaveBeenCalledWith(['s-1']);
  });

  it('the platform operator sees all schools', async () => {
    const { controller, schools } = setup([]);
    await controller.findAll(platform);
    expect(schools.findAll).toHaveBeenCalledWith(undefined);
  });

  it('PATCH rejects a school ADMIN without a membership there (403)', async () => {
    const { controller, schools } = setup(['s-1']);
    schools.findOne.mockResolvedValue({ id: 's-2' });
    await expect(
      controller.update('s-2', { name: 'تست' } as never, schoolAdmin),
    ).rejects.toThrow(ForbiddenException);
    expect(schools.update).not.toHaveBeenCalled();
  });

  it('PATCH allows an ADMIN member of that school', async () => {
    const { controller, schools } = setup(['s-1']);
    schools.findOne.mockResolvedValue({ id: 's-1' });
    schools.update.mockResolvedValue({ id: 's-1', name: 'تست' });
    await controller.update('s-1', { name: 'تست' } as never, schoolAdmin);
    expect(schools.update).toHaveBeenCalled();
  });
});
