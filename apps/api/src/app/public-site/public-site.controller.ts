import { Controller, Get, Param, Req } from '@nestjs/common';
import type { Request } from 'express';
import { PublicSiteService } from './public-site.service';

@Controller('public')
export class PublicSiteController {
  constructor(private readonly publicSite: PublicSiteService) {}

  /** Resolves the school from the incoming Host (or X-School-Subdomain in dev). */
  @Get('site-context')
  siteContext(@Req() req: Request) {
    return this.publicSite.resolveFromRequest(req);
  }

  @Get('sites/:subdomain')
  siteBySubdomain(@Param('subdomain') subdomain: string) {
    return this.publicSite.resolveBySubdomain(subdomain.trim().toLowerCase());
  }
}
