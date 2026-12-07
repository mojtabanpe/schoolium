import { Module } from '@nestjs/common';
import { MetricsService } from './metrics.service';
import { LIVE_ROOMS_PROVIDER, RoomMetricsService } from './room-metrics.service';
import { RoomkitLiveRoomsProvider } from './roomkit-live-rooms.provider';

@Module({
  providers: [
    MetricsService,
    RoomMetricsService,
    { provide: LIVE_ROOMS_PROVIDER, useClass: RoomkitLiveRoomsProvider },
  ],
  exports: [MetricsService, RoomMetricsService],
})
export class MetricsModule {}
