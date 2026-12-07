import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { DataService } from './data.service';
import type { DataQuery } from './data.types';

@Controller('data')
@UseGuards(OptionalJwtAuthGuard)
export class DataController {
  constructor(private readonly data: DataService) {}

  @Post('query')
  query(@Body() body: DataQuery, @Req() request: AuthenticatedRequest) {
    return this.data.execute(body, request.user);
  }
}
