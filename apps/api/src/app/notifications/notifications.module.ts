import { Module, OnModuleInit } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { JobsModule } from '../jobs/jobs.module';
import { JobsService } from '../jobs/jobs.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { SmsModule } from './sms.module';

@Module({
  imports: [AuthModule, JobsModule, SmsModule],
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule implements OnModuleInit {
  constructor(
    private readonly jobs: JobsService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.jobs.register({
      name: 'notifications.sms-delivery',
      cron: '0 * * * * *',
      scope: 'school',
      description: 'ارسال صف پیامک از طریق ایران‌پیامک',
      handler: () => this.notifications.deliverSms(),
    });
    this.jobs.register({
      name: 'notifications.prune',
      cron: '0 30 3 * * *',
      scope: 'school',
      description: 'حذف اعلان‌های خوانده‌شده قدیمی‌تر از ۹۰ روز',
      handler: async () => `${await this.notifications.prune()} اعلان حذف شد`,
    });
  }
}
