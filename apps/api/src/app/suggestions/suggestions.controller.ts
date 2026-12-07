import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Role, SuggestionStatus } from '../../generated/prisma/enums';
import { Roles } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { HandleSuggestionDto, SuggestionDto } from './suggestions.dto';
import { SuggestionsService } from './suggestions.service';

@Controller('suggestions')
@UseGuards(JwtAuthGuard)
export class SuggestionsController {
  constructor(private readonly suggestions: SuggestionsService) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  /** Anyone signed in may submit; the service decides what the list shows back. */
  @Post()
  create(@Body() body: SuggestionDto, @Req() request: AuthenticatedRequest) {
    return this.suggestions.create(body, this.user(request));
  }

  @Get()
  list(@Query('status') status: string | undefined, @Req() request: AuthenticatedRequest) {
    return this.suggestions.list(
      { status: status && status in SuggestionStatus ? (status as SuggestionStatus) : undefined },
      this.user(request),
    );
  }

  @Get('recipients')
  recipients(@Req() request: AuthenticatedRequest) { return this.suggestions.recipients(this.user(request)); }

  @Post(':id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest) {
    return this.suggestions.approve(id, this.user(request));
  }

  @Get('stats')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  stats() { return this.suggestions.stats(); }

  @Patch(':id')
  handle(@Param('id', ParseUUIDPipe) id: string, @Body() body: HandleSuggestionDto, @Req() request: AuthenticatedRequest) {
    return this.suggestions.handle(id, body, this.user(request));
  }
}
