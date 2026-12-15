import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { Role } from '../../generated/prisma/enums';
import { AuthService } from '../auth/auth.service';
import type { AccessTokenPayload, AuthenticatedUser } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { JwtStrategy } from '../auth/jwt.strategy';
import { RolesGuard } from '../auth/roles.guard';
import { PrismaService } from '../prisma/prisma.service';
import { PlatformController } from './platform.controller';
import {
  computePlatformOverview,
  OverviewSchoolInput,
  OverviewUserInput,
  PlatformService,
} from './platform.service';

const TEST_SECRET = 'platform-test-jwt-secret-0123456789';

describe('computePlatformOverview (unit)', () => {
  it('separates real vs demo schools and users, computes role counts and max lastLoginAt', () => {
    const now = new Date('2026-12-09T12:00:00.000Z');
    const schools: OverviewSchoolInput[] = [
      {
        id: 'school-real-1',
        name: 'دبیرستان علامه',
        subdomain: 'allameh',
        city: 'تهران',
        isDemo: false,
        published: true,
        trialEndsAt: null,
        createdAt: new Date('2026-11-01T08:00:00.000Z'),
        memberships: [
          {
            schoolRole: 'ADMIN',
            user: { lastLoginAt: new Date('2026-12-08T10:00:00.000Z') },
          },
          {
            schoolRole: 'TEACHER',
            user: { lastLoginAt: new Date('2026-12-09T09:30:00.000Z') },
          },
          {
            schoolRole: 'STUDENT',
            user: { lastLoginAt: null },
          },
          {
            schoolRole: 'STUDENT',
            user: { lastLoginAt: new Date('2026-12-07T07:00:00.000Z') },
          },
        ],
      },
      {
        id: 'school-real-2',
        name: 'هنرستان فردوسی',
        subdomain: 'ferdowsi',
        city: 'مشهد',
        isDemo: false,
        published: false,
        trialEndsAt: new Date('2026-03-01T00:00:00.000Z'),
        createdAt: new Date('2026-12-01T08:00:00.000Z'),
        memberships: [
          {
            schoolRole: 'STAFF',
            user: { lastLoginAt: null },
          },
        ],
      },
      {
        id: 'school-demo-1',
        name: 'مدرسه نمونه اسکولیوم',
        subdomain: 'demo',
        city: 'تهران',
        isDemo: true,
        published: true,
        trialEndsAt: null,
        createdAt: new Date('2026-10-01T08:00:00.000Z'),
        memberships: [
          {
            schoolRole: 'ADMIN',
            user: { lastLoginAt: new Date('2026-12-09T11:00:00.000Z') },
          },
          {
            schoolRole: 'PARENT',
            user: { lastLoginAt: new Date('2026-12-05T11:00:00.000Z') },
          },
        ],
      },
    ];

    const users: OverviewUserInput[] = [
      // Super admin is excluded from school-role buckets
      { role: 'SUPER_ADMIN', isDemo: false, memberships: [] },
      // Real users
      {
        role: 'ADMIN',
        isDemo: false,
        memberships: [{ school: { isDemo: false } }],
      },
      {
        role: 'TEACHER',
        isDemo: false,
        memberships: [{ school: { isDemo: false } }],
      },
      {
        role: 'STUDENT',
        isDemo: false,
        memberships: [{ school: { isDemo: false } }],
      },
      {
        role: 'STUDENT',
        isDemo: false,
        memberships: [{ school: { isDemo: false } }],
      },
      {
        role: 'STAFF',
        isDemo: false,
        memberships: [{ school: { isDemo: false } }],
      },
      // Demo user via explicit isDemo flag
      { role: 'ADMIN', isDemo: true, memberships: [] },
      // Demo user via membership in a demo school (even if user.isDemo is false)
      {
        role: 'PARENT',
        isDemo: false,
        memberships: [{ school: { isDemo: true } }],
      },
    ];

    const result = computePlatformOverview(
      {
        schools,
        users,
        siteRequests: { total: 14, newCount: 5, last7Days: 3 },
      },
      now,
    );

    expect(result.generatedAt).toBe('2026-12-09T12:00:00.000Z');
    expect(result.schools).toEqual({
      total: 3,
      real: 2,
      demo: 1,
      published: 2,
      unpublished: 1,
    });
    expect(result.users).toEqual({
      total: 7,
      realTotal: 5,
      demoTotal: 2,
      byRole: { STUDENT: 2, PARENT: 1, TEACHER: 1, STAFF: 1, ADMIN: 2 },
      realByRole: { STUDENT: 2, PARENT: 0, TEACHER: 1, STAFF: 1, ADMIN: 1 },
      demoByRole: { STUDENT: 0, PARENT: 1, TEACHER: 0, STAFF: 0, ADMIN: 1 },
    });
    expect(result.siteRequests).toEqual({
      total: 14,
      newCount: 5,
      last7Days: 3,
    });

    expect(result.schoolRows).toHaveLength(3);
    expect(result.schoolRows[0]).toMatchObject({
      id: 'school-real-1',
      name: 'دبیرستان علامه',
      subdomain: 'allameh',
      city: 'تهران',
      isDemo: false,
      published: true,
      membersTotal: 4,
      membersByRole: { STUDENT: 2, PARENT: 0, TEACHER: 1, STAFF: 0, ADMIN: 1 },
      lastLoginAt: '2026-12-09T09:30:00.000Z',
    });
    expect(result.schoolRows[1].trialEndsAt).toBe('2026-03-01T00:00:00.000Z');
    expect(result.schoolRows[1].lastLoginAt).toBeNull();
    expect(result.schoolRows[2].isDemo).toBe(true);
  });

  it('returns zeroed counts on an empty database', () => {
    const result = computePlatformOverview({
      schools: [],
      users: [],
      siteRequests: { total: 0, newCount: 0, last7Days: 0 },
    });

    expect(result.schools).toEqual({
      total: 0,
      real: 0,
      demo: 0,
      published: 0,
      unpublished: 0,
    });
    expect(result.users.total).toBe(0);
    expect(result.users.realTotal).toBe(0);
    expect(result.users.demoTotal).toBe(0);
    expect(result.schoolRows).toEqual([]);
  });
});

describe('GET /api/platform/overview (access control & contract)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let baseUrl: string;

  const usersById = new Map<string, AuthenticatedUser>();

  function registerUser(id: string, role: Role, isDemo = false): string {
    usersById.set(id, {
      id,
      email: `${id}@schoolium.ir`,
      username: id,
      fullName: id,
      role,
      permissions: [],
      isDemo,
    });
    const payload: AccessTokenPayload = {
      sub: id,
      username: id,
      role,
      permissions: [],
      tokenVersion: 1,
      isDemo,
      type: 'access',
    };
    return jwt.sign(payload);
  }

  beforeAll(async () => {
    const prismaMock = {
      school: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 's-1',
            name: 'مدرسه نمونه اسکولیوم',
            subdomain: 'demo',
            city: 'تهران',
            isDemo: true,
            published: true,
            trialEndsAt: null,
            createdAt: new Date('2026-11-10T00:00:00.000Z'),
            memberships: [
              {
                schoolRole: 'STUDENT',
                user: { lastLoginAt: new Date('2026-12-08T12:00:00.000Z') },
              },
            ],
          },
        ]),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([
          {
            role: 'STUDENT',
            isDemo: true,
            memberships: [{ school: { isDemo: true } }],
          },
        ]),
      },
      siteRequest: {
        count: jest
          .fn()
          .mockResolvedValueOnce(6)
          .mockResolvedValueOnce(2)
          .mockResolvedValueOnce(1),
      },
    };

    const authServiceMock = {
      validateAccessUser: jest.fn(async (payload: AccessTokenPayload) => {
        return usersById.get(payload.sub) ?? null;
      }),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        PassportModule.register({ defaultStrategy: 'jwt' }),
        JwtModule.register({
          secret: TEST_SECRET,
          signOptions: { expiresIn: '1h' },
        }),
      ],
      controllers: [PlatformController],
      providers: [
        PlatformService,
        JwtStrategy,
        JwtAuthGuard,
        RolesGuard,
        {
          provide: ConfigService,
          useValue: {
            getOrThrow: (key: string) =>
              key === 'JWT_ACCESS_SECRET' ? TEST_SECRET : '',
          },
        },
        { provide: AuthService, useValue: authServiceMock },
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.listen(0, '127.0.0.1');
    jwt = moduleRef.get(JwtService);
    const addr = app.getHttpServer().address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('returns 401 without a token', async () => {
    const res = await fetch(`${baseUrl}/api/platform/overview`);
    expect(res.status).toBe(401);
  });

  it.each([
    ['admin-user', Role.ADMIN, false],
    ['teacher-user', Role.TEACHER, false],
    ['student-user', Role.STUDENT, false],
    ['parent-user', Role.PARENT, false],
    ['demo-admin', Role.ADMIN, true],
    ['demo-super', Role.SUPER_ADMIN, true],
  ])('returns 403 for %s (role=%s, isDemo=%s)', async (id, role, isDemo) => {
    const token = registerUser(id, role, isDemo);
    const res = await fetch(`${baseUrl}/api/platform/overview`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(403);
  });

  it('returns 200 with overview payload for non-demo SUPER_ADMIN', async () => {
    const token = registerUser('super-admin', Role.SUPER_ADMIN, false);
    const res = await fetch(`${baseUrl}/api/platform/overview`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      schools: { total: 1, real: 0, demo: 1, published: 1, unpublished: 0 },
      users: {
        total: 1,
        realTotal: 0,
        demoTotal: 1,
        demoByRole: { STUDENT: 1, PARENT: 0, TEACHER: 0, STAFF: 0, ADMIN: 0 },
      },
      siteRequests: { total: 6, newCount: 2, last7Days: 1 },
    });
    expect(body.schoolRows).toHaveLength(1);
    expect(body.schoolRows[0].subdomain).toBe('demo');
  });
});
