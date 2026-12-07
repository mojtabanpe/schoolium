import { Module, OnModuleInit } from '@nestjs/common';
import { AttachmentOwnerType } from '../../generated/prisma/enums';
import { AttachmentsModule } from '../attachments/attachments.module';
import { AttachmentsService } from '../attachments/attachments.service';
import { AuthModule } from '../auth/auth.module';
import { AcademicsController } from './academics.controller';
import { AcademicsService } from './academics.service';

@Module({
  imports: [AuthModule, AttachmentsModule],
  controllers: [AcademicsController],
  providers: [AcademicsService],
})
export class AcademicsModule implements OnModuleInit {
  constructor(private readonly academics: AcademicsService, private readonly attachments: AttachmentsService) {}
  onModuleInit() {
    this.attachments.registerOwner(AttachmentOwnerType.LESSON_REPOSITORY, (id, actor) => this.academics.repositoryAccess(id, actor));
  }
}
