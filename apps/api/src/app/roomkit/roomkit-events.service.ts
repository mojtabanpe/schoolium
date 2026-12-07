import { Injectable, Logger, Optional } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { DataService } from '../data/data.service';
import { meetingClassIds } from '../meetings/meeting-classes';
import { PrismaService } from '../prisma/prisma.service';
import { getCurrentSchoolId, runWithSchoolId } from '../tenant/tenant-context';
import { parseRoomkitRoomName } from './roomkit-room';

type Row = Record<string, unknown>;

export interface RoomkitEvent {
  event:
    | 'participant_joined'
    | 'participant_left'
    | 'room_finished'
    | 'recording_ready';
  /** Our own meeting slug — RoomKit strips its namespace prefix before sending. */
  room: string;
  at: string;
  identity?: string;
  name?: string;
  recording?: {
    id: string;
    url: string | null;
    durationSeconds: number | null;
  };
}

const STALE_SESSION_MS = 3 * 60 * 60 * 1000;

@Injectable()
export class RoomkitEventsService {
  private readonly log = new Logger(RoomkitEventsService.name);

  constructor(
    private readonly data: DataService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  async apply(event: RoomkitEvent): Promise<void> {
    if (!event.room) return;
    const { schoolId: parsedSchoolId, slug } = parseRoomkitRoomName(event.room);
    const schoolId = await this.resolveSchoolId(parsedSchoolId, slug);
    if (!schoolId) {
      this.log.warn(
        `Dropping RoomKit event "${event.event}" for unresolvable room "${event.room}"`,
      );
      return;
    }
    return runWithSchoolId(schoolId, () =>
      this.applyScoped({ ...event, room: slug }),
    );
  }

  private async resolveSchoolId(
    parsedSchoolId: string | null,
    slug: string,
  ): Promise<string | null> {
    if (parsedSchoolId) return parsedSchoolId;
    const activeSchoolId = getCurrentSchoolId();
    if (activeSchoolId) return activeSchoolId;
    if (!this.prisma || typeof this.prisma.$queryRaw !== 'function') {
      return null;
    }
    const rows = await this.prisma.$queryRaw<{ school_id: string }[]>(
      Prisma.sql`SELECT DISTINCT "school_id" FROM "app_records" WHERE "source_table" = 'public.meetings' AND ("payload"->>'slug') = ${slug}`,
    );
    if (rows.length === 1) return rows[0].school_id;
    if (rows.length > 1) {
      this.log.warn(
        `Ambiguous legacy RoomKit room "${slug}" matches ${rows.length} schools; ignoring event`,
      );
    }
    return null;
  }

  private async applyScoped(event: RoomkitEvent): Promise<void> {
    switch (event.event) {
      case 'participant_left':
        return this.closeStay(event);
      case 'room_finished':
        return this.closeRoom(event);
      case 'recording_ready':
        return this.saveRecording(event);
      // `participant_joined` is already ours: the join call that minted the
      // token wrote the row, and it knows the user id, which RoomKit does not.
      case 'participant_joined':
      default:
        return;
    }
  }

  /**
   * Closes the newest open stay for that identity. Newest rather than all,
   * because someone who rejoins has two rows and only the current one ended.
   */
  private async closeStay(event: RoomkitEvent): Promise<void> {
    if (!event.identity) return;
    const open = await this.openSessions(event.room);
    const mine = open
      .filter((row) => row.identity === event.identity)
      .sort((a, b) => String(b.joined_at).localeCompare(String(a.joined_at)));
    const row = mine[0];
    if (!row) return;
    await this.data.updateOne('meeting_sessions', String(row.id), {
      left_at: this.clampedLeaveAt(row, event.at),
    });
  }

  /** The room is gone, so nobody is still in it — whatever the rows say. */
  private async closeRoom(event: RoomkitEvent): Promise<void> {
    for (const row of await this.openSessions(event.room)) {
      await this.data.updateOne('meeting_sessions', String(row.id), {
        left_at: this.clampedLeaveAt(row, event.at),
      });
    }
  }

  /** Never stamp a leave timestamp days after an abandoned join; cap at STALE_SESSION_MS. */
  private clampedLeaveAt(row: Row, eventAt: string): string {
    const joinedMs = new Date(String(row.joined_at)).getTime();
    const eventMs = new Date(eventAt).getTime();
    if (!Number.isFinite(joinedMs) || !Number.isFinite(eventMs)) return eventAt;
    const capMs = joinedMs + STALE_SESSION_MS;
    return eventMs > capMs ? new Date(capMs).toISOString() : eventAt;
  }

  private async saveRecording(event: RoomkitEvent): Promise<void> {
    const recording = event.recording;
    if (!recording) return;

    const meeting = await this.data.findOne('meetings', [
      { column: 'slug', operator: 'eq', value: event.room },
    ]);
    const existing = await this.data.findOne('meeting_recordings', [
      { column: 'recording_id', operator: 'eq', value: recording.id },
    ]);

    const values: Row = {
      meeting_id: meeting?.id ?? null,
      meeting_slug: event.room,
      class_id: meeting?.class_id ?? null,
      class_ids: meeting ? meetingClassIds(meeting) : [],
      audience: meeting?.audience ?? 'classes',
      subject_id: meeting?.subject_id ?? null,
      title: meeting?.title ?? event.room,
      recording_id: recording.id,
      status: 'complete',
      duration_seconds: recording.durationSeconds,
      playback_url: recording.url,
      recorded_at: event.at,
    };

    if (existing) {
      await this.data.updateOne(
        'meeting_recordings',
        String(existing.id),
        values,
      );
      return;
    }
    await this.data.insertOne('meeting_recordings', {
      ...values,
      size_bytes: null,
      // No expiry by default — staff decide per recording in the dashboard.
      expires_at: null,
      allow_download: false,
    });
    this.log.log(`recording ${recording.id} stored for meeting ${event.room}`);
  }

  private async openSessions(slug: string): Promise<Row[]> {
    const rows = await this.data.findMany('meeting_sessions', [
      { column: 'meeting_slug', operator: 'eq', value: slug },
    ]);
    return rows.filter((row) => !row.left_at);
  }
}
