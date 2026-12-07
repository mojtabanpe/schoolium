import { Module, OnModuleInit } from '@nestjs/common';
import { JobsModule } from '../jobs/jobs.module';
import { JobsService } from '../jobs/jobs.service';
import { SiteContentService } from './site-content.service';

/**
 * Public-site content that needs server-side upkeep. The rows themselves are written
 * and read through the data gateway like every other site table (`site_honors`,
 * `facilities`); what lives here is the housekeeping the gateway cannot do.
 */
@Module({
  imports: [JobsModule],
  providers: [SiteContentService],
  exports: [SiteContentService],
})
export class SiteContentModule implements OnModuleInit {
  constructor(
    private readonly jobs: JobsService,
    private readonly site: SiteContentService,
  ) {}

  onModuleInit() {
    this.jobs.register({
      name: 'site.occasion-cleanup',
      cron: '0 30 1 * * *',
      scope: 'school',
      description: 'حذف خودکار مناسبت‌های گذشتهٔ تایم‌لاین سایت',
      handler: () => this.site.pruneOccasions(),
    });
  }
}
