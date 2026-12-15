export const TRACKED_ROLES = [
  'STUDENT',
  'PARENT',
  'TEACHER',
  'STAFF',
  'ADMIN',
] as const;

export type TrackedRole = (typeof TRACKED_ROLES)[number];

export type RoleCounts = Record<TrackedRole, number>;

export interface PlatformSchoolRow {
  id: string;
  name: string;
  subdomain: string;
  city: string | null;
  isDemo: boolean;
  published: boolean;
  trialEndsAt: string | null;
  createdAt: string;
  membersTotal: number;
  membersByRole: RoleCounts;
  lastLoginAt: string | null;
}

export interface PlatformOverview {
  generatedAt: string;
  schools: {
    total: number;
    real: number;
    demo: number;
    published: number;
    unpublished: number;
  };
  users: {
    total: number;
    realTotal: number;
    demoTotal: number;
    byRole: RoleCounts;
    realByRole: RoleCounts;
    demoByRole: RoleCounts;
  };
  siteRequests: {
    total: number;
    newCount: number;
    last7Days: number;
  };
  schoolRows: PlatformSchoolRow[];
}
