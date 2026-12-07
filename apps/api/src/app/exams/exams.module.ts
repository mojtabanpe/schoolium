import { Module, OnModuleInit } from '@nestjs/common';
import { AttachmentOwnerType } from '../../generated/prisma/enums';
import { AttachmentsModule } from '../attachments/attachments.module';
import { AttachmentsService } from '../attachments/attachments.service';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ExamsController } from './exams.controller';
import { ExamsService } from './exams.service';

@Module({
  imports: [AuthModule, NotificationsModule, AttachmentsModule],
  controllers: [ExamsController],
  providers: [ExamsService],
})
export class ExamsModule implements OnModuleInit {
  constructor(
    private readonly exams: ExamsService,
    private readonly attachments: AttachmentsService,
  ) {}

  onModuleInit() {
    this.attachments.registerOwner(AttachmentOwnerType.EXAM, (id, actor) => this.exams.fileAccess(id, actor));
    // P2-9: the marked paper image hangs off the attempt.
    this.attachments.registerOwner(AttachmentOwnerType.MARKED_PAPER, (ownerId, actor) =>
      this.exams.attemptAccess(ownerId, actor),
    );
    // The student's own photographed answer sheet, also on the attempt.
    this.attachments.registerOwner(AttachmentOwnerType.EXAM_ANSWER, (ownerId, actor) =>
      this.exams.answerFileAccess(ownerId, actor),
    );
  }
}
