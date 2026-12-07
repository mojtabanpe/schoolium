import { Module, OnModuleInit } from '@nestjs/common';
import { AttachmentOwnerType } from '../../generated/prisma/enums';
import { AttachmentsModule } from '../attachments/attachments.module';
import { AttachmentsService } from '../attachments/attachments.service';
import { AuthModule } from '../auth/auth.module';
import { JobsModule } from '../jobs/jobs.module';
import { JobsService } from '../jobs/jobs.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { MORNING_ROLL_UP_JOB, morningRollUpCron } from './attendance.jobs';

@Module({
  imports: [AuthModule, NotificationsModule, JobsModule, AttachmentsModule],
  controllers: [AttendanceController],
  providers: [AttendanceService],
  exports: [AttendanceService],
})
export class AttendanceModule implements OnModuleInit {
  constructor(
    private readonly jobs: JobsService,
    private readonly attendance: AttendanceService,
    private readonly attachments: AttachmentsService,
  ) {}

  async onModuleInit() {
    this.attachments.registerOwner(
      AttachmentOwnerType.ABSENCE_EXCUSE,
      (ownerId, actor) => this.attendance.excuseAccess(ownerId, actor),
    );
    // The cutoff is a setting, so the schedule is read from the database at start-up
    // and moved by `updateSettings` — see `AttendanceService.updateSettings`.
    const settings = await this.attendance.settings();
    this.jobs.register({
      name: MORNING_ROLL_UP_JOB,
      cron: morningRollUpCron(settings.morningCutoffMinute),
      scope: 'school',
      description: 'بستن زنگ اول و اطلاع غیبت صبحگاهی به اولیا',
      handler: () => this.attendance.morningRollUp(),
    });
    this.jobs.register({
      name: 'attendance.parent-meetings',
      cron: '0 0 19 * * *',
      scope: 'school',
      description: 'ساخت درخواست جلسه اولیا برای دانش‌آموزان پرغیبت ماه جاری',
      handler: async () => {
        const { created, updated, monthKey } =
          await this.attendance.generateParentMeetings();
        return `${monthKey}: ${created} درخواست جدید، ${updated} به‌روزرسانی`;
      },
    });
  }
}
