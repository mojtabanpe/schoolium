import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateNewsDto, UpdateNewsDto, UpsertSiteDto } from './dto/site.dto';
import { isReservedSubdomain } from './reserved-subdomains';

/** The only site fields ever exposed without authentication. */
export interface PublicSite {
  subdomain: string;
  name: string;
  city: string | null;
  template: string;
  brandColor: string;
  logoUrl: string | null;
  tagline: string | null;
  about: string | null;
  phone: string | null;
  address: string | null;
}

export interface PublicNews {
  id: string;
  title: string;
  body: string;
  createdAt: Date;
}

const PUBLIC_SITE_SELECT = {
  subdomain: true,
  template: true,
  brandColor: true,
  logoUrl: true,
  tagline: true,
  about: true,
  phone: true,
  address: true,
  // Only name + city of the school; never code, users, students or teachers.
  school: { select: { name: true, city: true } },
} satisfies Prisma.SchoolSiteSelect;

const PUBLIC_NEWS_SELECT = {
  id: true,
  title: true,
  body: true,
  createdAt: true,
} satisfies Prisma.SchoolNewsSelect;

const SITE_NOT_FOUND = 'سایت یافت نشد';
const NEWS_NOT_FOUND = 'خبر یافت نشد';

/** Blank/whitespace strings clear an optional field. */
function clean(value: string | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

@Injectable()
export class SiteService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------- public (no auth) ----------

  /** Published sites only; unknown and unpublished are indistinguishable (404). */
  async findPublic(subdomain: string): Promise<PublicSite> {
    const row = await this.prisma.schoolSite.findFirst({
      where: { subdomain: subdomain.toLowerCase(), published: true },
      select: PUBLIC_SITE_SELECT,
    });
    if (!row) throw new NotFoundException(SITE_NOT_FOUND);
    return {
      subdomain: row.subdomain,
      name: row.school.name,
      city: row.school.city,
      template: row.template,
      brandColor: row.brandColor,
      logoUrl: row.logoUrl,
      tagline: row.tagline,
      about: row.about,
      phone: row.phone,
      address: row.address,
    };
  }

  async listPublicNews(subdomain: string, limit = 20): Promise<PublicNews[]> {
    const schoolId = await this.publishedSchoolId(subdomain);
    const rows = await this.prisma.schoolNews.findMany({
      where: { schoolId, published: true },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 50),
      select: PUBLIC_NEWS_SELECT,
    });
    return rows.map(toPublicNews);
  }

  async findPublicNews(subdomain: string, id: string): Promise<PublicNews> {
    const schoolId = await this.publishedSchoolId(subdomain);
    const row = await this.prisma.schoolNews.findFirst({
      where: { id, schoolId, published: true },
      select: PUBLIC_NEWS_SELECT,
    });
    if (!row) throw new NotFoundException(NEWS_NOT_FOUND);
    return toPublicNews(row);
  }

  private async publishedSchoolId(subdomain: string): Promise<string> {
    const site = await this.prisma.schoolSite.findFirst({
      where: { subdomain: subdomain.toLowerCase(), published: true },
      select: { schoolId: true },
    });
    if (!site) throw new NotFoundException(SITE_NOT_FOUND);
    return site.schoolId;
  }

  // ---------- admin (caller already passed tenancy.assertSchoolAdmin) ----------

  async getSettings(schoolId: string) {
    const site = await this.prisma.schoolSite.findUnique({
      where: { schoolId },
    });
    return site ?? DEFAULT_SETTINGS;
  }

  async upsertSettings(
    schoolId: string,
    dto: UpsertSiteDto,
    isPlatform: boolean,
  ) {
    const existing = await this.prisma.schoolSite.findUnique({
      where: { schoolId },
    });
    const subdomain = dto.subdomain?.toLowerCase();
    if (subdomain && isReservedSubdomain(subdomain)) {
      throw new BadRequestException('این زیردامنه رزرو شده است');
    }
    if (existing && subdomain && subdomain !== existing.subdomain) {
      if (!isPlatform) {
        throw new BadRequestException(
          'تغییر زیردامنه فقط توسط مدیر پلتفرم ممکن است',
        );
      }
    }
    if (!existing && !subdomain) {
      throw new BadRequestException('زیردامنه الزامی است');
    }
    const finalSubdomain = subdomain ?? existing?.subdomain;
    if (dto.published && !finalSubdomain) {
      throw new BadRequestException('برای انتشار ابتدا زیردامنه را تعیین کنید');
    }

    const fields = {
      template: dto.template,
      brandColor: dto.brandColor?.toLowerCase(),
      logoUrl: clean(dto.logoUrl),
      tagline: clean(dto.tagline),
      about: clean(dto.about),
      phone: clean(dto.phone),
      address: clean(dto.address),
      published: dto.published,
    };
    try {
      if (!existing) {
        return await this.prisma.schoolSite.create({
          data: { ...fields, schoolId, subdomain: subdomain as string },
        });
      }
      return await this.prisma.schoolSite.update({
        where: { schoolId },
        data: { ...fields, subdomain },
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        throw new ConflictException('این زیردامنه قبلاً گرفته شده است');
      }
      throw e;
    }
  }

  listNews(schoolId: string) {
    return this.prisma.schoolNews.findMany({
      where: { schoolId },
      orderBy: { createdAt: 'desc' },
    });
  }

  createNews(schoolId: string, dto: CreateNewsDto) {
    return this.prisma.schoolNews.create({
      data: {
        schoolId,
        title: dto.title.trim(),
        body: dto.body.trim(),
        published: dto.published ?? true,
      },
    });
  }

  async updateNews(schoolId: string, id: string, dto: UpdateNewsDto) {
    await this.ownedNews(schoolId, id);
    return this.prisma.schoolNews.update({
      where: { id },
      data: {
        title: dto.title?.trim(),
        body: dto.body?.trim(),
        published: dto.published,
      },
    });
  }

  async removeNews(schoolId: string, id: string) {
    await this.ownedNews(schoolId, id);
    await this.prisma.schoolNews.delete({ where: { id } });
    return { deleted: true };
  }

  /** A news id from another school looks like a missing one (404). */
  private async ownedNews(schoolId: string, id: string) {
    const row = await this.prisma.schoolNews.findFirst({
      where: { id, schoolId },
      select: { id: true },
    });
    if (!row) throw new NotFoundException(NEWS_NOT_FOUND);
  }
}

function toPublicNews(row: PublicNews): PublicNews {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    createdAt: row.createdAt,
  };
}

const DEFAULT_SETTINGS = {
  id: null,
  subdomain: null,
  template: 'default',
  brandColor: '#1f6b3a',
  logoUrl: null,
  tagline: null,
  about: null,
  phone: null,
  address: null,
  published: false,
};
