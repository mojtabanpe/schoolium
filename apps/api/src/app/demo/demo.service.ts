import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthUser } from '../auth/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Demo identity layer: the fixed demo user reads exactly one school,
 * DEMO_SCHOOL_CODE (default SCH-001). Writes are rejected globally by
 * DemoReadOnlyGuard; school scoping is applied by TenancyService, which
 * delegates the demo pin to this service.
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
}
