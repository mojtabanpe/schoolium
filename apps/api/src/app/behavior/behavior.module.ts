import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { BehaviorController } from './behavior.controller';
import { BehaviorService } from './behavior.service';

@Module({
  imports: [AuthModule, NotificationsModule],
  controllers: [BehaviorController],
  providers: [BehaviorService],
})
export class BehaviorModule {}
