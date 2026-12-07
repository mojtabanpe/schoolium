import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { of } from 'rxjs';
import { DemoReadOnlyInterceptor } from './demo-readonly.guard';

function makeContext(req: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

function makeNext(): CallHandler {
  return {
    handle: jest.fn().mockReturnValue(of({ ok: true })),
  };
}

describe('DemoReadOnlyInterceptor', () => {
  const jwt = {
    verifyAsync: jest.fn(),
  } as unknown as JwtService;
  const config = {
    getOrThrow: jest.fn().mockReturnValue('secret-value'),
  } as unknown as ConfigService;

  const interceptor = new DemoReadOnlyInterceptor(jwt, config);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('allows GET requests for demo users without verifying token', async () => {
    const next = makeNext();
    await interceptor.intercept(
      makeContext({
        method: 'GET',
        user: { id: 'u1', isDemo: true },
        headers: { authorization: 'Bearer demo-token' },
      }),
      next,
    );
    expect(next.handle).toHaveBeenCalledTimes(1);
    expect(jwt.verifyAsync).not.toHaveBeenCalled();
  });

  it('decides based on authenticated request.user.isDemo regardless of authorization header', async () => {
    const next = makeNext();
    await expect(
      interceptor.intercept(
        makeContext({
          method: 'POST',
          originalUrl: '/api/data/query',
          user: { id: 'demo-1', isDemo: true },
          headers: { authorization: 'bearer demo-token' },
          body: {
            table: 'articles',
            operation: 'insert',
            values: { title: 'x' },
          },
        }),
        next,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(next.handle).not.toHaveBeenCalled();
    expect(jwt.verifyAsync).not.toHaveBeenCalled();
  });

  it.each([
    'Bearer demo-token',
    'bearer demo-token',
    'BEARER demo-token',
    'bEaReR   demo-token',
  ])(
    'blocks unguarded route fallback for header shape: %s',
    async (authHeader) => {
      (jwt.verifyAsync as jest.Mock).mockResolvedValue({ isDemo: true });
      const next = makeNext();
      await expect(
        interceptor.intercept(
          makeContext({
            method: 'POST',
            originalUrl: '/api/requests',
            headers: { authorization: authHeader },
            body: { schoolName: 'test' },
          }),
          next,
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(jwt.verifyAsync).toHaveBeenCalledWith('demo-token', {
        secret: 'secret-value',
      });
      expect(next.handle).not.toHaveBeenCalled();
    },
  );

  it('allows POST /api/data/query with operation select (or omitted) for demo users', async () => {
    const next1 = makeNext();
    await interceptor.intercept(
      makeContext({
        method: 'POST',
        originalUrl: '/api/data/query',
        user: { id: 'demo-1', isDemo: true },
        body: { table: 'classes', operation: 'select' },
      }),
      next1,
    );
    expect(next1.handle).toHaveBeenCalledTimes(1);

    const next2 = makeNext();
    await interceptor.intercept(
      makeContext({
        method: 'POST',
        originalUrl: '/api/data/query',
        user: { id: 'demo-1', isDemo: true },
        body: { table: 'classes' },
      }),
      next2,
    );
    expect(next2.handle).toHaveBeenCalledTimes(1);
  });

  it('allows POST /api/meetings/admin with action usage, blocks create/update/delete', async () => {
    const nextUsage = makeNext();
    await interceptor.intercept(
      makeContext({
        method: 'POST',
        originalUrl: '/api/meetings/admin',
        user: { id: 'demo-1', isDemo: true },
        body: { action: 'usage' },
      }),
      nextUsage,
    );
    expect(nextUsage.handle).toHaveBeenCalledTimes(1);

    for (const action of ['create', 'update', 'delete']) {
      await expect(
        interceptor.intercept(
          makeContext({
            method: 'POST',
            originalUrl: '/api/meetings/admin',
            user: { id: 'demo-1', isDemo: true },
            body: { action },
          }),
          makeNext(),
        ),
      ).rejects.toThrow(ForbiddenException);
    }
  });

  it('blocks DELETE, PUT, PATCH requests for demo users', async () => {
    for (const method of ['DELETE', 'PUT', 'PATCH']) {
      await expect(
        interceptor.intercept(
          makeContext({
            method,
            originalUrl: '/api/users/123',
            user: { id: 'demo-1', isDemo: true },
          }),
          makeNext(),
        ),
      ).rejects.toThrow(ForbiddenException);
    }
  });

  it('allows writes for authenticated non-demo users', async () => {
    const next = makeNext();
    await interceptor.intercept(
      makeContext({
        method: 'POST',
        originalUrl: '/api/users',
        user: { id: 'admin-1', isDemo: false },
      }),
      next,
    );
    expect(next.handle).toHaveBeenCalledTimes(1);
  });
});
