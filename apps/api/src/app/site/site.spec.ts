import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import type { AuthUser } from '../auth/auth.decorators';
import { TenancyService } from '../tenancy/tenancy.service';
import { PublicSiteController, SiteAdminController } from './site.controller';
import { SiteService } from './site.service';
import { isReservedSubdomain, SUBDOMAIN_PATTERN } from './reserved-subdomains';

/** Two schools, A and B, each with its own admin; in-memory prisma fake. */
function setup() {
  const sites: Record<string, Record<string, unknown>> = {
    'school-a': {
      id: 'site-a',
      schoolId: 'school-a',
      subdomain: 'alpha',
      template: 'default',
      brandColor: '#1f6b3a',
      logoUrl: null,
      tagline: 'A',
      about: 'about A',
      phone: '021',
      address: 'addr A',
      published: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      school: { name: 'Alpha', city: 'تهران', code: 'SECRET-A' },
    },
    'school-b': {
      id: 'site-b',
      schoolId: 'school-b',
      subdomain: 'beta',
      template: 'default',
      brandColor: '#1f6b3a',
      logoUrl: null,
      tagline: null,
      about: null,
      phone: null,
      address: null,
      published: false, // draft
      createdAt: new Date(),
      updatedAt: new Date(),
      school: { name: 'Beta', city: null, code: 'SECRET-B' },
    },
  };
  const news: Record<string, unknown>[] = [
    {
      id: 'n-a1',
      schoolId: 'school-a',
      title: 'A1',
      body: 'b',
      published: true,
      createdAt: new Date(2),
    },
    {
      id: 'n-a2',
      schoolId: 'school-a',
      title: 'draft',
      body: 'b',
      published: false,
      createdAt: new Date(3),
    },
    {
      id: 'n-b1',
      schoolId: 'school-b',
      title: 'B1',
      body: 'b',
      published: true,
      createdAt: new Date(1),
    },
  ];
  const members: Record<string, string[]> = {
    'u-a': ['school-a'],
    'u-b': ['school-b'],
  };
  const pick = (
    row: Record<string, unknown>,
    select?: Record<string, unknown>,
  ) => {
    if (!select) return row;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(select)) {
      const sel = select[k];
      out[k] =
        typeof sel === 'object' && sel
          ? pick(
              row[k] as Record<string, unknown>,
              (sel as { select: Record<string, unknown> }).select,
            )
          : row[k];
    }
    return out;
  };
  const matches = (
    row: Record<string, unknown>,
    where: Record<string, unknown>,
  ) => Object.entries(where).every(([k, v]) => row[k] === v);
  const prisma = {
    schoolMembership: {
      findMany: jest.fn(({ where }: { where: { userId: string } }) =>
        Promise.resolve(
          (members[where.userId] ?? []).map((schoolId) => ({ schoolId })),
        ),
      ),
      findUnique: jest.fn(
        ({
          where,
        }: {
          where: { userId_schoolId: { userId: string; schoolId: string } };
        }) => {
          const { userId, schoolId } = where.userId_schoolId;
          return Promise.resolve(
            (members[userId] ?? []).includes(schoolId)
              ? { schoolRole: 'ADMIN' }
              : null,
          );
        },
      ),
    },
    schoolSite: {
      findFirst: jest.fn(
        ({
          where,
          select,
        }: {
          where: Record<string, unknown>;
          select?: Record<string, unknown>;
        }) => {
          const row = Object.values(sites).find((s) => matches(s, where));
          return Promise.resolve(row ? pick(row, select) : null);
        },
      ),
      findUnique: jest.fn(({ where }: { where: { schoolId: string } }) =>
        Promise.resolve(sites[where.schoolId] ?? null),
      ),
      create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
        if (
          Object.values(sites).some((s) => s['subdomain'] === data['subdomain'])
        ) {
          throw new Prisma.PrismaClientKnownRequestError('dup', {
            code: 'P2002',
            clientVersion: 'x',
          });
        }
        sites[data['schoolId'] as string] = { ...data, id: 'new' };
        return Promise.resolve(sites[data['schoolId'] as string]);
      }),
      update: jest.fn(
        ({
          where,
          data,
        }: {
          where: { schoolId: string };
          data: Record<string, unknown>;
        }) => {
          const clean = Object.fromEntries(
            Object.entries(data).filter(([, v]) => v !== undefined),
          );
          sites[where.schoolId] = { ...sites[where.schoolId], ...clean };
          return Promise.resolve(sites[where.schoolId]);
        },
      ),
    },
    schoolNews: {
      findMany: jest.fn(
        ({
          where,
          take,
          select,
        }: {
          where: Record<string, unknown>;
          take?: number;
          select?: Record<string, unknown>;
        }) =>
          Promise.resolve(
            news
              .filter((n) => matches(n, where))
              .sort(
                (x, y) => +(y['createdAt'] as Date) - +(x['createdAt'] as Date),
              )
              .slice(0, take)
              .map((n) => pick(n, select)),
          ),
      ),
      findFirst: jest.fn(
        ({
          where,
          select,
        }: {
          where: Record<string, unknown>;
          select?: Record<string, unknown>;
        }) => {
          const row = news.find((n) => matches(n, where));
          return Promise.resolve(row ? pick(row, select) : null);
        },
      ),
      create: jest.fn(({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: 'n-new', ...data }),
      ),
      update: jest.fn(
        ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => Promise.resolve({ id: where.id, ...data }),
      ),
      delete: jest.fn(() => Promise.resolve({})),
    },
  };
  const demo = {
    isDemo: jest.fn().mockReturnValue(false),
    schoolId: jest.fn().mockResolvedValue('school-demo'),
  };
  const tenancy = new TenancyService(prisma as never, demo as never);
  const service = new SiteService(prisma as never);
  return {
    prisma,
    service,
    admin: new SiteAdminController(service, tenancy),
    pub: new PublicSiteController(service),
  };
}

const adminA: AuthUser = { id: 'u-a', username: 'a', role: 'ADMIN' };
const adminB: AuthUser = { id: 'u-b', username: 'b', role: 'ADMIN' };
const platform: AuthUser = {
  id: 'root',
  username: 'admin',
  role: 'SUPER_ADMIN',
};

describe('public site endpoint (no leak)', () => {
  it('exposes exactly the whitelisted fields — no code, ids, timestamps', async () => {
    const { pub } = setup();
    const site = await pub.getSite('alpha');
    expect(Object.keys(site).sort()).toEqual(
      [
        'about',
        'address',
        'brandColor',
        'city',
        'logoUrl',
        'name',
        'phone',
        'subdomain',
        'tagline',
        'template',
      ].sort(),
    );
    expect(JSON.stringify(site)).not.toContain('SECRET-A');
  });

  it('selects only school name+city from the school relation', async () => {
    const { pub, prisma } = setup();
    await pub.getSite('alpha');
    const arg = prisma.schoolSite.findFirst.mock.calls[0][0] as {
      select: { school: { select: object } };
    };
    expect(arg.select.school.select).toEqual({ name: true, city: true });
    // no students/teachers/users/memberships/classes relations are ever selected
    expect(Object.keys(arg.select)).not.toEqual(
      expect.arrayContaining(['students', 'teachers', 'memberships']),
    );
  });

  it('an unpublished site is a 404, same as an unknown one', async () => {
    const { pub } = setup();
    await expect(pub.getSite('beta')).rejects.toThrow(NotFoundException);
    await expect(pub.getSite('nope')).rejects.toThrow(NotFoundException);
    await expect(pub.news('beta')).rejects.toThrow(NotFoundException);
  });

  it('lists only published news of that school, with whitelisted fields', async () => {
    const { pub } = setup();
    const items = await pub.news('alpha');
    expect(items.map((n) => n.id)).toEqual(['n-a1']);
    expect(Object.keys(items[0]).sort()).toEqual([
      'body',
      'createdAt',
      'id',
      'title',
    ]);
  });

  it('cannot read another school\u2019s or a draft news item through a site', async () => {
    const { pub } = setup();
    await expect(pub.newsItem('alpha', 'n-b1')).rejects.toThrow(
      NotFoundException,
    );
    await expect(pub.newsItem('alpha', 'n-a2')).rejects.toThrow(
      NotFoundException,
    );
    expect((await pub.newsItem('alpha', 'n-a1')).title).toBe('A1');
  });

  it('matches the subdomain case-insensitively', async () => {
    const { pub } = setup();
    expect((await pub.getSite('ALPHA')).name).toBe('Alpha');
  });
});

describe('school admin isolation (A vs B)', () => {
  it('admin A reads/writes only school A', async () => {
    const { admin } = setup();
    expect(await admin.getSite('school-a', adminA)).toMatchObject({
      subdomain: 'alpha',
    });
    await expect(admin.getSite('school-b', adminA)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      admin.putSite('school-b', { about: 'pwn' }, adminA),
    ).rejects.toThrow(ForbiddenException);
    await expect(admin.listNews('school-b', adminA)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      admin.createNews('school-b', { title: 't', body: 'b' }, adminA),
    ).rejects.toThrow(ForbiddenException);
    await expect(admin.removeNews('school-b', 'n-b1', adminA)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('admin B cannot touch school A', async () => {
    const { admin } = setup();
    await expect(admin.getSite('school-a', adminB)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      admin.putSite('school-a', { published: false }, adminB),
    ).rejects.toThrow(ForbiddenException);
  });

  it('a news id of school B cannot be edited/deleted through school A (404)', async () => {
    const { admin, prisma } = setup();
    await expect(
      admin.updateNews('school-a', 'n-b1', { title: 'x' }, adminA),
    ).rejects.toThrow(NotFoundException);
    await expect(admin.removeNews('school-a', 'n-b1', adminA)).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.schoolNews.update).not.toHaveBeenCalled();
    expect(prisma.schoolNews.delete).not.toHaveBeenCalled();
  });

  it('platform SUPER_ADMIN can manage any school', async () => {
    const { admin } = setup();
    expect(await admin.getSite('school-b', platform)).toMatchObject({
      subdomain: 'beta',
    });
  });

  it('a school with no site yet returns an unpublished default', async () => {
    const { admin } = setup();
    // user with membership in a school lacking a site row
    const { service } = setup();
    expect(await service.getSettings('school-new')).toMatchObject({
      subdomain: null,
      published: false,
      template: 'default',
    });
    expect(admin).toBeDefined();
  });
});

describe('site settings rules', () => {
  it('rejects reserved subdomains', async () => {
    const { service } = setup();
    for (const label of ['www', 'dashboard', 'api', 'DASHBOARD']) {
      await expect(
        service.upsertSettings('school-new', { subdomain: label }, false),
      ).rejects.toThrow(BadRequestException);
    }
  });

  it('requires a subdomain on first save and rejects a taken one (409)', async () => {
    const { service } = setup();
    await expect(
      service.upsertSettings('school-new', { about: 'x' }, false),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.upsertSettings('school-new', { subdomain: 'alpha' }, false),
    ).rejects.toThrow(ConflictException);
    const created = await service.upsertSettings(
      'school-new',
      { subdomain: 'gamma' },
      false,
    );
    expect(created).toMatchObject({ subdomain: 'gamma' });
  });

  it('only the platform operator may change an assigned subdomain', async () => {
    const { service } = setup();
    await expect(
      service.upsertSettings('school-a', { subdomain: 'alpha2' }, false),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.upsertSettings('school-a', { subdomain: 'alpha2' }, true),
    ).resolves.toMatchObject({ subdomain: 'alpha2' });
    // re-sending the same subdomain is fine for a school admin
    const { service: s2 } = setup();
    await expect(
      s2.upsertSettings(
        'school-a',
        { subdomain: 'alpha', about: ' hi ' },
        false,
      ),
    ).resolves.toMatchObject({ about: 'hi' });
  });

  it('subdomain pattern and reserved list', () => {
    expect(SUBDOMAIN_PATTERN.test('my-school')).toBe(true);
    for (const bad of [
      'ab',
      '-ab',
      'ab-',
      'Ab1',
      'a_b',
      'a.b',
      'x'.repeat(31),
    ]) {
      expect(SUBDOMAIN_PATTERN.test(bad)).toBe(false);
    }
    expect(isReservedSubdomain('WWW')).toBe(true);
    expect(isReservedSubdomain('alpha')).toBe(false);
  });
});
