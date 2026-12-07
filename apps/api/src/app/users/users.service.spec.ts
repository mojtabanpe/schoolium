import {
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Prisma } from '../../generated/prisma/client';
import { Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from './users.service';

const admin = {
  id: 'a1',
  role: Role.ADMIN,
  permissions: [],
} as AuthenticatedUser;
const superAdmin = {
  id: 'sa1',
  role: Role.SUPER_ADMIN,
  permissions: [],
} as AuthenticatedUser;

describe('UsersService', () => {
  let service: UsersService;
  let prisma: Record<string, Record<string, jest.Mock>>;

  beforeEach(async () => {
    prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 's1',
          role: Role.STUDENT,
          fullName: 'علی رضایی',
          username: 'ali',
        }),
        count: jest.fn().mockResolvedValue(1),
        delete: jest.fn().mockResolvedValue({ id: 's1' }),
        update: jest.fn(),
        create: jest
          .fn()
          .mockResolvedValue({ id: 'new-user', email: 'ali@school.internal' }),
      },
      invoice: { count: jest.fn().mockResolvedValue(0) },
      payment: { count: jest.fn().mockResolvedValue(0) },
      appRecord: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn(),
      },
      auditLog: { create: jest.fn() },
      refreshToken: { updateMany: jest.fn() },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [UsersService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get(UsersService);
  });

  describe('create', () => {
    const input = {
      email: 'ali@school.internal',
      password: 'password123',
      full_name: 'علی رضایی',
      role: 'student',
    };

    beforeEach(() => {
      prisma['user']['findUnique'].mockResolvedValue(null);
    });

    it('creates the account with the requested role', async () => {
      await expect(service.create(input)).resolves.toEqual({
        user: { id: 'new-user', email: input.email },
      });
      expect(prisma['user']['create']).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            username: 'ali',
            role: Role.STUDENT,
          }),
        }),
      );
    });

    it('maps only a unique constraint violation to the duplicate account message', async () => {
      const error = new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed',
        { code: 'P2002', clientVersion: '7.9.1' },
      );
      prisma['user']['create'].mockRejectedValue(error);
      await expect(service.create(input)).rejects.toThrow(
        'این ایمیل یا نام کاربری قبلاً ثبت شده است',
      );
    });

    it.each(['lookup', 'insert'])(
      'logs an unexpected %s failure and returns a server error',
      async (stage) => {
        const error = new Error('Database connection unavailable');
        const log = jest
          .spyOn(Logger.prototype, 'error')
          .mockImplementation(() => undefined);
        prisma['user'][
          stage === 'lookup' ? 'findUnique' : 'create'
        ].mockRejectedValue(error);
        try {
          await expect(service.create(input)).rejects.toBeInstanceOf(
            InternalServerErrorException,
          );
          expect(log).toHaveBeenCalledWith(
            'Account creation failed',
            error.stack,
          );
        } finally {
          log.mockRestore();
        }
      },
    );

    it('rejects a short password before calling the database', async () => {
      await expect(
        service.create({ ...input, password: 'short' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma['user']['findUnique']).not.toHaveBeenCalled();
      expect(prisma['user']['create']).not.toHaveBeenCalled();
    });
  });

  it('refuses to delete the account doing the deleting', async () => {
    await expect(service.remove('a1', admin)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma['user']['delete']).not.toHaveBeenCalled();
  });

  it('keeps admin accounts beyond the reach of another admin', async () => {
    prisma['user']['findUnique'].mockResolvedValue({
      id: 'a2',
      role: Role.ADMIN,
      fullName: 'مدیر',
      username: 'm',
    });
    await expect(service.remove('a2', admin)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('will not delete the last super admin', async () => {
    prisma['user']['findUnique'].mockResolvedValue({
      id: 'sa2',
      role: Role.SUPER_ADMIN,
      fullName: 'ارشد',
      username: 's',
    });
    prisma['user']['count'].mockResolvedValue(0);
    await expect(service.remove('sa2', superAdmin)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  // Invoices cascade with the student and payments are Restrict on the staff who wrote
  // them: either way, deleting would take the ledger with it.
  it('refuses when the account carries financial records, and says to deactivate instead', async () => {
    prisma['invoice']['count'].mockResolvedValueOnce(3).mockResolvedValue(0);
    await expect(service.remove('s1', admin)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma['user']['delete']).not.toHaveBeenCalled();
  });

  it('purges the app-records rows that named the person, then deletes and logs', async () => {
    prisma['appRecord']['findMany'].mockResolvedValue([
      { sourceId: 'cs1', payload: { student_id: 's1', class_id: 'c1' } },
      { sourceId: 'cs2', payload: { student_id: 'other', class_id: 'c1' } },
    ]);
    await service.remove('s1', admin);
    expect(prisma['appRecord']['deleteMany']).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ sourceId: { in: ['cs1'] } }),
      }),
    );
    expect(prisma['user']['delete']).toHaveBeenCalledWith({
      where: { id: 's1' },
    });
    expect(prisma['auditLog']['create']).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'user.delete',
          entityId: 's1',
        }),
      }),
    );
  });

  it('refuses a new password that is too short before touching the account', async () => {
    await expect(
      service.changeOwnPassword(admin, 'current-one', 'short'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma['user']['update']).not.toHaveBeenCalled();
  });

  describe('setPassword', () => {
    beforeEach(() => {
      (prisma as Record<string, unknown>)['$transaction'] = jest
        .fn()
        .mockResolvedValue([]);
    });

    it("sets a student's password, ends their sessions and logs who did it", async () => {
      await expect(
        service.setPassword(superAdmin, 's1', 'new-password-1'),
      ).resolves.toEqual({ ok: true });
      expect(prisma['user']['update']).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 's1' },
          data: expect.objectContaining({ tokenVersion: { increment: 1 } }),
        }),
      );
      expect(prisma['refreshToken']['updateMany']).toHaveBeenCalled();
      expect(prisma['auditLog']['create']).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            actorId: 'sa1',
            action: 'user.password.set',
          }),
        }),
      );
    });

    it('will not touch an admin or super admin account', async () => {
      for (const role of [Role.ADMIN, Role.SUPER_ADMIN]) {
        prisma['user']['findUnique'].mockResolvedValueOnce({ id: 'x1', role });
        await expect(
          service.setPassword(superAdmin, 'x1', 'new-password-1'),
        ).rejects.toBeInstanceOf(ForbiddenException);
      }
      expect(prisma['user']['update']).not.toHaveBeenCalled();
    });

    it('refuses a password shorter than eight characters', async () => {
      await expect(
        service.setPassword(superAdmin, 's1', 'short'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma['user']['update']).not.toHaveBeenCalled();
    });
  });

  describe('me', () => {
    const userRow = (role: Role) => ({
      id: 'u1',
      email: 'u@x',
      username: 'u',
      fullName: 'کاربر',
      phone: null,
      avatarUrl: null,
      role,
      isActive: true,
      createdAt: new Date('2026-01-01'),
      lastLoginAt: null,
    });

    it('lists a parent’s children, which the parent cannot look up through the staff tables', async () => {
      prisma['user']['findUnique'].mockResolvedValue(userRow(Role.PARENT));
      prisma['appRecord']['findMany'].mockResolvedValue([
        { payload: { parent_id: 'u1', student_id: 'c1' } },
        { payload: { parent_id: 'someone-else', student_id: 'c2' } },
      ]);
      prisma['user']['findMany'] = jest
        .fn()
        .mockImplementation(({ where }: { where: { id: { in: string[] } } }) =>
          Promise.resolve(
            where.id.in.map((id) => ({ id, fullName: `فرزند ${id}` })),
          ),
        );
      const me = await service.me({
        id: 'u1',
        role: Role.PARENT,
        permissions: [],
      } as unknown as AuthenticatedUser);
      expect(me).toMatchObject({
        role: 'parent',
        children: [{ id: 'c1', full_name: 'فرزند c1' }],
      });
    });

    it('gives nobody else a children list', async () => {
      prisma['user']['findUnique'].mockResolvedValue(userRow(Role.STUDENT));
      const me = await service.me({
        id: 'u1',
        role: Role.STUDENT,
        permissions: [],
      } as unknown as AuthenticatedUser);
      expect(me).not.toHaveProperty('children');
    });
  });

  describe('multi-tenant A/B isolation (Phase 2A)', () => {
    const SCHOOL_A = '11111111-1111-4111-8111-111111111111';
    const adminA = {
      id: 'a-a',
      role: Role.ADMIN,
      schoolId: SCHOOL_A,
      permissions: [],
    } as AuthenticatedUser;

    beforeEach(() => {
      prisma['schoolMembership'] = {
        create: jest.fn().mockResolvedValue({ id: 'm1' }),
        findFirst: jest.fn().mockResolvedValue(null),
      };
    });

    it('attaches newly created users to the actor school via SchoolMembership', async () => {
      prisma['user']['findUnique'].mockResolvedValue(null);
      await service.create(
        {
          email: 's@a.ir',
          password: 'password123',
          full_name: 'دانش‌آموز الف',
          role: 'student',
        },
        adminA,
        SCHOOL_A,
      );
      expect(prisma['schoolMembership']['create']).toHaveBeenCalledWith({
        data: {
          userId: 'new-user',
          schoolId: SCHOOL_A,
          schoolRole: Role.STUDENT,
        },
      });
    });

    it('blocks a School A admin from deleting a user belonging to School B', async () => {
      prisma['schoolMembership']['findFirst'].mockResolvedValue(null);
      await expect(
        service.remove('s-from-b', adminA, SCHOOL_A),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma['user']['delete']).not.toHaveBeenCalled();
    });
  });
});
