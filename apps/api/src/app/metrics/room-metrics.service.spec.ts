import { MetricsService } from './metrics.service';
import { RoomMetricsService, type LiveRoomsProvider } from './room-metrics.service';

describe('RoomMetricsService', () => {
  let metrics: MetricsService;
  let room: RoomMetricsService;

  const makeRoom = (live?: LiveRoomsProvider) => {
    metrics = new MetricsService();
    room = new RoomMetricsService(metrics, live);
  };

  beforeEach(() => makeRoom());

  const counterText = (role: string, quality: string) =>
    `gam_room_connection_quality_total{role="${role}",quality="${quality}"}`;

  it('folds the grant role into teacher/student/other buckets', async () => {
    room.receive('jalese-1', 'u-1', { role: 'host', quality: 'good' });
    room.receive('jalese-1', 'u-2', { role: 'presenter', quality: 'excellent' });
    room.receive('jalese-1', 'u-3', { role: 'attendee', quality: 'good' });
    room.receive('jalese-1', 'u-4', { role: 'guest', quality: 'good' });

    const text = await metrics.registry.getSingleMetricAsString('gam_room_connection_quality_total');
    expect(text).toContain(`${counterText('teacher', 'good')} 1`);
    expect(text).toContain(`${counterText('teacher', 'excellent')} 1`);
    expect(text).toContain(`${counterText('student', 'good')} 1`);
    expect(text).toContain(`${counterText('other', 'good')} 1`);
  });

  it('never lets the class slug or client id become a label', async () => {
    room.receive('jalese-kofd36', 'u-9', { role: 'attendee', quality: 'poor', height: 360, rttMs: 800 });

    for (const name of [
      'gam_room_connection_quality_total',
      'gam_room_received_height',
      'gam_room_rtt_seconds',
    ]) {
      const text = await metrics.registry.getSingleMetricAsString(name);
      expect(text).not.toContain('jalese-kofd36');
      expect(text).not.toContain('u-9');
    }
  });

  it('clamps impossible numbers instead of exploding the buckets', async () => {
    room.receive('m', 'u-1', { role: 'attendee', quality: 'good', height: 99_999, rttMs: -5 });

    const height = await metrics.registry.getSingleMetricAsString('gam_room_received_height');
    // clamped to the sanity ceiling, so it lands in the +Inf bucket alone
    expect(height).toContain('le="+Inf",role="student",source="camera"} 1');
    // the negative RTT clamps to the floor (0), landing in the first bucket
    const rtt = await metrics.registry.getSingleMetricAsString('gam_room_rtt_seconds');
    expect(rtt).toContain('le="0.05",role="student"} 1');
    expect(rtt).toContain('le="+Inf",role="student"} 1');
  });

  it('keeps camera and screen-share observations separate in a single beacon', async () => {
    room.receive('a', 'u-1', {
      role: 'attendee', quality: 'good', height: 360, fps: 24, inboundKbps: 500, packetLossPct: 1,
      screenShare: { height: 1080, fps: 10, inboundKbps: 1500, packetLossPct: 2 },
    });

    for (const [name, camera, screen] of [
      ['gam_room_received_height', 360, 1080],
      ['gam_room_received_fps', 24, 10],
      ['gam_room_inbound_kbps', 500, 1500],
      ['gam_room_packet_loss_percent', 1, 2],
    ] as const) {
      const text = await metrics.registry.getSingleMetricAsString(name);
      expect(text).toContain(`${name}_sum{role="student",source="camera"} ${camera}`);
      expect(text).toContain(`${name}_sum{role="student",source="screen_share"} ${screen}`);
    }
    const quality = await metrics.registry.getSingleMetricAsString('gam_room_connection_quality_total');
    expect(quality).toContain(`${counterText('student', 'good')} 1`);
  });

  it('counts classes and roles only from beacons seen in the last 60s', async () => {
    room.receive('a', 'u-1', { role: 'host', quality: 'good' });
    room.receive('a', 'u-2', { role: 'attendee', quality: 'good' });
    room.receive('b', 'u-3', { role: 'attendee', quality: 'poor' });
    await room.recompute();

    expect(await gauge('gam_classes_online')).toBe(2);
    expect(await gauge('gam_students_online')).toBe(2);
    expect(await gauge('gam_teachers_online')).toBe(1);
    expect(await gauge('gam_room_clients_reporting', 'student')).toBe(2);
    expect(await gauge('gam_room_clients_reporting', 'teacher')).toBe(1);

    // everything is a minute old now — the tabs are gone and the gauges reset
    await room.recompute(Date.now() + 61_000);
    expect(await gauge('gam_classes_online')).toBe(0);
    expect(await gauge('gam_students_online')).toBe(0);
    expect(await gauge('gam_teachers_online')).toBe(0);
  });

  it('merges the RoomKit live list into the class count when one is wired in', async () => {
    const live: LiveRoomsProvider = {
      listLive: async () => [
        { slug: 'a', participants: 12 },
        { slug: 'guest-only', participants: 3 },
        { slug: 'empty', participants: 0 },
      ],
    };
    makeRoom(live);
    room.receive('a', 'u-1', { role: 'attendee', quality: 'good' });
    await room.recompute();

    expect(await gauge('gam_classes_online')).toBe(2);
    // the live list cannot split roles, so the role gauges stay beacon-only
    expect(await gauge('gam_students_online')).toBe(1);
  });

  it('keeps counting beacons when the live list fails', async () => {
    const failing: LiveRoomsProvider = { listLive: async () => { throw new Error('down'); } };
    makeRoom(failing);
    room.receive('a', 'u-1', { role: 'attendee', quality: 'good' });
    await room.recompute();

    expect(await gauge('gam_classes_online')).toBe(1);
  });

  it('exports the live list counts and a stale flag on failure, never zero', async () => {
    let down = false;
    const flaky: LiveRoomsProvider = {
      listLive: async () => {
        if (down) return null;
        return [
          { slug: 'a', participants: 12, publishers: 1, startedAt: '2026-11-29T10:00:00Z' },
          { slug: 'b', participants: 5 },
        ];
      },
    };
    makeRoom(flaky);
    await room.recompute();
    expect(await gauge('gam_room_live_source_up')).toBe(1);
    expect(await gauge('gam_room_live_rooms')).toBe(2);
    expect(await gauge('gam_room_live_participants')).toBe(17);
    expect(await gauge('gam_room_live_publishers')).toBe(1);

    down = true;
    await room.recompute();
    expect(await gauge('gam_room_live_source_up')).toBe(0);
    // the last live values stay exported instead of dropping to zero
    expect(await gauge('gam_room_live_rooms')).toBe(2);
    expect(await gauge('gam_room_live_participants')).toBe(17);
  });

  const gauge = async (name: string, role?: string): Promise<number> => {
    const text = await metrics.registry.getSingleMetricAsString(name);
    const line = text
      .split('\n')
      .find((l) => l.startsWith(name) && (role === undefined || l.includes(`role="${role}"`)));
    return line ? Number(line.split(' ').pop()) : 0;
  };
});
