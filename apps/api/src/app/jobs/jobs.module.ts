import { Module, OnModuleInit } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AuthModule } from '../auth/auth.module';
import { JobsController } from './jobs.controller';
import { JobsService } from './jobs.service';

@Module({
  imports: [ScheduleModule.forRoot(), AuthModule],
  controllers: [JobsController],
  providers: [JobsService],
  exports: [JobsService],
})
export class JobsModule implements OnModuleInit {
  constructor(private readonly jobs: JobsService) {}

  onModuleInit() {
    this.jobs.register({
      name: 'jobs.prune-runs',
      cron: '0 10 3 * * *',
      scope: 'platform',
      description: 'حذف سابقهٔ کارهای زمان‌بندی‌شدهٔ قدیمی',
      handler: async () => `${await this.jobs.pruneRuns()} سابقه حذف شد`,
    });
  }
}
