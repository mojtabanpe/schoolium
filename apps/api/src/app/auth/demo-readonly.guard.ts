import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { ExtractJwt } from 'passport-jwt';
import type { Observable } from 'rxjs';
import type { AccessTokenPayload, AuthenticatedRequest } from './auth.types';

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const DEMO_ALLOWED_POST_PATHS = new Set([
  '/api/auth/logout',
  '/api/auth/refresh',
  '/api/auth/demo',
  '/auth/logout',
  '/auth/refresh',
  '/auth/demo',
]);

const extractBearer = ExtractJwt.fromAuthHeaderAsBearerToken();

/**
 * Runs as a global `APP_INTERCEPTOR` (after `JwtAuthGuard` / `OptionalJwtAuthGuard`),
 * so `request.user` is already populated by Passport and verified against the database.
 * Falls back to `passport-jwt`'s case-insensitive bearer extractor only on unguarded
 * routes where `request.user` is not set.
 */
@Injectable()
export class DemoReadOnlyInterceptor implements NestInterceptor {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const req = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest & Request>();
    const method = (req.method || 'GET').toUpperCase();
    if (READ_METHODS.has(method)) return next.handle();

    const isDemo = await this.isDemoRequest(req);
    if (!isDemo) return next.handle();

    if (this.isAllowedDemoPost(method, req)) {
      return next.handle();
    }

    throw new ForbiddenException(
      'حالت دمو فقط خواندنی است و امکان ایجاد، ویرایش یا حذف وجود ندارد.',
    );
  }

  private async isDemoRequest(
    req: AuthenticatedRequest & Request,
  ): Promise<boolean> {
    if (req.user) {
      return Boolean(req.user.isDemo);
    }

    // Defense-in-depth for routes without JwtAuthGuard/OptionalJwtAuthGuard
    const token = extractBearer(req);
    if (!token) return false;

    try {
      const payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      });
      return Boolean(payload?.isDemo);
    } catch {
      return false;
    }
  }

  private isAllowedDemoPost(method: string, req: Request): boolean {
    if (method !== 'POST') return false;
    const path = (req.originalUrl || req.url || '').split('?')[0];

    if (DEMO_ALLOWED_POST_PATHS.has(path)) {
      return true;
    }

    const body =
      req.body && typeof req.body === 'object'
        ? (req.body as Record<string, unknown>)
        : null;

    if (path === '/api/data/query' || path === '/data/query') {
      const op = body?.['operation'];
      return op === 'select' || op === undefined;
    }

    if (path === '/api/meetings/admin' || path === '/meetings/admin') {
      return body?.['action'] === 'usage';
    }

    return false;
  }
}
