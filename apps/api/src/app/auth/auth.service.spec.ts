import { UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import { hash } from 'bcryptjs';
import { Role } from '../../generated/prisma/enums';
import type { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';

/**
 * Sign-in and, above all, what a signed-in account may do: the permission list put in
 * the token is the access the rest of the API enforces.
 */
describe('AuthService', () => {
  const rolePermissions: Record<string, string[]> = {
    ADMIN: ['manage_announcements', 'manage_finance', 'manage_students'],
    TEACHER: ['manage_grades', 'manage_attendance'],
  };
  let userPermissions: Record<string, string[]>;
  let users: Record<string, Record<string, unknown>>;
  let issued: { permissions: string[] } | null;
  let service: AuthService;

  beforeEach(async () => {
    const passwordHash = await hash('right-password', 4);
    users = {
      admin: {
        id: 'admin',
        username: 'admin',
        role: Role.ADMIN,
        isActive: true,
        passwordHash,
        tokenVersion: 0,
      },
      teacher: {
        id: 'teacher',
        username: 'teacher',
        role: Role.TEACHER,
        isActive: true,
        passwordHash,
        tokenVersion: 0,
      },
      root: {
        id: 'root',
        username: 'root',
        role: Role.SUPER_ADMIN,
        isActive: true,
        passwordHash,
        tokenVersion: 0,
      },
      gone: {
        id: 'gone',
        username: 'gone',
        role: Role.TEACHER,
        isActive: false,
        passwordHash,
        tokenVersion: 0,
      },
      demo: {
        id: 'demo',
        username: 'demo',
        role: Role.ADMIN,
        isActive: true,
        isDemo: true,
        passwordHash,
        tokenVersion: 0,
      },
    };
    userPermissions = {};
    issued = null;
    const prisma = {
      user: {
        findFirst: jest
          .fn()
          .mockImplementation(
            ({ where }: { where: { OR: { username?: string }[] } }) =>
              Promise.resolve(users[where.OR[1].username ?? ''] ?? null),
          ),
        findUnique: jest
          .fn()
          .mockImplementation(({ where }: { where: { id: string } }) =>
            Promise.resolve(users[where.id] ?? null),
          ),
        update: jest.fn(),
      },
      rolePermission: {
        findMany: jest
          .fn()
          .mockImplementation(({ where }: { where: { role: string } }) =>
            Promise.resolve(
              (rolePermissions[where.role] ?? []).map((permissionKey) => ({
                permissionKey,
              })),
            ),
          ),
      },
      userPermission: {
        findMany: jest
          .fn()
          .mockImplementation(({ where }: { where: { userId: string } }) =>
            Promise.resolve(
              (userPermissions[where.userId] ?? []).map((permissionKey) => ({
                permissionKey,
              })),
            ),
          ),
      },
      permission: {
        findMany: jest
          .fn()
          .mockResolvedValue(
            ['manage_announcements', 'manage_finance', 'manage_counseling'].map(
              (key) => ({ key }),
            ),
          ),
      },
      refreshToken: { create: jest.fn().mockResolvedValue({}) },
    };
    const jwt = {
      signAsync: jest
        .fn()
        .mockImplementation((payload: { permissions?: string[] }) => {
          if (payload.permissions)
            issued = { permissions: payload.permissions };
          return Promise.resolve('token');
        }),
    };
    const config = {
      getOrThrow: (key: string) => (key.endsWith('TTL') ? '15m' : 'secret'),
      get: () => undefined,
    };
    service = new AuthService(
      prisma as unknown as PrismaService,
      jwt as unknown as JwtService,
      config as unknown as ConfigService,
    );
  });

  const permissionsOf = async (username: string) => {
    await service.login(username, 'right-password');
    return issued?.permissions.slice().sort();
  };

  it('refuses a wrong password, deactivated account, and password login for demo account alike', async () => {
    await expect(service.login('admin', 'wrong')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(
      service.login('gone', 'right-password'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      service.login('demo', 'right-password'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      service.login('nobody', 'right-password'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('gives an admin exactly the permissions ticked for them, not the whole role', async () => {
    userPermissions['admin'] = ['manage_announcements'];
    expect(await permissionsOf('admin')).toEqual(['manage_announcements']);
  });

  it('keeps the role default for an admin nobody has configured', async () => {
    expect(await permissionsOf('admin')).toEqual([
      'manage_announcements',
      'manage_finance',
      'manage_students',
    ]);
  });

  it('adds a teacher’s own grants to the role — a teacher made counsellor stays a teacher', async () => {
    userPermissions['teacher'] = ['manage_counseling'];
    expect(await permissionsOf('teacher')).toEqual([
      'manage_attendance',
      'manage_counseling',
      'manage_grades',
    ]);
  });

  it('gives the super admin every permission in the catalogue', async () => {
    expect(await permissionsOf('root')).toEqual([
      'manage_announcements',
      'manage_counseling',
      'manage_finance',
    ]);
  });
});
