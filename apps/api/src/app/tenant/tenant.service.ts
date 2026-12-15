import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

import { TENANT_RESERVED_SUBDOMAINS } from './reserved-subdomains';

const BASE_DOMAIN = 'schoolium.ir';

/**
 * Authoritative multi-tenant school resolver.
 *
 * Rules:
 * - Authenticated non-platform users ALWAYS resolve strictly from their JWT /
 *   `SchoolMembership` — never from query params, request body, or headers.
 * - Unauthenticated public requests resolve strictly from the HTTP `Host`
 *   subdomain (`<subdomain>.schoolium.ir`), only matching `published: true`.
 * - Unknown subdomains fail closed with 404 (never fall back to another school).
 */
type RequestWithOptionalHeaders = {
  headers?: Record<string, string | string[] | undefined>;
};

@Injectable()
export class TenantService {
  constructor(private readonly prisma: PrismaService) {}

  async resolveForRequest(
    user?: AuthenticatedUser,
    req?: RequestWithOptionalHeaders,
  ): Promise<string> {
    if (user) {
      if (user.schoolId) return user.schoolId;

      const membership = await this.prisma.schoolMembership?.findFirst({
        where: { userId: user.id },
        orderBy: { createdAt: 'asc' },
        select: { schoolId: true },
      });
      if (membership?.schoolId) return membership.schoolId;

      if (user.role !== Role.SUPER_ADMIN) {
        throw new ForbiddenException('حساب کاربری به هیچ مدرسه‌ای متصل نیست');
      }
      // Platform SUPER_ADMIN without a direct membership may resolve via host or default school
    }

    return this.resolveFromHost(req);
  }

  async resolveFromHost(req?: RequestWithOptionalHeaders): Promise<string> {
    const subdomain = this.extractSubdomain(req);
    if (subdomain) {
      const school = await this.prisma.school?.findFirst({
        where: { subdomain, published: true },
        select: { id: true },
      });
      if (!school) {
        throw new NotFoundException('مدرسه‌ای با این نشانی یافت نشد');
      }
      return school.id;
    }

    const fallback = await this.prisma.school?.findFirst({
      where: { published: true },
      orderBy: [{ isDemo: 'desc' }, { createdAt: 'asc' }],
      select: { id: true },
    });
    if (!fallback) {
      throw new NotFoundException('هیچ مدرسهٔ فعالی در سامانه ثبت نشده است');
    }
    return fallback.id;
  }

  extractSubdomain(req?: RequestWithOptionalHeaders): string | null {
    if (!req?.headers) return null;

    if (process.env['NODE_ENV'] !== 'production') {
      const devOverride = req.headers['x-school-subdomain'];
      if (typeof devOverride === 'string' && devOverride.trim()) {
        const clean = devOverride.trim().toLowerCase();
        if (
          /^[a-z0-9-]+$/.test(clean) &&
          !TENANT_RESERVED_SUBDOMAINS.has(clean)
        ) {
          return clean;
        }
      }
    }

    const rawHost =
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0]
        : undefined) ??
      (typeof req.headers.host === 'string' ? req.headers.host : '');

    const host = rawHost.trim().toLowerCase().split(':')[0];
    if (!host || host === 'localhost' || /^(\d+\.){3}\d+$/.test(host)) {
      return null;
    }

    if (host.endsWith(`.${BASE_DOMAIN}`)) {
      const sub = host.slice(0, -(BASE_DOMAIN.length + 1));
      if (sub && !sub.includes('.') && !TENANT_RESERVED_SUBDOMAINS.has(sub)) {
        return sub;
      }
    }

    if (host.endsWith('.localhost')) {
      const sub = host.slice(0, -'.localhost'.length);
      if (sub && !sub.includes('.') && !TENANT_RESERVED_SUBDOMAINS.has(sub)) {
        return sub;
      }
    }

    return null;
  }
}
