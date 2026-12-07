import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import type { AccessTokenPayload } from './auth.types';

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const DEMO_ALLOWED_POST_PATHS = new Set([
  '/api/auth/logout',
  '/api/auth/refresh',
  '/api/auth/demo',
  '/auth/logout',
  '/auth/refresh',
  '/auth/demo',
]);

@Injectable()
export class DemoReadOnlyGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const method = (req.method || 'GET').toUpperCase();
    if (READ_METHODS.has(method)) return true;

    const authHeader = req.headers?.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return true;
    const token = authHeader.slice(7).trim();
    if (!token) return true;

    let payload: AccessTokenPayload | null = null;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      });
    } catch {
      return true;
    }

    if (!payload?.isDemo) return true;

    const path = (req.originalUrl || req.url || '').split('?')[0];
    if (method === 'POST' && DEMO_ALLOWED_POST_PATHS.has(path)) {
      return true;
    }
    if (
      method === 'POST' &&
      (path === '/api/data/query' || path === '/data/query') &&
      req.body &&
      typeof req.body === 'object' &&
      (req.body as { operation?: unknown }).operation === 'select'
    ) {
      return true;
    }

    throw new ForbiddenException(
      'حالت دمو فقط خواندنی است و امکان ایجاد، ویرایش یا حذف وجود ندارد.',
    );
  }
}
