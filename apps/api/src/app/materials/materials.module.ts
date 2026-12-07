import { Module, OnModuleInit } from '@nestjs/common';
import { AttachmentOwnerType } from '../../generated/prisma/enums';
import { AttachmentsModule } from '../attachments/attachments.module';
import { AttachmentsService } from '../attachments/attachments.service';
import { AuthModule } from '../auth/auth.module';
import { MaterialsController } from './materials.controller';
import { MaterialsService } from './materials.service';

@Module({
  imports: [AuthModule, AttachmentsModule],
  controllers: [MaterialsController],
  providers: [MaterialsService],
})
export class MaterialsModule implements OnModuleInit {
  constructor(
    private readonly materials: MaterialsService,
    private readonly attachments: AttachmentsService,
  ) {}

  onModuleInit() {
    // P0-3 refuses an owner type nobody claimed, so the PDF upload route only opens
    // once this registration runs.
    this.attachments.registerOwner(AttachmentOwnerType.COURSE_MATERIAL, (ownerId, actor) =>
      this.materials.attachmentAccess(ownerId, actor),
    );
  }
}
