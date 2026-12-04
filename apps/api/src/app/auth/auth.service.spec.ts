import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';
import { hashToken } from './token.util';

interface PrismaMock {
  refreshToken: {
    findUnique: jest.Mock;
    update: jest.Mock;
    updateMany: jest.Mock;
    create: jest.Mock;
  };
  user: {
    findUnique: jest.Mock;
    findFirst: jest.Mock;
    create: jest.Mock;
  };
}

function setup() {
  const prisma: PrismaMock = {
    refreshToken: {
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      create: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
    },
  };
  const jwt = { signAsync: jest.fn().mockResolvedValue('jwt-access') };
  const config = {
    getOrThrow: jest.fn().mockReturnValue('secret'),
    get: jest.fn().mockReturnValue(undefined),
  };
  const service = new AuthService(
    prisma as unknown as never,
    jwt as unknown as JwtService,
    config as never,
  );
  return { service, prisma };
}

const future = () => new Date(Date.now() + 60_000);

describe('AuthService.refresh (rotation + reuse detection)', () => {
  it('rejects an unknown token', async () => {
    const { service, prisma } = setup();
    prisma.refreshToken.findUnique.mockResolvedValue(null);
    await expect(service.refresh('unknown')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('revokes the whole family when a consumed token is reused', async () => {
    const { service, prisma } = setup();
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 't1',
      familyId: 'family-1',
      revokedAt: new Date('2026-01-01T00:00:00Z'),
      expiresAt: future(),
      userId: 'u1',
    });
    prisma.refreshToken.updateMany.mockResolvedValue({ count: 2 });

    await expect(service.refresh('stolen')).rejects.toThrow(
      UnauthorizedException,
    );
    expect(prisma.refreshToken.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: hashToken('stolen') },
    });
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { familyId: 'family-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('rotates a valid token: revokes the used one and mints a new pair', async () => {
    const { service, prisma } = setup();
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 't1',
      familyId: 'family-1',
      revokedAt: null,
      expiresAt: future(),
      userId: 'u1',
    });
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      username: 'u',
      email: 'u@example.com',
      displayName: 'U',
      role: 'ADMIN',
      isActive: true,
    });
    prisma.refreshToken.update.mockResolvedValue({});
    prisma.refreshToken.create.mockResolvedValue({});

    const result = await service.refresh('good');

    expect(prisma.refreshToken.update).toHaveBeenCalledWith({
      where: { id: 't1' },
      data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.refreshToken.create).toHaveBeenCalledTimes(1);
    expect(result.accessToken).toBe('jwt-access');
    expect(typeof result.refreshToken).toBe('string');
    expect(result.role).toBe('ADMIN');
  });

  it('rejects when the user is deactivated', async () => {
    const { service, prisma } = setup();
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 't1',
      familyId: 'family-1',
      revokedAt: null,
      expiresAt: future(),
      userId: 'u1',
    });
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', isActive: false });
    prisma.refreshToken.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.refresh('good')).rejects.toThrow(
      UnauthorizedException,
    );
    expect(prisma.refreshToken.updateMany).toHaveBeenCalled();
  });
});

describe('AuthService.demo (one-click public demo)', () => {
  it('rejects when the fixed demo user does not exist', async () => {
    const { service, prisma } = setup();
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.demo()).rejects.toThrow(ServiceUnavailableException);
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { username: 'demo' },
    });
  });

  it('issues tokens only for the fixed demo user, flagged isDemo', async () => {
    const { service, prisma } = setup();
    prisma.user.findUnique.mockResolvedValue({
      id: 'u-demo',
      username: 'demo',
      email: 'demo@example.com',
      displayName: 'کاربر دمو',
      role: 'ADMIN',
      isActive: true,
    });
    prisma.refreshToken.create.mockResolvedValue({});

    const result = await service.demo();

    expect(result.role).toBe('ADMIN');
    expect(result.isDemo).toBe(true);
    expect(result.accessToken).toBe('jwt-access');
    expect(typeof result.refreshToken).toBe('string');
  });
});

describe('AuthService.register (no role escalation)', () => {
  const dto = {
    username: 'newuser',
    email: 'new@example.com',
    password: 'a-strong-password',
    displayName: 'کاربر تازه',
  };

  function setupRegister() {
    const ctx = setup();
    ctx.prisma.user.findFirst.mockResolvedValue(null);
    ctx.prisma.user.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: 'u-new', isActive: true, ...data }),
    );
    ctx.prisma.refreshToken.create.mockResolvedValue({});
    return ctx;
  }

  it.each(['SUPER_ADMIN', 'ADMIN', 'TEACHER', 'PARENT'] as const)(
    'ignores a submitted %s role and always creates a STUDENT',
    async (role) => {
      const { service, prisma } = setupRegister();

      const result = await service.register({ ...dto, role });

      expect(prisma.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ role: 'STUDENT' }),
      });
      expect(result.role).toBe('STUDENT');
    },
  );

  it('creates a STUDENT when no role is submitted', async () => {
    const { service, prisma } = setupRegister();

    const result = await service.register({ ...dto });

    expect(prisma.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ role: 'STUDENT' }),
    });
    expect(result.role).toBe('STUDENT');
  });
});
