import { Module } from '@nestjs/common';
import { DataModule } from '../data/data.module';
import { RoomkitEventsController } from './roomkit-events.controller';
import { RoomkitEventsService } from './roomkit-events.service';

@Module({
  imports: [DataModule],
  controllers: [RoomkitEventsController],
  providers: [RoomkitEventsService],
})
export class RoomkitModule {}
