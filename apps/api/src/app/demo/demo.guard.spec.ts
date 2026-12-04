import { ForbiddenException } from '@nestjs/common';
import { DemoReadOnlyGuard } from './demo.guard';

function setup(payload: { username?: string } | null, verifyError = false) {
  const jwt = {
    verifyAsync: verifyError
      ? jest.fn().mockRejectedValue(new Error('invalid token'))
      : jest.fn().mockResolvedValue(payload),
  };
  const config = { get: jest.fn().mockReturnValue(undefined) };
  const guard = new DemoReadOnlyGuard(jwt as never, config as never);
  return { guard, jwt };
}

function context(method: string, path: string, token?: string) {
  const req = {
    method,
    path,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  };
  return {
    switchToHttp: () => ({ getRequest: () => req }),
  } as never;
}

describe('DemoReadOnlyGuard', () => {
  it('passes requests without a token through to the normal auth guards', async () => {
    const { guard } = setup(null);
    await expect(
      guard.canActivate(context('POST', '/api/students')),
    ).resolves.toBe(true);
  });

  it('passes an invalid token through (JwtAuthGuard will 401)', async () => {
    const { guard } = setup(null, true);
    await expect(
      guard.canActivate(context('GET', '/api/students', 'bad')),
    ).resolves.toBe(true);
  });

  it('does not restrict non-demo users', async () => {
    const { guard } = setup({ username: 'admin' });
    await expect(
      guard.canActivate(context('POST', '/api/students', 't')),
    ).resolves.toBe(true);
  });

  it('allows demo reads', async () => {
    const { guard } = setup({ username: 'demo' });
    await expect(
      guard.canActivate(context('GET', '/api/students', 't')),
    ).resolves.toBe(true);
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'rejects demo %s writes',
    async (method) => {
      const { guard } = setup({ username: 'demo' });
      await expect(
        guard.canActivate(context(method, '/api/students', 't')),
      ).rejects.toThrow(ForbiddenException);
    },
  );

  it.each(['/api/auth/demo', '/api/auth/refresh', '/api/auth/logout'])(
    'allows the demo session POST %s',
    async (path) => {
      const { guard } = setup({ username: 'demo' });
      await expect(guard.canActivate(context('POST', path, 't'))).resolves.toBe(
        true,
      );
    },
  );

  it('rejects other demo auth writes (login/register)', async () => {
    const { guard } = setup({ username: 'demo' });
    await expect(
      guard.canActivate(context('POST', '/api/auth/register', 't')),
    ).rejects.toThrow(ForbiddenException);
  });

  it.each(['GET', 'POST'])(
    'hides the requests area from demo (%s)',
    async (method) => {
      const { guard } = setup({ username: 'demo' });
      await expect(
        guard.canActivate(context(method, '/api/requests', 't')),
      ).rejects.toThrow(ForbiddenException);
    },
  );
});
