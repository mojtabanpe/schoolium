import { Module, OnModuleInit } from '@nestjs/common';
import { AttachmentOwnerType } from '../../generated/prisma/enums';
import { AttachmentsModule } from '../attachments/attachments.module';
import { AttachmentsService } from '../attachments/attachments.service';
import { AuthModule } from '../auth/auth.module';
import { StudentFileController } from './student-file.controller';
import { StudentFileService } from './student-file.service';

@Module({
  imports: [AuthModule, AttachmentsModule],
  controllers: [StudentFileController],
  providers: [StudentFileService],
})
export class StudentFileModule implements OnModuleInit {
  constructor(
    private readonly file: StudentFileService,
    private readonly attachments: AttachmentsService,
  ) {}

  onModuleInit() {
    // P7-3: a student's documents hang off the student id.
    this.attachments.registerOwner(AttachmentOwnerType.STUDENT_DOCUMENT, (ownerId, actor) =>
      this.file.documentAccess(ownerId, actor),
    );
  }
}
