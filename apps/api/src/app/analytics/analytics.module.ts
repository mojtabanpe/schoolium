import { Module, OnModuleInit } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { JobsModule } from '../jobs/jobs.module';
import { JobsService } from '../jobs/jobs.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

@Module({
  imports: [AuthModule, NotificationsModule, JobsModule],
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
})
export class AnalyticsModule implements OnModuleInit {
  constructor(
    private readonly jobs: JobsService,
    private readonly analytics: AnalyticsService,
  ) {}

  onModuleInit() {
    this.jobs.register({
      name: 'analytics.risk-scoring',
      cron: '0 30 2 * * *',
      scope: 'school',
      description: 'محاسبه نمره ریسک دانش‌آموزان و هشدار موارد پرخطر تازه',
      handler: async () => {
        const { scored, alerted, high } = await this.analytics.computeRisk();
        return `${scored} دانش‌آموز بررسی شد، ${high} پرخطر، ${alerted} هشدار تازه`;
      },
    });
  }
}
