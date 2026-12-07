import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { TenantService } from '../tenant/tenant.service';
import { DataService } from './data.service';
import type { DataQuery } from './data.types';

@Controller('data')
@UseGuards(OptionalJwtAuthGuard)
export class DataController {
  constructor(
    private readonly data: DataService,
    private readonly tenant: TenantService,
  ) {}

  @Post('query')
  async query(
    @Body() body: DataQuery,
    @Req() request: AuthenticatedRequest & Request,
  ) {
    const schoolId = await this.tenant.resolveForRequest(request.user, request);
    return this.data.execute(body, request.user, schoolId);
  }
}
