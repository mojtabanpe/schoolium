import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthUser } from '../auth/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Demo-only access layer (deliberately small — not the full multi-tenancy work):
 * the fixed demo user reads exactly one school, DEMO_SCHOOL_CODE (default SCH-001).
 * Writes are rejected globally by DemoReadOnlyGuard.
 */
@Injectable()
export class DemoService {
  private schoolIdPromise: Promise<string> | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  get demoUsername(): string {
    return this.config.get<string>('DEMO_USERNAME') ?? 'demo';
  }

  isDemo(user?: AuthUser | null): boolean {
    return !!user && user.username === this.demoUsername;
  }

  /** Id of the demo school; cached after the first successful lookup. */
  schoolId(): Promise<string> {
    if (!this.schoolIdPromise) {
      const code = this.config.get<string>('DEMO_SCHOOL_CODE') ?? 'SCH-001';
      this.schoolIdPromise = this.prisma.school
        .findUnique({ where: { code } })
        .then((school) => {
          if (!school) {
            this.schoolIdPromise = null;
            throw new NotFoundException('مدرسهٔ دمو یافت نشد');
          }
          return school.id;
        })
        .catch((error) => {
          this.schoolIdPromise = null;
          throw error;
        });
    }
    return this.schoolIdPromise;
  }

  /** List queries: the demo user always sees the demo school, whatever was requested. */
  async scopedSchoolId(
    user: AuthUser | undefined,
    requested?: string,
  ): Promise<string | undefined> {
    return this.isDemo(user) ? this.schoolId() : requested;
  }

  /** Single-record reads: rows outside the demo school are hidden (404, no existence leak). */
  async assertReadAccess(
    user: AuthUser | undefined,
    schoolId?: string | null,
  ): Promise<void> {
    if (this.isDemo(user) && schoolId !== (await this.schoolId())) {
      throw new NotFoundException('موردی یافت نشد');
    }
  }
}
