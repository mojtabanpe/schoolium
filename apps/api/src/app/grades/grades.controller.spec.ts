import { ForbiddenException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.decorators';
import { TenancyService } from '../tenancy/tenancy.service';
import { GradesController } from './grades.controller';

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
  const grades = {
    list: jest.fn().mockResolvedValue([]),
    schoolOfPair: jest.fn(),
    findWithContext: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const controller = new GradesController(grades as never, tenancy);
  return { controller, grades };
}

const schoolAdmin: AuthUser = {
  id: 'u-1',
  username: 'schadmin',
  role: 'ADMIN',
};

describe('GradesController tenancy', () => {
  it('list intersects filters with the membership scope', async () => {
    const { controller, grades } = setup(['s-1']);
    await controller.list('c-9', undefined, schoolAdmin);
    expect(grades.list).toHaveBeenCalledWith({
      classId: 'c-9',
      studentId: undefined,
      scope: ['s-1'],
    });
  });

  it('create rejects a student/class pair of a non-member school (403)', async () => {
    const { controller, grades } = setup(['s-1']);
    grades.schoolOfPair.mockResolvedValue('s-2');
    await expect(
      controller.create(
        { studentId: 'st-2', classId: 'c-2', score: 18 } as never,
        schoolAdmin,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(grades.create).not.toHaveBeenCalled();
  });

  it('update rejects a grade of another school (403)', async () => {
    const { controller, grades } = setup(['s-1']);
    grades.findWithContext.mockResolvedValue({
      id: 'g-2',
      studentId: 'st-2',
      classId: 'c-2',
      class: { schoolId: 's-2' },
    });
    await expect(
      controller.update('g-2', { score: 20 } as never, schoolAdmin),
    ).rejects.toThrow(ForbiddenException);
    expect(grades.update).not.toHaveBeenCalled();
  });

  it('update rejects re-pointing a grade at a non-member school (403)', async () => {
    const { controller, grades } = setup(['s-1']);
    grades.findWithContext.mockResolvedValue({
      id: 'g-1',
      studentId: 'st-1',
      classId: 'c-1',
      class: { schoolId: 's-1' },
    });
    grades.schoolOfPair.mockResolvedValue('s-2');
    await expect(
      controller.update('g-1', { classId: 'c-2' } as never, schoolAdmin),
    ).rejects.toThrow(ForbiddenException);
    expect(grades.update).not.toHaveBeenCalled();
    expect(grades.schoolOfPair).toHaveBeenCalledWith('st-1', 'c-2');
  });
});
