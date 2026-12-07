import type { Role } from '../../generated/prisma/enums';

export interface AccessTokenPayload {
  sub: string;
  username: string;
  role: Role;
  permissions: string[];
  tokenVersion: number;
  schoolId?: string | null;
  isDemo?: boolean;
  type: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  sid: string;
  tokenVersion: number;
  type: 'refresh';
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  username: string;
  fullName: string;
  role: Role;
  permissions: string[];
  schoolId?: string | null;
  isDemo?: boolean;
}

export interface AuthenticatedRequest {
  user?: AuthenticatedUser;
  headers?: Record<string, string | string[] | undefined>;
}
