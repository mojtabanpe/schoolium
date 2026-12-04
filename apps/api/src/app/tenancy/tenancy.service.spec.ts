import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.decorators';
import { TenancyService } from './tenancy.service';

function setup(memberships: Record<string, string[]> = {}) {
  const prisma = {
    schoolMembership: {
      findMany: jest.fn(({ where }: { where: { userId: string } }) =>
        Promise.resolve(
          (memberships[where.userId] ?? []).map((schoolId) => ({ schoolId })),
        ),
      ),
      findUnique: jest.fn(
        ({
          where,
        }: {
          where: { userId_schoolId: { userId: string; schoolId: string } };
        }) => {
          const { userId, schoolId } = where.userId_schoolId;
          const schoolRole = (memberships[userId] ?? []).includes(schoolId)
            ? 'ADMIN'
            : null;
          return Promise.resolve(
            schoolRole ? { userId, schoolId, schoolRole } : null,
          );
        },
      ),
    },
  };
  const demo = {
    isDemo: jest.fn((user?: AuthUser | null) => user?.username === 'demo'),
    schoolId: jest.fn().mockResolvedValue('s-demo'),
  };
  const service = new TenancyService(prisma as never, demo as never);
  return { service, prisma, demo };
}

const platform: AuthUser = {
  id: 'u-root',
  username: 'admin',
  role: 'SUPER_ADMIN',
};
const schoolUser: AuthUser = { id: 'u-1', username: 'schadmin', role: 'ADMIN' };
const demoUser: AuthUser = {
  id: 'u-demo',
  username: 'demo',
  role: 'ADMIN',
  isDemo: true,
};

describe('TenancyService.readScope', () => {
  it('platform SUPER_ADMIN is cross-school (undefined = all, requested honoured)', async () => {
    const { service } = setup();
    expect(await service.readScope(platform)).toBeUndefined();
    expect(await service.readScope(platform, 's-any')).toEqual(['s-any']);
  });

  it('school users are scoped to their memberships', async () => {
    const { service } = setup({ 'u-1': ['s-1', 's-2'] });
    expect(await service.readScope(schoolUser)).toEqual(['s-1', 's-2']);
    expect(await service.readScope(schoolUser, 's-2')).toEqual(['s-2']);
  });

  it('rejects a requested school outside the memberships (403)', async () => {
    const { service } = setup({ 'u-1': ['s-1'] });
    await expect(service.readScope(schoolUser, 's-2')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('a user without memberships gets an empty scope (matches nothing)', async () => {
    const { service } = setup();
    expect(await service.readScope(schoolUser)).toEqual([]);
  });

  it('the demo user stays pinned to the demo school, whatever was requested', async () => {
    const { service } = setup({ 'u-demo': ['s-demo'] });
    expect(await service.readScope(demoUser)).toEqual(['s-demo']);
    expect(await service.readScope(demoUser, 's-other')).toEqual(['s-demo']);
  });

  it('rejects an unauthenticated caller', async () => {
    const { service } = setup();
    await expect(service.readScope(undefined)).rejects.toThrow(
      ForbiddenException,
    );
  });
});

describe('TenancyService.assertRead (404, no existence leak)', () => {
  it('platform SUPER_ADMIN reads any school', async () => {
    const { service, prisma } = setup();
    await service.assertRead(platform, 's-any');
    expect(prisma.schoolMembership.findUnique).not.toHaveBeenCalled();
  });

  it('hides rows of non-member schools from school users', async () => {
    const { service } = setup({ 'u-1': ['s-1'] });
    await service.assertRead(schoolUser, 's-1');
    await expect(service.assertRead(schoolUser, 's-2')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('hides rows outside the demo school from the demo user', async () => {
    const { service } = setup({ 'u-demo': ['s-demo'] });
    await service.assertRead(demoUser, 's-demo');
    await expect(service.assertRead(demoUser, 's-2')).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('TenancyService.assertWrite (403)', () => {
  it('platform SUPER_ADMIN writes any school without a membership', async () => {
    const { service, prisma } = setup();
    await service.assertWrite(platform, 's-any');
    expect(prisma.schoolMembership.findUnique).not.toHaveBeenCalled();
  });

  it('school users may only write their member schools', async () => {
    const { service } = setup({ 'u-1': ['s-1'] });
    await service.assertWrite(schoolUser, 's-1');
    await expect(service.assertWrite(schoolUser, 's-2')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('a user without memberships cannot write anywhere', async () => {
    const { service } = setup();
    await expect(service.assertWrite(schoolUser, 's-1')).rejects.toThrow(
      ForbiddenException,
    );
  });
});

describe('TenancyService.assertSchoolAdmin', () => {
  it('accepts the platform operator and ADMIN members only', async () => {
    const { service, prisma } = setup({ 'u-1': ['s-1'] });
    await service.assertSchoolAdmin(platform, 's-1');
    await service.assertSchoolAdmin(schoolUser, 's-1');
    await expect(service.assertSchoolAdmin(schoolUser, 's-2')).rejects.toThrow(
      ForbiddenException,
    );
    prisma.schoolMembership.findUnique.mockResolvedValue({
      userId: 'u-1',
      schoolId: 's-1',
      schoolRole: 'TEACHER',
    });
    await expect(service.assertSchoolAdmin(schoolUser, 's-1')).rejects.toThrow(
      ForbiddenException,
    );
  });
});
