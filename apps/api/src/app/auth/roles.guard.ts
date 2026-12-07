import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../../generated/prisma/enums';
import { CONFIDENTIAL_KEY, PERMISSIONS_KEY, ROLES_KEY } from './auth.decorators';
import type { AuthenticatedRequest } from './auth.types';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles?.length) return true;
    const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    return (
      !!user && (user.role === Role.SUPER_ADMIN || roles.includes(user.role))
    );
  }
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required?.length) return true;
    const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    return (
      !!user &&
      (user.role === Role.SUPER_ADMIN ||
        required.every((key) => user.permissions.includes(key)))
    );
  }
}

/**
 * The one guard with no super-admin bypass (P3-2). A counselling conversation is
 * confidential from management, and an account being the most privileged one in the
 * school does not make it a participant. Access is either "you hold the counselling
 * permission" or "you are the kind of person a counsellor talks to"; the service then
 * narrows it further to the actual participants of the row.
 */
@Injectable()
export class ConfidentialGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.getAllAndOverride<{ permission: string; roles: Role[] }>(
      CONFIDENTIAL_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!options) return true;
    const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (!user) return false;
    return user.permissions.includes(options.permission) || options.roles.includes(user.role);
  }
}
