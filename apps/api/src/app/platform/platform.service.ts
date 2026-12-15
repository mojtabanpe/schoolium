import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  PlatformOverview,
  PlatformSchoolRow,
  RoleCounts,
  TRACKED_ROLES,
  TrackedRole,
} from './platform.types';

export interface OverviewSchoolInput {
  id: string;
  name: string;
  subdomain: string;
  city: string | null;
  isDemo: boolean;
  published: boolean;
  trialEndsAt: Date | null;
  createdAt: Date;
  memberships: Array<{
    schoolRole: string;
    user: {
      lastLoginAt: Date | null;
    };
  }>;
}

export interface OverviewUserInput {
  role: string;
  isDemo: boolean;
  memberships: Array<{
    school: {
      isDemo: boolean;
    };
  }>;
}

export interface OverviewSiteRequestCounts {
  total: number;
  newCount: number;
  last7Days: number;
}

export function emptyRoleCounts(): RoleCounts {
  return {
    STUDENT: 0,
    PARENT: 0,
    TEACHER: 0,
    STAFF: 0,
    ADMIN: 0,
  };
}

function isTrackedRole(role: string): role is TrackedRole {
  return (TRACKED_ROLES as readonly string[]).includes(role);
}

/**
 * Pure aggregation function for `GET /api/platform/overview`.
 * Separates demo schools and demo users (`user.isDemo === true` or member of any
 * demo school) from real production schools/users.
 */
export function computePlatformOverview(
  input: {
    schools: OverviewSchoolInput[];
    users: OverviewUserInput[];
    siteRequests: OverviewSiteRequestCounts;
  },
  now: Date = new Date(),
): PlatformOverview {
  let realSchools = 0;
  let demoSchools = 0;
  let publishedSchools = 0;
  let unpublishedSchools = 0;

  const schoolRows: PlatformSchoolRow[] = input.schools.map((school) => {
    if (school.isDemo) {
      demoSchools += 1;
    } else {
      realSchools += 1;
    }

    if (school.published) {
      publishedSchools += 1;
    } else {
      unpublishedSchools += 1;
    }

    const membersByRole = emptyRoleCounts();
    let membersTotal = 0;
    let maxLoginMs: number | null = null;

    for (const m of school.memberships) {
      if (isTrackedRole(m.schoolRole)) {
        membersByRole[m.schoolRole] += 1;
        membersTotal += 1;
      }
      if (m.user.lastLoginAt) {
        const ms = m.user.lastLoginAt.getTime();
        if (maxLoginMs === null || ms > maxLoginMs) {
          maxLoginMs = ms;
        }
      }
    }

    return {
      id: school.id,
      name: school.name,
      subdomain: school.subdomain,
      city: school.city,
      isDemo: school.isDemo,
      published: school.published,
      trialEndsAt: school.trialEndsAt ? school.trialEndsAt.toISOString() : null,
      createdAt: school.createdAt.toISOString(),
      membersTotal,
      membersByRole,
      lastLoginAt:
        maxLoginMs !== null ? new Date(maxLoginMs).toISOString() : null,
    };
  });

  const byRole = emptyRoleCounts();
  const realByRole = emptyRoleCounts();
  const demoByRole = emptyRoleCounts();
  let realTotal = 0;
  let demoTotal = 0;

  for (const user of input.users) {
    if (!isTrackedRole(user.role)) {
      continue;
    }
    const isDemoUser =
      user.isDemo || user.memberships.some((m) => m.school.isDemo);

    byRole[user.role] += 1;
    if (isDemoUser) {
      demoByRole[user.role] += 1;
      demoTotal += 1;
    } else {
      realByRole[user.role] += 1;
      realTotal += 1;
    }
  }

  return {
    generatedAt: now.toISOString(),
    schools: {
      total: input.schools.length,
      real: realSchools,
      demo: demoSchools,
      published: publishedSchools,
      unpublished: unpublishedSchools,
    },
    users: {
      total: realTotal + demoTotal,
      realTotal,
      demoTotal,
      byRole,
      realByRole,
      demoByRole,
    },
    siteRequests: {
      total: input.siteRequests.total,
      newCount: input.siteRequests.newCount,
      last7Days: input.siteRequests.last7Days,
    },
    schoolRows,
  };
}

@Injectable()
export class PlatformService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview(now: Date = new Date()): Promise<PlatformOverview> {
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const [schools, users, reqTotal, reqNew, reqLast7Days] = await Promise.all([
      this.prisma.school.findMany({
        orderBy: [{ isDemo: 'asc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          name: true,
          subdomain: true,
          city: true,
          isDemo: true,
          published: true,
          trialEndsAt: true,
          createdAt: true,
          memberships: {
            select: {
              schoolRole: true,
              user: {
                select: {
                  lastLoginAt: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.user.findMany({
        select: {
          role: true,
          isDemo: true,
          memberships: {
            select: {
              school: {
                select: {
                  isDemo: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.siteRequest.count(),
      this.prisma.siteRequest.count({ where: { status: 'NEW' } }),
      this.prisma.siteRequest.count({
        where: { createdAt: { gte: sevenDaysAgo } },
      }),
    ]);

    return computePlatformOverview(
      {
        schools,
        users,
        siteRequests: {
          total: reqTotal,
          newCount: reqNew,
          last7Days: reqLast7Days,
        },
      },
      now,
    );
  }
}
