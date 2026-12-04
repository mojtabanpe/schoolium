import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Role, SchoolRole } from '../../generated/prisma/client';
import type { AuthUser } from '../auth/auth.decorators';
import { DemoService } from '../demo/demo.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * School scope for list queries:
 * - `undefined` → unrestricted (platform SUPER_ADMIN only),
 * - `string[]`  → only these schools (possibly empty → matches nothing).
 */
export type SchoolScope = string[] | undefined;

const NOT_MEMBER = 'شما عضو این مدرسه نیستید';
const NOT_FOUND = 'موردی یافت نشد';

/**
 * Multi-tenancy enforcement, resolved server-side per request from
 * SchoolMembership (no membership claims in the JWT, so revoking a membership
 * takes effect immediately).
 *
 * Rules:
 * - SUPER_ADMIN is the platform operator: cross-school, not membership-bound.
 * - The fixed demo user stays pinned to the demo school (DemoService) and is
 *   additionally read-only via the global DemoReadOnlyGuard.
 * - Every other user may only read/write schools they are a member of. A
 *   client-supplied schoolId is never trusted: on reads it must be one of the
 *   user's memberships (403 otherwise); on writes the target school is always
 *   checked against the membership table.
 */
@Injectable()
export class TenancyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly demo: DemoService,
  ) {}

  isPlatform(user?: AuthUser | null): boolean {
    return !!user && user.role === Role.SUPER_ADMIN;
  }

  async memberSchoolIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.schoolMembership.findMany({
      where: { userId },
      select: { schoolId: true },
    });
    return rows.map((row) => row.schoolId);
  }

  /** Scope for list endpoints. See the class doc for the trust rules. */
  async readScope(
    user: AuthUser | undefined,
    requested?: string,
  ): Promise<SchoolScope> {
    if (this.isPlatform(user)) {
      return requested ? [requested] : undefined;
    }
    if (!user) throw new ForbiddenException(NOT_MEMBER);
    if (this.demo.isDemo(user)) {
      // Demo always sees exactly the demo school, whatever was requested.
      return [await this.demo.schoolId()];
    }
    const ids = await this.memberSchoolIds(user.id);
    if (requested) {
      if (!ids.includes(requested)) throw new ForbiddenException(NOT_MEMBER);
      return [requested];
    }
    return ids;
  }

  /**
   * Single-record reads: rows outside the user's schools are hidden with 404
   * (no existence leak), mirroring the previous demo-only behaviour.
   */
  async assertRead(
    user: AuthUser | undefined,
    schoolId: string | null | undefined,
  ): Promise<void> {
    if (this.isPlatform(user)) return;
    if (!user || !schoolId) throw new NotFoundException(NOT_FOUND);
    if (this.demo.isDemo(user)) {
      if (schoolId !== (await this.demo.schoolId())) {
        throw new NotFoundException(NOT_FOUND);
      }
      return;
    }
    const member = await this.prisma.schoolMembership.findUnique({
      where: { userId_schoolId: { userId: user.id, schoolId } },
    });
    if (!member) throw new NotFoundException(NOT_FOUND);
  }

  /** Writes: explicit 403 when the target school is outside the memberships. */
  async assertWrite(
    user: AuthUser | undefined,
    schoolId: string,
  ): Promise<void> {
    if (this.isPlatform(user)) return;
    if (!user) throw new ForbiddenException(NOT_MEMBER);
    const member = await this.prisma.schoolMembership.findUnique({
      where: { userId_schoolId: { userId: user.id, schoolId } },
    });
    if (!member) throw new ForbiddenException(NOT_MEMBER);
  }

  /** School-level administration: platform operator or a member with schoolRole ADMIN. */
  async assertSchoolAdmin(
    user: AuthUser | undefined,
    schoolId: string,
  ): Promise<void> {
    if (this.isPlatform(user)) return;
    if (!user) throw new ForbiddenException(NOT_MEMBER);
    const member = await this.prisma.schoolMembership.findUnique({
      where: { userId_schoolId: { userId: user.id, schoolId } },
    });
    if (!member || member.schoolRole !== SchoolRole.ADMIN) {
      throw new ForbiddenException(NOT_MEMBER);
    }
  }
}
