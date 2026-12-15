import type { ExecutionContext } from '@nestjs/common';
import type { ThrottlerModuleOptions } from '@nestjs/throttler';
import { ROOMKIT_EVENTS_PATH } from './roomkit/roomkit-events.controller';

/** The path as Express sees it, without the query string and with the global prefix. */
function pathOf(context: ExecutionContext): string {
  return String(
    context.switchToHttp().getRequest<{ path?: string }>().path ?? '',
  );
}

/**
 * Credentials are presented here, and nowhere else. `/api/billing/unlock` belongs in
 * this bucket and not the default one: it takes a single shared passphrase, so it is
 * the one endpoint in the API where guessing in bulk is actually worth a try.
 * `/api/users/me/password` is here for the same reason — it checks the caller's
 * current password, so it answers the same question `/auth/login` does. The two
 * `/auth/otp/*` routes are credentials as well: one spends the school's SMS credit,
 * the other guesses a six-digit code.
 */
const AUTH_PATHS = [
  '/api/auth/login',
  '/api/auth/otp/request',
  '/api/auth/otp/verify',
  '/api/auth/refresh',
  '/api/billing/unlock',
  '/api/users/me/password',
];

/**
 * Requests that are supposed to be frequent, and whose volume is not a signal of
 * abuse: the container's own health probe (every few seconds, forever), RoomKit's
 * signed webhook, and public file reads — one dashboard screen pulls a dozen images
 * and would otherwise spend a user's whole budget rendering once.
 */
const EXEMPT_PREFIXES = [
  `/api/${ROOMKIT_EVENTS_PATH}`,
  '/api/health',
  '/api/storage/public/',
];

const PUBLIC_PREFIX = '/api/public/';

/**
 * The room client's quality beacon (POST /api/meetings/:slug/quality, every 30s per
 * student). A whole school often shares one IP: 150 students would spend the
 * default 300/min bucket on beacons alone and starve joins and data requests. The
 * route is JWT-only and is one in-memory upsert keyed by user, so repeats cost nothing.
 */
const QUALITY_BEACON = /^\/api\/meetings\/[^/]+\/quality$/;

/**
 * Rate limits, keyed per client IP (see `trust proxy` in `main.ts` — without it every
 * request would share the nginx address and one bucket would throttle the school).
 *
 * Two buckets rather than one number, because the abuse is not all the same shape.
 * Guessing a password is worth a handful of tries a minute; opening a dashboard
 * screen legitimately fires a dozen requests at once, and a limit tight enough for
 * the first would break the second.
 *
 * Every throttler applies to every route unless it opts out, so each bucket carries
 * its own `skipIf` — the auth bucket would otherwise cap the whole API at ten
 * requests a minute.
 */
export const throttlerOptions: ThrottlerModuleOptions = {
  errorMessage:
    'تعداد درخواست‌ها بیش از حد مجاز است. کمی بعد دوباره تلاش کنید.',
  throttlers: [
    {
      name: 'default',
      ttl: 60_000,
      limit: 300,
      skipIf: (context) => {
        const path = pathOf(context);
        return (
          EXEMPT_PREFIXES.some((prefix) => path.startsWith(prefix)) ||
          path.startsWith(PUBLIC_PREFIX) ||
          QUALITY_BEACON.test(path)
        );
      },
    },
    {
      name: 'public',
      ttl: 60_000,
      limit: 1200,
      skipIf: (context) => !pathOf(context).startsWith(PUBLIC_PREFIX),
    },
    {
      name: 'auth',
      ttl: 60_000,
      limit: 10,
      skipIf: (context) => !AUTH_PATHS.includes(pathOf(context)),
    },
  ],
};
