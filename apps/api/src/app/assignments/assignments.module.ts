import { Module, OnModuleInit } from '@nestjs/common';
import { AttachmentOwnerType } from '../../generated/prisma/enums';
import { AttachmentsModule } from '../attachments/attachments.module';
import { AttachmentsService } from '../attachments/attachments.service';
import { AuthModule } from '../auth/auth.module';
import { JobsModule } from '../jobs/jobs.module';
import { JobsService } from '../jobs/jobs.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { AssignmentsController } from './assignments.controller';
import { AssignmentsService } from './assignments.service';

@Module({
  imports: [AuthModule, NotificationsModule, JobsModule, AttachmentsModule],
  controllers: [AssignmentsController],
  providers: [AssignmentsService],
})
export class AssignmentsModule implements OnModuleInit {
  constructor(
    private readonly jobs: JobsService,
    private readonly assignments: AssignmentsService,
    private readonly attachments: AttachmentsService,
  ) {}

  onModuleInit() {
    this.attachments.registerOwner(
      AttachmentOwnerType.ASSIGNMENT,
      (id, actor) => this.assignments.fileAccess(id, actor),
    );
    this.attachments.registerOwner(
      AttachmentOwnerType.ASSIGNMENT_SUBMISSION,
      (ownerId, actor) => this.assignments.submissionAccess(ownerId, actor),
    );
    this.jobs.register({
      name: 'assignments.overdue-reminders',
      cron: '0 0 18 * * *',
      scope: 'school',
      description: 'یادآوری تکالیف تحویل‌نشده به دانش‌آموز و اولیا',
      handler: () => this.assignments.remindOverdue(),
    });
  }
}
