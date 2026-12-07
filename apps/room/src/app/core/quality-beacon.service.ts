import { Injectable, inject } from '@angular/core';
import { JoinService } from './join.service';
import { LiveRoomService } from './live-room.service';

/**
 * Beacons leave on this cadence; the API keeps a report alive for 60s, so two
 * missed beacons drop the client from the online counts.
 */
const INTERVAL_MS = 30_000;

/**
 * Sends one quality report every 30s while the user is in a room, so Grafana
 * can show received resolution, bitrate, packet loss and RTT from the client's
 * point of view — the side of the connection the media server cannot see.
 * Nothing here may disturb the class: the sample is read defensively and the
 * send is fire-and-forget.
 */
@Injectable()
export class QualityBeaconService {
  private readonly live = inject(LiveRoomService);
  private readonly join = inject(JoinService);
  private timer: ReturnType<typeof setInterval> | null = null;
  private slug = '';
  private role = 'other';

  /** Starts the beacon for one room session; any previous one is replaced. */
  start(slug: string, role: string): void {
    this.stop();
    this.slug = slug;
    this.role = role;
    // first sample at once, so a class shows up in the dashboard before 30s pass
    this.report();
    this.timer = setInterval(() => this.report(), INTERVAL_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.slug = '';
    this.role = 'other';
  }

  private report(): void {
    if (!this.slug) return;
    void this.live.qualitySample().then((sample) => {
      if (!sample) return;
      this.join.quality(this.slug, { role: this.role, ...sample });
    });
  }
}
