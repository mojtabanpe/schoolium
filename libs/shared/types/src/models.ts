/**
 * Shared domain models exchanged between the NestJS API and the Angular applications.
 * These are transport shapes (ISO date strings, string ids) — not Prisma entities.
 */

export interface School {
  readonly id: string;
  name: string;
  code: string;
  city?: string;
  createdAt: string;
}

export interface Teacher {
  readonly id: string;
  schoolId: string;
  fullName: string;
  nationalId?: string;
}

export interface Student {
  readonly id: string;
  schoolId: string;
  fullName: string;
  gradeLevel?: string;
}

export interface SchoolClass {
  readonly id: string;
  schoolId: string;
  name: string;
  subject: string;
  teacherId?: string;
  capacity: number;
  enrolledCount: number;
  /** ISO 8601 start time of the class session. */
  startsAt?: string;
}

export interface Enrollment {
  readonly id: string;
  classId: string;
  studentId: string;
  enrolledAt: string;
}

export interface Grade {
  readonly id: string;
  studentId: string;
  classId: string;
  /** Raw numeric score; format with the presentation layer for Persian digits. */
  score: number;
  weight: number;
  /** Denormalized display names returned by the list endpoint (join on read). */
  studentName?: string;
  className?: string;
}

/** Mirrors the Prisma `Role` enum, shared between the API and the apps. */
export type Role = 'SUPER_ADMIN' | 'ADMIN' | 'TEACHER' | 'STUDENT' | 'PARENT';

export interface AuthUser {
  readonly id: string;
  username: string;
  email: string;
  displayName: string;
  role: Role;
  /** True for the fixed read-only demo user (one-click login via POST /auth/demo). */
  isDemo?: boolean;
}

export interface AuthResult extends AuthUser {
  accessToken: string;
  refreshToken: string;
}

export interface LoginPayload {
  identifier: string;
  password: string;
}

export interface RegisterPayload {
  username: string;
  email: string;
  password: string;
  displayName: string;
  role?: Role;
}

/** Payload for the public "request a site" form. */
export interface SiteRequestInput {
  fullName: string;
  contact: string;
  schoolName?: string;
  plan?: string;
  message?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
}

/** A stored site request (returned to admins). */
export interface SiteRequest extends SiteRequestInput {
  readonly id: string;
  status: string;
  createdAt: string;
}

/** Public website of a school (what the unauthenticated site endpoint returns). */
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
  createdAt: string;
}

/** School-admin view of the site settings (`id`/`subdomain` null until first save). */
export interface SiteSettings {
  id: string | null;
  subdomain: string | null;
  template: string;
  brandColor: string;
  logoUrl: string | null;
  tagline: string | null;
  about: string | null;
  phone: string | null;
  address: string | null;
  published: boolean;
}

export type SiteSettingsInput = Partial<
  Omit<
    SiteSettings,
    'id' | 'logoUrl' | 'tagline' | 'about' | 'phone' | 'address'
  >
> & {
  logoUrl?: string;
  tagline?: string;
  about?: string;
  phone?: string;
  address?: string;
};

export interface SchoolNews {
  readonly id: string;
  title: string;
  body: string;
  published: boolean;
  createdAt: string;
}

export interface SchoolNewsInput {
  title: string;
  body: string;
  published?: boolean;
}
