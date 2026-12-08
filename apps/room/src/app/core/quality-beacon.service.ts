import { Injectable, inject } from '@angular/core';
import { JoinService } from './join.service';
import { LiveRoomService } from './live-room.service';
import { createQualityBeacon } from './quality-beacon';
import { SessionService } from './session.service';

/**
 * Sends one quality report every 30s while an authenticated user is in a room,
 * so Grafana can show received resolution, bitrate, packet loss and RTT from
 * the client's point of view — the side of the connection the media server
 * cannot see. Guests (passcode join, no JWT) are skipped so the browser never
 * fires 401s against the JWT-guarded endpoint.
 */
@Injectable()
export class QualityBeaconService {
  private readonly live = inject(LiveRoomService);
  private readonly join = inject(JoinService);
  private readonly session = inject(SessionService);
  private readonly controller = createQualityBeacon({
    isAuthenticated: () =>
      Boolean(this.session.user() && this.session.accessToken()),
    sample: () => this.live.qualitySample(),
    send: (slug, report) => this.join.quality(slug, report),
  });

  /** Starts the beacon for one room session; any previous one is replaced. */
  start(slug: string, role: string): void {
    this.controller.start(slug, role);
  }

  stop(): void {
    this.controller.stop();
  }
}
