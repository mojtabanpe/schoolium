import { SetMetadata } from '@nestjs/common';
import type { Role } from '../../generated/prisma/enums';

export const ROLES_KEY = 'auth:roles';
export const PERMISSIONS_KEY = 'auth:permissions';
export const CONFIDENTIAL_KEY = 'auth:confidential';

export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
export const Permissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

/**
 * Marks an endpoint whose data management is not entitled to see — counselling.
 * Paired with `ConfidentialGuard`, which lets through only the roles named here plus
 * holders of the listed permission, and gives a SUPER_ADMIN **no** bypass. Every other
 * guard in this file treats SUPER_ADMIN as allowed; this one must not, or "hidden from
 * management" is untrue for the one account that matters most.
 */
export const Confidential = (options: { permission: string; roles: Role[] }) =>
  SetMetadata(CONFIDENTIAL_KEY, options);
