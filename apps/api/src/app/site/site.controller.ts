import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Role } from '../../generated/prisma/client';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
import { TenancyService } from '../tenancy/tenancy.service';
import { CreateNewsDto, UpdateNewsDto, UpsertSiteDto } from './dto/site.dto';
import { SiteService } from './site.service';

/**
 * Public site API: unauthenticated, GET-only, whitelisted fields of published
 * sites. Nothing here touches users, students, teachers or grades.
 */
@Controller('public/sites')
export class PublicSiteController {
  constructor(private readonly site: SiteService) {}

  @Get(':subdomain')
  getSite(@Param('subdomain') subdomain: string) {
    return this.site.findPublic(subdomain);
  }

  @Get(':subdomain/news')
  news(
    @Param('subdomain') subdomain: string,
    @Query('limit', new ParseIntPipe({ optional: true })) limit?: number,
  ) {
    return this.site.listPublicNews(subdomain, limit);
  }

  @Get(':subdomain/news/:id')
  newsItem(@Param('subdomain') subdomain: string, @Param('id') id: string) {
    return this.site.findPublicNews(subdomain, id);
  }
}

/** School-admin API. Every route re-checks the caller's own school (membership). */
@Controller('schools/:schoolId')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
export class SiteAdminController {
  constructor(
    private readonly site: SiteService,
    private readonly tenancy: TenancyService,
  ) {}

  @Get('site')
  async getSite(
    @Param('schoolId') schoolId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.tenancy.assertSchoolAdmin(user, schoolId);
    return this.site.getSettings(schoolId);
  }

  @Put('site')
  async putSite(
    @Param('schoolId') schoolId: string,
    @Body() dto: UpsertSiteDto,
    @CurrentUser() user: AuthUser,
  ) {
    await this.tenancy.assertSchoolAdmin(user, schoolId);
    return this.site.upsertSettings(
      schoolId,
      dto,
      this.tenancy.isPlatform(user),
    );
  }

  @Get('news')
  async listNews(
    @Param('schoolId') schoolId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.tenancy.assertSchoolAdmin(user, schoolId);
    return this.site.listNews(schoolId);
  }

  @Post('news')
  async createNews(
    @Param('schoolId') schoolId: string,
    @Body() dto: CreateNewsDto,
    @CurrentUser() user: AuthUser,
  ) {
    await this.tenancy.assertSchoolAdmin(user, schoolId);
    return this.site.createNews(schoolId, dto);
  }

  @Patch('news/:id')
  async updateNews(
    @Param('schoolId') schoolId: string,
    @Param('id') id: string,
    @Body() dto: UpdateNewsDto,
    @CurrentUser() user: AuthUser,
  ) {
    await this.tenancy.assertSchoolAdmin(user, schoolId);
    return this.site.updateNews(schoolId, id, dto);
  }

  @Delete('news/:id')
  async removeNews(
    @Param('schoolId') schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.tenancy.assertSchoolAdmin(user, schoolId);
    return this.site.removeNews(schoolId, id);
  }
}
