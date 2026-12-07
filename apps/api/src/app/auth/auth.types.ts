import type { Role } from '../../generated/prisma/enums';

export interface AccessTokenPayload {
  sub: string;
  username: string;
  role: Role;
  permissions: string[];
  tokenVersion: number;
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
  isDemo?: boolean;
}

export interface AuthenticatedRequest {
  user?: AuthenticatedUser;
}
