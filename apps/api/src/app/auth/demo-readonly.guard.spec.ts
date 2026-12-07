import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { DemoReadOnlyGuard } from './demo-readonly.guard';

function makeContext(req: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

describe('DemoReadOnlyGuard', () => {
  const jwt = {
    verifyAsync: jest.fn(),
  } as unknown as JwtService;
  const config = {
    getOrThrow: jest.fn().mockReturnValue('secret-value'),
  } as unknown as ConfigService;

  const guard = new DemoReadOnlyGuard(jwt, config);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('allows GET requests for demo users', async () => {
    await expect(
      guard.canActivate(
        makeContext({
          method: 'GET',
          headers: { authorization: 'Bearer demo-token' },
        }),
      ),
    ).resolves.toBe(true);
  });

  it('allows POST /api/data/query with action select for demo users', async () => {
    (jwt.verifyAsync as jest.Mock).mockResolvedValue({ isDemo: true });
    await expect(
      guard.canActivate(
        makeContext({
          method: 'POST',
          originalUrl: '/api/data/query',
          headers: { authorization: 'Bearer demo-token' },
          body: { table: 'classes', operation: 'select' },
        }),
      ),
    ).resolves.toBe(true);
  });

  it('blocks POST /api/data/query with action insert for demo users', async () => {
    (jwt.verifyAsync as jest.Mock).mockResolvedValue({ isDemo: true });
    await expect(
      guard.canActivate(
        makeContext({
          method: 'POST',
          originalUrl: '/api/data/query',
          headers: { authorization: 'Bearer demo-token' },
          body: { table: 'classes', operation: 'insert' },
        }),
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('blocks DELETE requests for demo users', async () => {
    (jwt.verifyAsync as jest.Mock).mockResolvedValue({ isDemo: true });
    await expect(
      guard.canActivate(
        makeContext({
          method: 'DELETE',
          originalUrl: '/api/users/123',
          headers: { authorization: 'Bearer demo-token' },
        }),
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows writes for non-demo users', async () => {
    (jwt.verifyAsync as jest.Mock).mockResolvedValue({ isDemo: false });
    await expect(
      guard.canActivate(
        makeContext({
          method: 'POST',
          originalUrl: '/api/users',
          headers: { authorization: 'Bearer admin-token' },
        }),
      ),
    ).resolves.toBe(true);
  });
});
