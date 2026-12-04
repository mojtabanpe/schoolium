import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AdminService } from './admin.service';

function setup() {
  const prisma = {
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    school: { findUnique: jest.fn() },
    schoolMembership: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      upsert: jest.fn(),
      delete: jest.fn(),
    },
  };
  const service = new AdminService(prisma as never);
  return { service, prisma };
}

describe('AdminService.setUserRole', () => {
  it('refuses self-demotion (avoids locking out the last operator)', async () => {
    const { service } = setup();
    await expect(
      service.setUserRole('u-root', 'u-root', 'STUDENT'),
    ).rejects.toThrow(BadRequestException);
  });

  it('404 when the target user does not exist', async () => {
    const { service, prisma } = setup();
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.setUserRole('u-root', 'u-x', 'ADMIN')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('updates the platform role', async () => {
    const { service, prisma } = setup();
    prisma.user.findUnique.mockResolvedValue({ id: 'u-2' });
    prisma.user.update.mockResolvedValue({ id: 'u-2', role: 'ADMIN' });

    await service.setUserRole('u-root', 'u-2', 'ADMIN');

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u-2' },
      data: { role: 'ADMIN' },
      select: { id: true, username: true, displayName: true, role: true },
    });
  });
});

describe('AdminService memberships', () => {
  it('upsertMember 404s for an unknown school or user', async () => {
    const { service, prisma } = setup();
    prisma.school.findUnique.mockResolvedValue(null);
    await expect(service.upsertMember('s-x', 'u-2', 'ADMIN')).rejects.toThrow(
      NotFoundException,
    );

    prisma.school.findUnique.mockResolvedValue({ id: 's-1' });
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.upsertMember('s-1', 'u-x', 'ADMIN')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('upsertMember creates or updates the membership', async () => {
    const { service, prisma } = setup();
    prisma.school.findUnique.mockResolvedValue({ id: 's-1' });
    prisma.user.findUnique.mockResolvedValue({ id: 'u-2' });
    prisma.schoolMembership.upsert.mockResolvedValue({});

    await service.upsertMember('s-1', 'u-2', 'TEACHER');

    expect(prisma.schoolMembership.upsert).toHaveBeenCalledWith({
      where: { userId_schoolId: { userId: 'u-2', schoolId: 's-1' } },
      update: { schoolRole: 'TEACHER' },
      create: { userId: 'u-2', schoolId: 's-1', schoolRole: 'TEACHER' },
    });
  });

  it('removeMember 404s when the membership does not exist', async () => {
    const { service, prisma } = setup();
    prisma.schoolMembership.findUnique.mockResolvedValue(null);
    await expect(service.removeMember('s-1', 'u-2')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('removeMember deletes the membership', async () => {
    const { service, prisma } = setup();
    prisma.schoolMembership.findUnique.mockResolvedValue({ id: 'm-1' });
    prisma.schoolMembership.delete.mockResolvedValue({});

    await service.removeMember('s-1', 'u-2');

    expect(prisma.schoolMembership.delete).toHaveBeenCalledWith({
      where: { id: 'm-1' },
    });
  });
});
