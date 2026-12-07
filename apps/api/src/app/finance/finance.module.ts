import { Module, OnModuleInit } from '@nestjs/common';
import { AttachmentOwnerType } from '../../generated/prisma/enums';
import { AttachmentsModule } from '../attachments/attachments.module';
import { AttachmentsService } from '../attachments/attachments.service';
import { AuthModule } from '../auth/auth.module';
import { JobsModule } from '../jobs/jobs.module';
import { JobsService } from '../jobs/jobs.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';

@Module({
  imports: [AuthModule, NotificationsModule, JobsModule, AttachmentsModule],
  controllers: [FinanceController],
  providers: [FinanceService],
  exports: [FinanceService],
})
export class FinanceModule implements OnModuleInit {
  constructor(
    private readonly jobs: JobsService,
    private readonly finance: FinanceService,
    private readonly attachments: AttachmentsService,
  ) {}

  onModuleInit() {
    // P7-11. The cheque image hangs off the invoice id, so there is no second id to
    // keep in step. Without this registration the attachments controller refuses the
    // owner type outright — a forgotten guard fails closed rather than leaking files.
    this.attachments.registerOwner(
      AttachmentOwnerType.INVOICE_CHEQUE,
      (ownerId, actor) => this.finance.chequeAccess(ownerId, actor),
    );
    this.jobs.register({
      name: 'finance.overdue-invoices',
      cron: '0 0 10 * * *',
      scope: 'school',
      description: 'یادآوری صورتحساب‌های سررسیدگذشته به اولیا',
      handler: () => this.finance.remindOverdue(),
    });
  }
}
