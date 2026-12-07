import { Controller, Get, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Role } from '../../generated/prisma/enums';
import { Permissions, Roles } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard, RolesGuard } from '../auth/roles.guard';
import { AnalyticsService } from './analytics.service';

/** Read-only management analytics (phase 4). Everything here is staff-only. */
@Controller('analytics')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Permissions('view_reports')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  @Get('subject-difficulty')
  subjectDifficulty() { return this.analytics.subjectDifficulty(); }

  @Get('comparison')
  comparison(@Query('month') month: string | undefined, @Req() request: AuthenticatedRequest) {
    return this.analytics.comparison(this.user(request), month);
  }

  @Get('teachers')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  teacherPerformance() { return this.analytics.teacherPerformance(); }

  /** A whole-school risk profile of every student — management only, not every
   * teacher who happens to hold `view_reports`. */
  @Get('risk')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  risk() { return this.analytics.riskList(); }

  /** The nightly job does this on its own; the endpoint is for looking now. */
  @Post('risk/recompute')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  recompute() { return this.analytics.computeRisk(); }
}
