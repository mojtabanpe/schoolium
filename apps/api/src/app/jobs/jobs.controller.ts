import {
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Role } from '../../generated/prisma/enums';
import { Roles } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { JobsService } from './jobs.service';

/**
 * System infrastructure, not a school-management screen: triggering jobs by hand
 * has side effects across every feature, so this is SUPER_ADMIN only rather than
 * being gated on one of the `manage_*` permissions.
 */
@Controller('jobs')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN)
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  @Get()
  list() {
    return this.jobs.list();
  }

  @Get('runs')
  runs(@Query('name') name?: string, @Query('schoolId') schoolId?: string) {
    return this.jobs.runs(name, schoolId);
  }

  /** Manual trigger, so a job can be verified without waiting for its next slot. */
  @Post(':name/run')
  run(
    @Param('name') name: string,
    @Req() request: AuthenticatedRequest,
    @Query('schoolId') schoolId?: string,
  ) {
    if (!request.user) throw new UnauthorizedException();
    return this.jobs.run(name, request.user.id, schoolId);
  }
}
