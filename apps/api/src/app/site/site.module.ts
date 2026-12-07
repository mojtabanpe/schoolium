import { Module } from '@nestjs/common';
import { PublicSiteController, SiteAdminController } from './site.controller';
import { SiteService } from './site.service';

@Module({
  controllers: [PublicSiteController, SiteAdminController],
  providers: [SiteService],
})
export class SiteModule {}
