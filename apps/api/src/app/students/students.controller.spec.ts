import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.decorators';
import { TenancyService } from '../tenancy/tenancy.service';
import { StudentsController } from './students.controller';

/**
 * Cross-school regression: the controller wires the REAL TenancyService
 * (membership table mocked) into every read/write path.
 */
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
  const students = {
    list: jest.fn().mockResolvedValue([]),
    findOne: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const controller = new StudentsController(students as never, tenancy);
  return { controller, students };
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

describe('StudentsController tenancy', () => {
  it('list passes the membership scope to the service', async () => {
    const { controller, students } = setup(['s-1', 's-2']);
    await controller.list(undefined, schoolAdmin);
    expect(students.list).toHaveBeenCalledWith(['s-1', 's-2']);
  });

  it('list rejects a schoolId query outside the memberships (403)', async () => {
    const { controller, students } = setup(['s-1']);
    await expect(controller.list('s-2', schoolAdmin)).rejects.toThrow(
      ForbiddenException,
    );
    expect(students.list).not.toHaveBeenCalled();
  });

  it('findOne hides a student of another school (404)', async () => {
    const { controller, students } = setup(['s-1']);
    students.findOne.mockResolvedValue({ id: 'st-2', schoolId: 's-2' });
    await expect(controller.findOne('st-2', schoolAdmin)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('findOne 404s for a missing student', async () => {
    const { controller, students } = setup();
    students.findOne.mockResolvedValue(null);
    await expect(controller.findOne('st-x', schoolAdmin)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('platform SUPER_ADMIN reads any school', async () => {
    const { controller, students } = setup([]);
    const row = { id: 'st-2', schoolId: 's-2' };
    students.findOne.mockResolvedValue(row);
    expect(await controller.findOne('st-2', platform)).toBe(row);
    await controller.list('s-2', platform);
    expect(students.list).toHaveBeenCalledWith(['s-2']);
  });

  it('create rejects a schoolId body outside the memberships (403)', async () => {
    const { controller, students } = setup(['s-1']);
    await expect(
      controller.create(
        { schoolId: 's-2', fullName: 'تست' } as never,
        schoolAdmin,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(students.create).not.toHaveBeenCalled();
  });

  it('create allows a member school', async () => {
    const { controller, students } = setup(['s-1']);
    const dto = { schoolId: 's-1', fullName: 'تست' };
    students.create.mockResolvedValue({ id: 'st-new', ...dto });
    await controller.create(dto as never, schoolAdmin);
    expect(students.create).toHaveBeenCalledWith(dto);
  });

  it('update rejects editing a student of another school (403)', async () => {
    const { controller, students } = setup(['s-1']);
    students.findOne.mockResolvedValue({ id: 'st-2', schoolId: 's-2' });
    await expect(
      controller.update('st-2', { fullName: 'تست' } as never, schoolAdmin),
    ).rejects.toThrow(ForbiddenException);
    expect(students.update).not.toHaveBeenCalled();
  });

  it('update rejects moving a student into a non-member school (403)', async () => {
    const { controller, students } = setup(['s-1']);
    students.findOne.mockResolvedValue({ id: 'st-1', schoolId: 's-1' });
    await expect(
      controller.update('st-1', { schoolId: 's-2' } as never, schoolAdmin),
    ).rejects.toThrow(ForbiddenException);
    expect(students.update).not.toHaveBeenCalled();
  });
});
