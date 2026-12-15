import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TENANT_RESERVED_SUBDOMAINS } from '../tenant/reserved-subdomains';

export interface PublicSiteContext {
  subdomain: string;
  name: string;
  city: string | null;
  published: boolean;
  isDemo: boolean;
}

type RequestWithOptionalHeaders = {
  headers?: Record<string, string | string[] | undefined>;
};

const BASE_DOMAIN = 'schoolium.ir';

const CONTEXT_CACHE_TTL_MS = 30_000;

@Injectable()
export class PublicSiteService {
  private readonly contextCache = new Map<
    string,
    { expires: number; value: PublicSiteContext }
  >();

  constructor(private readonly prisma: PrismaService) {}

  extractSubdomainFromRequest(req?: RequestWithOptionalHeaders): string | null {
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

  async resolveBySubdomain(subdomain: string): Promise<PublicSiteContext> {
    const key = subdomain.trim().toLowerCase();
    const hit = this.contextCache.get(key);
    if (hit && hit.expires > Date.now()) {
      return hit.value;
    }

    const school = await this.prisma.school.findFirst({
      where: { subdomain, published: true },
      select: {
        subdomain: true,
        name: true,
        city: true,
        published: true,
        isDemo: true,
      },
    });
    if (!school) {
      throw new NotFoundException('مدرسه‌ای با این نشانی یافت نشد');
    }
    this.contextCache.set(key, {
      expires: Date.now() + CONTEXT_CACHE_TTL_MS,
      value: school,
    });
    return school;
  }

  async resolveFromRequest(
    req?: RequestWithOptionalHeaders,
  ): Promise<PublicSiteContext> {
    const subdomain = this.extractSubdomainFromRequest(req);
    if (!subdomain) {
      throw new NotFoundException('مدرسه‌ای با این نشانی یافت نشد');
    }
    return this.resolveBySubdomain(subdomain);
  }
}
