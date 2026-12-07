import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { LiveRoom, LiveRoomsProvider } from './room-metrics.service';

/**
 * Gam's live rooms from RoomKit (GET /api/v1/rooms/live, scoped to Gam's API key).
 * RoomKit caches LiveKit for ~12s and allows 20 calls/min per tenant; the room
 * metrics poll every 30s. Any failure — no key, 429, 503 (LiveKit down), timeout —
 * returns null, so the gauges fall back to beacon counts instead of reading zero.
 */
@Injectable()
export class RoomkitLiveRoomsProvider implements LiveRoomsProvider {
  private readonly logger = new Logger(RoomkitLiveRoomsProvider.name);

  constructor(private readonly config: ConfigService) {}

  async listLive(): Promise<LiveRoom[] | null> {
    const apiKey = this.config.get<string>('ROOMKIT_API_KEY');
    if (!apiKey) return null;
    const baseUrl = this.config.get<string>('ROOMKIT_BASE_URL') ?? 'https://roomkit.ir';
    try {
      const response = await fetch(`${baseUrl}/api/v1/rooms/live`, {
        headers: { 'X-Api-Key': apiKey },
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) {
        this.logger.warn(`RoomKit live rooms: HTTP ${response.status}`);
        return null;
      }
      const body: unknown = await response.json();
      if (!Array.isArray(body)) return null;
      return body
        .filter((room): room is LiveRoom => typeof room?.slug === 'string' && typeof room?.participants === 'number')
        .map(({ slug, participants, publishers, startedAt }) => ({ slug, participants, publishers, startedAt }));
    } catch (error) {
      this.logger.warn(`RoomKit live rooms unavailable: ${String(error)}`);
      return null;
    }
  }
}
