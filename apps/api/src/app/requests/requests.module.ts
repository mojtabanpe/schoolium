import { Module } from '@nestjs/common';
import { MailService } from './mail.service';
import { RequestsController } from './requests.controller';
import { RequestsService } from './requests.service';

@Module({
  controllers: [RequestsController],
  providers: [RequestsService, MailService],
})
export class RequestsModule {}
