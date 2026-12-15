import { Module, OnModuleInit } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { DemoReadOnlyInterceptor } from './auth/demo-readonly.guard';
import { OtpService } from './auth/otp.service';
import { BillingModule } from './billing/billing.module';
import { validateEnvironment } from './config/environment';
import { throttlerOptions } from './throttling';
import { HealthController } from './health/health.controller';
import { PrismaModule } from './prisma/prisma.module';
import { TenantModule } from './tenant/tenant.module';
import { DataModule } from './data/data.module';
import { SeoModule } from './seo/seo.module';
import { StorageModule } from './storage/storage.module';
import { UsersModule } from './users/users.module';
import { ParentsModule } from './parents/parents.module';
import { MeetingsModule } from './meetings/meetings.module';
import { AttendanceModule } from './attendance/attendance.module';
import { AttachmentsModule } from './attachments/attachments.module';
import { AssignmentsModule } from './assignments/assignments.module';
import { ExamsModule } from './exams/exams.module';
import { AcademicsModule } from './academics/academics.module';
import { CounselingModule } from './counseling/counseling.module';
import { BehaviorModule } from './behavior/behavior.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { FinanceModule } from './finance/finance.module';
import { WelfareModule } from './welfare/welfare.module';
import { SuggestionsModule } from './suggestions/suggestions.module';
import { MessagesModule } from './messages/messages.module';
import { MaterialsModule } from './materials/materials.module';
import { SiteContentModule } from './site-content/site-content.module';
import { StudentFileModule } from './student-file/student-file.module';
import { JobsModule } from './jobs/jobs.module';
import { JobsService } from './jobs/jobs.service';
import { NotificationsModule } from './notifications/notifications.module';
import { RoomkitModule } from './roomkit/roomkit.module';
import { RequestsModule } from './requests/requests.module';
import { PlatformModule } from './platform/platform.module';
import { PublicSiteModule } from './public-site/public-site.module';
import { MetricsModule } from './metrics/metrics.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['apps/api/.env', '.env'],
      validate: validateEnvironment,
    }),
    ThrottlerModule.forRoot(throttlerOptions),
    PrismaModule,
    TenantModule,
    AuthModule,
    DataModule,
    SeoModule,
    StorageModule,
    UsersModule,
    ParentsModule,
    MeetingsModule,
    AttendanceModule,
    AttachmentsModule,
    AssignmentsModule,
    ExamsModule,
    AcademicsModule,
    CounselingModule,
    BehaviorModule,
    AnalyticsModule,
    FinanceModule,
    WelfareModule,
    SuggestionsModule,
    MessagesModule,
    MaterialsModule,
    SiteContentModule,
    StudentFileModule,
    JobsModule,
    NotificationsModule,
    RoomkitModule,
    RequestsModule,
    PlatformModule,
    PublicSiteModule,
    BillingModule,
    MetricsModule,
  ],
  controllers: [AppController, HealthController],
  providers: [
    AppService,
    // Global, so a route has to opt out rather than remember to opt in.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_INTERCEPTOR, useClass: DemoReadOnlyInterceptor },
  ],
})
export class AppModule implements OnModuleInit {
  constructor(
    private readonly jobs: JobsService,
    private readonly otp: OtpService,
  ) {}

  /**
   * Registered here rather than in `AuthModule`, against the convention that a module
   * owns its own schedule: `JobsModule` imports `AuthModule` to guard its controller,
   * so `AuthModule` cannot import `JobsModule` back without a `forwardRef` on both
   * sides. `AppModule` already imports everything, so it is the one place with no
   * cycle to break.
   */
  onModuleInit() {
    this.jobs.register({
      name: 'auth.prune-otp',
      cron: '0 20 3 * * *',
      scope: 'platform',
      description: 'حذف کدهای ورود منقضی‌شده',
      handler: async () => `${await this.otp.prune()} کد حذف شد`,
    });
  }
}
