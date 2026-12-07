import { Inject, Injectable, Optional, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Counter, Gauge, Histogram } from 'prom-client';
import { MetricsService } from './metrics.service';

/** DI token for a live-rooms source; wired in when RoomKit ships the endpoint. */
export const LIVE_ROOMS_PROVIDER = 'LIVE_ROOMS_PROVIDER';

interface ReceivedVideoReport {
  height?: number;
  fps?: number;
  inboundKbps?: number;
  packetLossPct?: number;
}

/** The top-level video fields describe the camera, including older clients. */
export interface RoomQualityReport extends ReceivedVideoReport {
  role?: string;
  quality?: string;
  screenShare?: ReceivedVideoReport;
  rttMs?: number;
  publishingCam?: boolean;
}

/**
 * LiveKit's own names for what a join granted; the client reports the grant's
 * role and the API folds it into three buckets.
 */
const ROLES = { host: 'teacher', presenter: 'teacher', attendee: 'student' } as const;

const QUALITIES = ['excellent', 'good', 'poor', 'lost', 'unknown'] as const;
type VideoLabels = 'role' | 'source';

interface Beacon {
  slug: string;
  role: string;
  quality: string;
  at: number;
}

/**
 * A beacon lives this long: with a 30s send interval, two missed beacons mean
 * the tab is gone, and keeping the count honest matters more than keeping it
 * smooth.
 */
const BEACON_TTL_MS = 60_000;

const AGGREGATE_INTERVAL_MS = 30_000;

/** Beacons closer together than this refresh presence but add no samples. */
const MIN_SAMPLE_GAP_MS = 10_000;

/** One room in the RoomKit live list (GET /api/v1/rooms/live). */
export interface LiveRoom {
  slug: string;
  participants: number;
  publishers?: number;
  startedAt?: string;
}

/** A live-rooms source (the RoomKit live list, when it exists). */
export interface LiveRoomsProvider {
  /** null when the source is unavailable — the beacon count is the only signal then */
  listLive(): Promise<LiveRoom[] | null>;
}

const num = (value: unknown, min: number, max: number): number | undefined => {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined;
};

/**
 * Aggregates room quality beacons into low-cardinality Prometheus metrics.
 *
 * Deliberately no class slug and no user id ever becomes a label: 150 students
 * polling every 30s would otherwise multiply time series without bound. The
 * per-class detail lives only in this process's memory, keyed for counting, and
 * is summarized into gauges.
 */
@Injectable()
export class RoomMetricsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RoomMetricsService.name);

  /**
   * Keyed by user only — a user is in one class at a time — so the map can never
   * hold more entries than there are signed-in users, even though the beacon route
   * is exempt from the IP rate limit. In-memory by design, see the class comment.
   */
  private readonly beacons = new Map<string, Beacon>();
  private timer: ReturnType<typeof setInterval> | null = null;

  private readonly qualityTotal: Counter<'role' | 'quality'>;
  private readonly receivedHeight: Histogram<VideoLabels>;
  private readonly receivedFps: Histogram<VideoLabels>;
  private readonly inboundKbps: Histogram<VideoLabels>;
  private readonly packetLoss: Histogram<VideoLabels>;
  private readonly rtt: Histogram<'role'>;
  private readonly clientsReporting: Gauge<'role'>;
  private readonly classesOnline: Gauge;
  private readonly studentsOnline: Gauge;
  private readonly teachersOnline: Gauge;
  private readonly liveRoomsGauge: Gauge;
  private readonly liveParticipantsGauge: Gauge;
  private readonly livePublishersGauge: Gauge;
  private readonly liveSourceUp: Gauge;

  constructor(
    metrics: MetricsService,
    @Optional() @Inject(LIVE_ROOMS_PROVIDER) private readonly liveRooms: LiveRoomsProvider | null = null,
  ) {
    const register = metrics.registry;
    this.qualityTotal = new Counter({
      name: 'gam_room_connection_quality_total',
      help: 'Quality reports received from room clients, by role and LiveKit connection quality.',
      labelNames: ['role', 'quality'],
      registers: [register],
    });
    this.receivedHeight = new Histogram({
      name: 'gam_room_received_height',
      help: 'Received video height in pixels, by source.',
      labelNames: ['role', 'source'],
      buckets: [180, 240, 360, 480, 540, 720, 1080, 1440],
      registers: [register],
    });
    this.receivedFps = new Histogram({
      name: 'gam_room_received_fps',
      help: 'Received video frame rate, by source.',
      labelNames: ['role', 'source'],
      buckets: [5, 10, 15, 20, 24, 30, 60],
      registers: [register],
    });
    this.inboundKbps = new Histogram({
      name: 'gam_room_inbound_kbps',
      help: 'Inbound video bitrate in kbit/s, by source.',
      labelNames: ['role', 'source'],
      buckets: [50, 100, 250, 500, 1000, 1500, 2500, 5000],
      registers: [register],
    });
    this.packetLoss = new Histogram({
      name: 'gam_room_packet_loss_percent',
      help: 'Packet loss percentage reported by the client, cumulative over the track, by source.',
      labelNames: ['role', 'source'],
      buckets: [0.1, 0.5, 1, 2, 5, 10, 25, 50],
      registers: [register],
    });
    this.rtt = new Histogram({
      name: 'gam_room_rtt_seconds',
      help: 'Round-trip time to the media server, in seconds.',
      labelNames: ['role'],
      buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5],
      registers: [register],
    });
    this.clientsReporting = new Gauge({
      name: 'gam_room_clients_reporting',
      help: 'Distinct room clients that reported in the last 60s, by role.',
      labelNames: ['role'],
      registers: [register],
    });
    this.classesOnline = new Gauge({
      name: 'gam_classes_online',
      help: 'Meetings with at least one client reporting in the last 60s.',
      registers: [register],
    });
    this.studentsOnline = new Gauge({
      name: 'gam_students_online',
      help: 'Students in rooms (reporting in the last 60s).',
      registers: [register],
    });
    this.teachersOnline = new Gauge({
      name: 'gam_teachers_online',
      help: 'Teachers (hosts/presenters) in rooms (reporting in the last 60s).',
      registers: [register],
    });
    this.liveRoomsGauge = new Gauge({
      name: 'gam_room_live_rooms',
      help: 'Rooms the RoomKit live list reports as live (last successful fetch, kept while the source is down).',
      registers: [register],
    });
    this.liveParticipantsGauge = new Gauge({
      name: 'gam_room_live_participants',
      help: 'Participants across live rooms per the RoomKit live list (last successful fetch, kept while the source is down).',
      registers: [register],
    });
    this.livePublishersGauge = new Gauge({
      name: 'gam_room_live_publishers',
      help: 'Publishers across live rooms per the RoomKit live list (last successful fetch, kept while the source is down).',
      registers: [register],
    });
    this.liveSourceUp = new Gauge({
      name: 'gam_room_live_source_up',
      help: '1 when the last RoomKit live-list fetch succeeded, 0 when it failed or reported unavailable (stale).',
      registers: [register],
    });
  }

  /** Records one beacon. Validation is clamping, not rejection: a bad number is dropped, not a 400. */
  receive(slug: string, clientId: string, report: RoomQualityReport): void {
    const meeting = String(slug ?? '').slice(0, 200);
    const client = String(clientId ?? '').slice(0, 200);
    if (!meeting || !client) return;
    const role = ROLES[report.role as keyof typeof ROLES] ?? 'other';
    const quality = QUALITIES.includes(report.quality as (typeof QUALITIES)[number])
      ? (report.quality as (typeof QUALITIES)[number])
      : 'unknown';
    const now = Date.now();
    const previous = this.beacons.get(client);
    this.beacons.set(client, { slug: meeting, role, quality, at: now });
    // The client sends every 30s; anything much faster is a retry loop or abuse and
    // would skew the distributions, so it refreshes presence but is not counted.
    if (previous && previous.slug === meeting && now - previous.at < MIN_SAMPLE_GAP_MS) return;
    this.qualityTotal.inc({ role, quality });

    this.observeVideo(role, 'camera', report);
    if (report.screenShare && typeof report.screenShare === 'object') {
      this.observeVideo(role, 'screen_share', report.screenShare);
    }
    const rtt = num(report.rttMs, 0, 60_000);
    if (rtt !== undefined) this.rtt.observe({ role }, rtt / 1000);
  }

  private observeVideo(
    role: string,
    source: 'camera' | 'screen_share',
    report: ReceivedVideoReport,
  ): void {
    const labels = { role, source };
    const height = num(report.height, 1, 4320);
    if (height !== undefined) this.receivedHeight.observe(labels, height);
    const fps = num(report.fps, 0, 120);
    if (fps !== undefined) this.receivedFps.observe(labels, fps);
    const kbps = num(report.inboundKbps, 0, 50_000);
    if (kbps !== undefined) this.inboundKbps.observe(labels, kbps);
    const loss = num(report.packetLossPct, 0, 100);
    if (loss !== undefined) this.packetLoss.observe(labels, loss);
  }

  /**
   * Recomputes the online gauges; also called directly by tests.
   *
   * Beacons require a signed-in client, so a class with only guests would
   * otherwise be invisible; when the RoomKit live-rooms endpoint is wired in
   * (LIVE_ROOMS_PROVIDER), its meetings are merged into the class count. It
   * cannot split students from teachers, so the role gauges stay beacon-only.
   */
  async recompute(now = Date.now()): Promise<void> {
    for (const [key, beacon] of this.beacons) {
      if (now - beacon.at > BEACON_TTL_MS) this.beacons.delete(key);
    }
    const byRole = { teacher: 0, student: 0, other: 0 };
    const meetings = new Set<string>();
    for (const [key, beacon] of this.beacons) {
      byRole[beacon.role as keyof typeof byRole] += 1;
      meetings.add(beacon.slug);
    }
    this.clientsReporting.reset();
    this.clientsReporting.set({ role: 'teacher' }, byRole.teacher);
    this.clientsReporting.set({ role: 'student' }, byRole.student);
    this.clientsReporting.set({ role: 'other' }, byRole.other);
    this.studentsOnline.set(byRole.student);
    this.teachersOnline.set(byRole.teacher);

    let classes = meetings.size;
    try {
      const live = await this.liveRooms?.listLive();
      if (live === null || live === undefined) {
        // source says unavailable: keep the last live values, flag them stale,
        // and never drop to zero — RoomKit errors on LiveKit downtime
        this.liveSourceUp.set(0);
      } else {
        let rooms = 0;
        let participants = 0;
        let publishers = 0;
        for (const room of live) {
          if (room.participants > 0) {
            meetings.add(String(room.slug).slice(0, 200));
            rooms += 1;
            participants += room.participants;
            publishers += room.publishers ?? 0;
          }
        }
        classes = meetings.size;
        this.liveRoomsGauge.set(rooms);
        this.liveParticipantsGauge.set(participants);
        this.livePublishersGauge.set(publishers);
        this.liveSourceUp.set(1);
      }
    } catch (error) {
      // the live list is a bonus; the beacons remain the signal, values stay last-known
      this.liveSourceUp.set(0);
      this.logger.debug(`Live rooms source failed, counting beacons only: ${error}`);
    }
    this.classesOnline.set(classes);
  }

  onApplicationBootstrap(): void {
    // unref so the aggregate timer alone never keeps the process alive
    this.timer = setInterval(() => void this.recompute(), AGGREGATE_INTERVAL_MS);
    this.timer.unref?.();
    this.logger.log(`Room quality beacons aggregated every ${AGGREGATE_INTERVAL_MS / 1000}s`);
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
