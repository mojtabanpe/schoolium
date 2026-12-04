import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ExtractJwt } from 'passport-jwt';

/** Methods that never change data. */
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** POSTs the demo session itself needs (one-click login, rotation, logout). */
const DEMO_ALLOWED_POSTS = new Set([
  '/auth/demo',
  '/auth/refresh',
  '/auth/logout',
]);

interface DemoRequest {
  method: string;
  path: string;
  headers: Record<string, string | undefined>;
}

/**
 * Global read-only guard for the fixed demo user. Global guards run before route
 * guards, so it verifies the bearer token itself; requests without a valid demo
 * token pass through untouched to the normal auth guards. For the demo user:
 * writes are rejected (except the auth POSTs its session needs) and the
 * site-requests area is hidden entirely.
 */
@Injectable()
export class DemoReadOnlyGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<DemoRequest>();
    const token = ExtractJwt.fromAuthHeaderAsBearerToken()(req);
    if (!token) return true;

    let payload: { username?: string };
    try {
      payload = await this.jwt.verifyAsync<{ username?: string }>(token);
    } catch {
      // Invalid/expired token: protected routes will 401 via JwtAuthGuard.
      return true;
    }
    const demoUsername = this.config.get<string>('DEMO_USERNAME') ?? 'demo';
    if (payload.username !== demoUsername) return true;

    // Strip the global /api prefix so paths match controller routes, then
    // lowercase: Express/Nest route matching is case-insensitive by default,
    // so /REQUESTS reaches the same controller as /requests and must be
    // blocked (and allowed auth POSTs must not be over-blocked) the same way.
    const path = req.path.replace(/^\/api(?=\/|$)/, '').toLowerCase();
    if (path === '/requests' || path.startsWith('/requests/')) {
      throw new ForbiddenException('این بخش در حالت دمو در دسترس نیست');
    }
    if (READ_METHODS.has(req.method)) return true;
    if (req.method === 'POST' && DEMO_ALLOWED_POSTS.has(path)) return true;
    throw new ForbiddenException(
      'حالت دمو فقط‌خواندنی است — امکان تغییر داده‌ها وجود ندارد',
    );
  }
}
