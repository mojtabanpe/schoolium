import type { ExecutionContext } from '@nestjs/common';
import { throttlerOptions } from './throttling';

const at = (path: string) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ path }) }),
  }) as unknown as ExecutionContext;

const buckets = Object.fromEntries(
  (Array.isArray(throttlerOptions)
    ? throttlerOptions
    : throttlerOptions.throttlers
  ).map((row) => [row.name, row]),
);

describe('rate limiting', () => {
  const applies = (bucket: string, path: string) =>
    !buckets[bucket].skipIf?.(at(path));

  it('spends the auth budget only where credentials are presented', () => {
    expect(applies('auth', '/api/auth/login')).toBe(true);
    expect(applies('auth', '/api/auth/refresh')).toBe(true);
    // The trap: every throttler applies to every route unless it opts out, so a
    // missing skip here would cap the whole API at the login limit.
    expect(applies('auth', '/api/attendance/sessions')).toBe(false);
    expect(applies('auth', '/api/auth/me')).toBe(false);
  });

  it('keeps the login limit tight and the general one loose', () => {
    expect(buckets['auth'].limit).toBeLessThanOrEqual(10);
    expect(Number(buckets['default'].limit)).toBeGreaterThanOrEqual(100);
  });

  it('exempts the traffic whose volume is not a signal of abuse', () => {
    expect(applies('default', '/api/health/ready')).toBe(false);
    expect(applies('default', '/api/roomkit/events')).toBe(false);
    expect(applies('default', '/api/storage/public/site-media/logo.png')).toBe(
      false,
    );
    expect(applies('default', '/api/public/site-context')).toBe(false);
  });

  it('rate-limits anonymous public site reads on a loose bucket', () => {
    expect(applies('public', '/api/public/site-context')).toBe(true);
    expect(Number(buckets['public'].limit)).toBeGreaterThanOrEqual(600);
    expect(applies('public', '/api/students')).toBe(false);
  });

  it('still limits ordinary API traffic', () => {
    expect(applies('default', '/api/students')).toBe(true);
    expect(applies('default', '/api/finance/invoices')).toBe(true);
    // A path that merely starts like an exempt one must not slip through.
    expect(applies('default', '/api/storage/upload')).toBe(true);
  });
});
