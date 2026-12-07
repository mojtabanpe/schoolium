import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { teacherClassIds } from '../academics/teaching-scope';
import {
  AttendanceService,
  writableRecords,
} from '../attendance/attendance.service';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import {
  AttendanceStatus,
  PeriodKind,
  Role,
} from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { DataService } from '../data/data.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  isReservedMeetingSlug,
  roomkitRoomName,
} from '../roomkit/roomkit-room';
import { StorageService } from '../storage/storage.service';
import { getCurrentSchoolId } from '../tenant/tenant-context';
import { meetingClassIds } from './meeting-classes';

type Row = Record<string, unknown>;
type MeetingRole = 'host' | 'presenter' | 'attendee' | 'guest';

/** a tab that died leaves `left_at` null forever — after this, treat the stay as ended. */
const STALE_SESSION_MS = 3 * 60 * 60 * 1000;
/**
 * How soon after a stay ends the next join still counts as the same sitting —
 * the rejoin a grant forces, or a page refresh. Later than this, the teacher's
 * leave to speak or show video is gone and the student asks again.
 */
const GRANT_GRACE_MS = 30 * 1000;
/** share of the meeting a student must be present for to count as attending. */
const PRESENT_RATIO = 0.7;
const GUEST_ATTEMPT_LIMIT = 10;
/** How far ahead «کلاس‌های آنلاین» looks for upcoming sessions. */
const UPCOMING_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/** A session with a start but no end is treated as over this long after it began. */
const OPEN_ENDED_SESSION_MS = 3 * 60 * 60 * 1000;
/** where class material lives on disk, under `STORAGE_ROOT` */
const MEETING_FILE_BUCKET = 'meeting-files';

/**
 * What a teacher may put in front of a class, from the document: PDF, Office
 * documents, images, audio, video, and archives for the technical school's
 * project files.
 *
 * An allow-list, not a block-list: the danger is a file the browser will happily
 * execute in our origin (`.html`, `.svg` with script) or hand to the operating
 * system, and there is no way to enumerate all of those. Browsers also lie about
 * type by extension, so the extension has to agree with the declared type — a
 * `.exe` announced as `application/pdf` is refused on the extension, and an
 * `.pdf` that is really an executable is refused on the type.
 */
const ALLOWED_FILE_TYPES: { extensions: string[]; mimePrefixes: string[] }[] = [
  { extensions: ['pdf'], mimePrefixes: ['application/pdf'] },
  {
    extensions: ['doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx'],
    mimePrefixes: [
      'application/msword',
      'application/vnd.ms-',
      'application/vnd.openxmlformats-',
    ],
  },
  {
    extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'],
    mimePrefixes: ['image/'],
  },
  { extensions: ['mp3', 'wav', 'ogg', 'm4a'], mimePrefixes: ['audio/'] },
  { extensions: ['mp4', 'webm', 'mov', 'mkv'], mimePrefixes: ['video/'] },
  {
    extensions: ['zip'],
    mimePrefixes: [
      'application/zip',
      'application/x-zip',
      'application/octet-stream',
    ],
  },
];
const GUEST_ATTEMPT_WINDOW_MS = 10 * 60 * 1000;

export const MODERATION_ACTIONS = [
  'mute',
  'remove',
  'speak',
  'camera',
  'silence',
] as const;
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

export interface MeetingReportStudent {
  studentId: string;
  fullName: string;
  minutes: number;
  firstJoinedAt: string;
  lastLeftAt: string;
  sessionsCount: number;
}

export interface MeetingAttendanceReport {
  meetingId: string;
  slug: string;
  title: string;
  className: string | null;
  subjectName: string | null;
  teacherId: string | null;
  teacherName: string | null;
  ended: boolean;
  startedAt: string | null;
  endedAt: string | null;
  durationMinutes: number | null;
  students: MeetingReportStudent[];
}

/** RoomKit's names for what a participant may send. */
type PublishSource = 'microphone' | 'camera';

@Injectable()
export class MeetingsService {
  /** wrong-passcode counter per ip+slug. In-memory on purpose: the API is one process. */
  private readonly attempts = new Map<
    string,
    { count: number; until: number }
  >();

  constructor(
    private readonly data: DataService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly attendance: AttendanceService,
  ) {}

  /**
   * Two doors into the same room. A signed-in student walks in as themselves —
   * no passcode, roster checked, mic off unless the teacher opened it. A guest
   * still needs name + passcode, and only when the meeting allows guests at all.
   */
  async join(
    body: { slug?: string; passcode?: string; displayName?: string },
    user: AuthenticatedUser | null,
    ip: string,
  ) {
    if (!body.slug) throw new BadRequestException('شناسهٔ جلسه الزامی است.');
    let meeting = await this.data.findOne('meetings', [
      { column: 'slug', operator: 'eq', value: body.slug },
    ]);
    if (!meeting || !meeting.is_active)
      throw new ForbiddenException('جلسه پیدا نشد یا برگزار نمی‌شود.');

    const role = user
      ? await this.roleFor(meeting, user)
      : this.guestRole(meeting, body, ip);
    const identity = user
      ? `u-${user.id}`
      : `guest-${randomUUID().slice(0, 12)}`;
    const name = (user ? user.fullName : body.displayName?.trim()) || '';
    if (!name) throw new BadRequestException('نام الزامی است.');

    if (this.bannedIdentities(meeting).includes(identity)) {
      throw new ForbiddenException(
        'دسترسی شما به این جلسه توسط مدرس بسته شده است.',
      );
    }
    this.assertJoinWindow(meeting, role);
    if (role === 'attendee' || role === 'guest')
      meeting = await this.expireGrant(meeting, identity);
    const attendance = await this.canTakeAttendance(meeting, user);

    const sources = this.publishSources(meeting, role, identity);
    const canPublish = sources === null || sources.length > 0;
    const minted = await this.roomkit<Row>(
      'POST',
      `/api/v1/rooms/${encodeURIComponent(this.roomName(String(body.slug)))}/tokens`,
      {
        // `sources` keeps a mic-only grant mic-only across a rejoin. An older
        // RoomKit drops the field and the grant widens to every source — the
        // teacher's own controls still apply, so that fails open, not shut.
        identity,
        name,
        canPublish,
        ...(sources?.length ? { sources } : {}),
      },
    );

    const observer =
      !!user &&
      audienceOf(meeting) === 'classes' &&
      ((user.role === Role.STAFF && meeting.teacher_id !== user.id) ||
        ((user.role === Role.ADMIN || user.role === Role.SUPER_ADMIN) &&
          !!meeting.teacher_id &&
          meeting.teacher_id !== user.id));

    const session = await this.data.insertOne('meeting_sessions', {
      meeting_id: meeting.id,
      meeting_slug: meeting.slug,
      user_id: user?.id ?? null,
      identity,
      display_name: name,
      role,
      observer,
      joined_at: new Date().toISOString(),
      left_at: null,
    });

    return {
      token: minted.token,
      serverUrl: minted.serverUrl,
      identity: minted.identity,
      title: meeting.title,
      meetingId: meeting.id,
      role,
      canPublish,
      sources,
      chatMode: (meeting.chat_mode as string) ?? 'everyone',
      displayName: name,
      sessionId: String(session.id),
      observer,
      startsAt: meeting.starts_at ?? null,
      endsAt: meeting.ends_at ?? null,
      attendance,
    };
  }

  /**
   * Best-effort: the client calls this on leave and on `pagehide`. Missing it is survivable.
   * `release` is a deliberate leave: the student hands back the teacher's grant
   * at once, rather than keeping it for the rejoin grace.
   */
  async endSession(
    sessionId: string,
    user: AuthenticatedUser | null,
    release = false,
  ) {
    const session = await this.data.findOne('meeting_sessions', [
      { column: 'id', operator: 'eq', value: sessionId },
    ]);
    if (!session) throw new NotFoundException('نشست پیدا نشد.');
    if (session.user_id && user && session.user_id !== user.id)
      throw new ForbiddenException('این نشست متعلق به شما نیست.');
    if (release && (session.role === 'attendee' || session.role === 'guest')) {
      const meeting = await this.data.findOne('meetings', [
        { column: 'id', operator: 'eq', value: session.meeting_id },
      ]);
      if (meeting) await this.revokeGrant(meeting, String(session.identity));
    }
    if (session.left_at) return { ok: true };
    await this.data.updateOne('meeting_sessions', sessionId, {
      left_at: new Date().toISOString(),
    });
    return { ok: true };
  }

  /**
   * Files the teacher puts in front of the class — before the lesson from the
   * dashboard, or mid-lesson from inside the room. Both land here.
   *
   * The bytes go to the same local store everything else uses; the row is what
   * ties them to a meeting and, through it, to a class, so the file is still
   * there in the lesson's archive after the room is gone.
   */
  async addFile(
    slug: string,
    file: {
      originalname: string;
      mimetype: string;
      size: number;
      buffer: Buffer;
    },
    allowDownload: boolean,
    user: AuthenticatedUser,
  ) {
    const meeting = await this.requireMeeting(slug);
    if ((await this.roleFor(meeting, user)) !== 'host') {
      throw new ForbiddenException('فقط مدرس یا مدیر می‌تواند فایل بگذارد.');
    }
    if (!file?.buffer?.length)
      throw new BadRequestException('فایلی فرستاده نشد.');
    this.assertAllowedType(
      String(file.originalname ?? ''),
      String(file.mimetype ?? ''),
    );

    // The stored name is ours, not the uploader's: an attacker-chosen filename
    // is the classic way to walk out of the bucket. The original is kept only
    // as a label to show.
    const label = String(file.originalname ?? 'file').slice(0, 200);
    const schoolId = getCurrentSchoolId();
    const rawPath = `${meeting.id}/${randomUUID()}`;
    const path = schoolId
      ? this.storage.tenantPath(schoolId, rawPath)
      : rawPath;
    await this.storage.save(MEETING_FILE_BUCKET, path, file.buffer);

    const row = await this.data.insertOne('meeting_files', {
      meeting_id: meeting.id,
      meeting_slug: meeting.slug,
      class_id: meeting.class_id ?? null,
      class_ids: meetingClassIds(meeting),
      subject_id: meeting.subject_id ?? null,
      audience: meeting.audience ?? 'classes',
      name: label,
      path,
      mime: String(file.mimetype ?? 'application/octet-stream'),
      size: Number(file.size ?? file.buffer.length),
      allow_download: allowDownload,
      uploaded_by: user.id,
      uploader_name: user.fullName,
      created_at: new Date().toISOString(),
    });
    return this.fileView(row);
  }

  /** The list everyone in the room sees. Guests included — the session is the proof. */
  async files(slug: string, sessionId: string, user: AuthenticatedUser | null) {
    const meeting = user
      ? await this.requireMeeting(slug)
      : (await this.requireSession(slug, sessionId)).meeting;
    if (user) await this.roleFor(meeting, user);

    const rows = await this.data.findMany('meeting_files', [
      { column: 'meeting_id', operator: 'eq', value: meeting.id },
    ]);
    return rows
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .map((row) => this.fileView(row));
  }

  /**
   * Serves the bytes to someone who is in the room.
   *
   * `allow_download` gates this for everyone but the teacher, and that is a real
   * gate — but it is not DRM. Anyone who can see a file in their browser can
   * keep it. What it honestly buys is a file the class can look at without a
   * download button, not a file they cannot obtain.
   */
  async fileContent(
    id: string,
    sessionId: string,
    user: AuthenticatedUser | null,
  ) {
    const row = await this.data.findOne('meeting_files', [
      { column: 'id', operator: 'eq', value: id },
    ]);
    if (!row) throw new NotFoundException('فایل پیدا نشد.');
    const meeting = await this.data.findOne('meetings', [
      { column: 'id', operator: 'eq', value: row.meeting_id },
    ]);
    if (!meeting) throw new NotFoundException('جلسه پیدا نشد.');

    const role = user
      ? await this.roleFor(meeting, user)
      : (await this.requireSession(String(meeting.slug), sessionId)).session
          .role;
    if (role !== 'host' && row.allow_download === false) {
      throw new ForbiddenException('دانلود این فایل بسته است.');
    }
    const filePath = this.scopedMeetingFilePath(String(row.path));
    return {
      stream: await this.storage.open(MEETING_FILE_BUCKET, filePath),
      name: String(row.name),
      mime: String(row.mime ?? 'application/octet-stream'),
    };
  }

  async updateFile(
    id: string,
    patch: { allowDownload?: boolean },
    user: AuthenticatedUser,
  ) {
    const { row } = await this.requireFileHost(id, user);
    if (typeof patch.allowDownload !== 'boolean')
      throw new BadRequestException('تغییری فرستاده نشد.');
    await this.data.updateOne('meeting_files', String(row.id), {
      allow_download: patch.allowDownload,
    });
    return { ok: true, allowDownload: patch.allowDownload };
  }

  /** The row goes and so do the bytes — an orphaned file nobody can reach is just disk. */
  async deleteFile(id: string, user: AuthenticatedUser) {
    const { row } = await this.requireFileHost(id, user);
    const filePath = this.scopedMeetingFilePath(String(row.path));
    await this.storage
      .remove(MEETING_FILE_BUCKET, [filePath])
      .catch(() => undefined);
    await this.data.deleteOne('meeting_files', String(row.id));
    return { ok: true };
  }

  private async requireFileHost(id: string, user: AuthenticatedUser) {
    const row = await this.data.findOne('meeting_files', [
      { column: 'id', operator: 'eq', value: id },
    ]);
    if (!row) throw new NotFoundException('فایل پیدا نشد.');
    const meeting = await this.data.findOne('meetings', [
      { column: 'id', operator: 'eq', value: row.meeting_id },
    ]);
    if (!meeting) throw new NotFoundException('جلسه پیدا نشد.');
    if ((await this.roleFor(meeting, user)) !== 'host') {
      throw new ForbiddenException(
        'فقط مدرس یا مدیر می‌تواند فایل را تغییر دهد.',
      );
    }
    return { row, meeting };
  }

  private assertAllowedType(name: string, mime: string): void {
    const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
    const match = ALLOWED_FILE_TYPES.find((type) =>
      type.extensions.includes(extension),
    );
    if (
      !match ||
      !match.mimePrefixes.some((prefix) => mime.startsWith(prefix))
    ) {
      throw new BadRequestException(
        'این نوع فایل پذیرفته نمی‌شود. PDF، Word، PowerPoint، Excel، تصویر، صوت، ویدئو و ZIP مجاز است.',
      );
    }
  }

  /** `path` never leaves the API — the client asks for content by row id. */
  private fileView(row: Row) {
    return {
      id: String(row.id),
      name: row.name,
      mime: row.mime,
      size: row.size,
      allowDownload: row.allow_download !== false,
      uploaderName: row.uploader_name,
      createdAt: row.created_at,
    };
  }

  /**
   * The chat log. Persisted here rather than left on the data channel because
   * the document asks for a saved transcript, and because a student who joins
   * late should see what was said before they arrived.
   *
   * A webinar guest holds no JWT, so the credential is the session id they were
   * given at the door: it proves they were let into *this* meeting and is
   * already the thing `leave` trusts. Whoever the session says they are is who
   * the message is from — the client does not get to name itself.
   */
  async postMessage(slug: string, sessionId: string, text: string) {
    const trimmed = text.trim().slice(0, 2000);
    if (!trimmed) throw new BadRequestException('متن پیام خالی است.');
    const { meeting, session } = await this.requireSession(slug, sessionId);

    const mode = String(meeting.chat_mode ?? 'everyone');
    if (mode === 'disabled')
      throw new ForbiddenException('گفتگو در این جلسه بسته است.');
    if (
      mode === 'teacher_only' &&
      session.role !== 'host' &&
      session.role !== 'presenter'
    ) {
      throw new ForbiddenException(
        'در این جلسه فقط مدرس می‌تواند در گفتگو بنویسد.',
      );
    }

    const row = await this.data.insertOne('meeting_messages', {
      meeting_id: meeting.id,
      meeting_slug: meeting.slug,
      session_id: session.id,
      user_id: session.user_id ?? null,
      identity: session.identity,
      display_name: session.display_name,
      body: trimmed,
      created_at: new Date().toISOString(),
      deleted_at: null,
      occurrence: meeting.starts_at ?? null,
    });
    return { id: String(row.id) };
  }

  /**
   * History for someone who is in the room: this session's lines only. A
   * teacher reuses one meeting for the next lesson by moving its start time, so
   * the meeting id alone would carry last week's chat into this week's class.
   * Earlier lines are still stored — they are the transcript the school keeps —
   * they just are not this lesson's. Deleted lines are simply absent.
   */
  async messages(slug: string, sessionId: string) {
    const { meeting } = await this.requireSession(slug, sessionId);
    const rows = await this.data.findMany('meeting_messages', [
      { column: 'meeting_id', operator: 'eq', value: meeting.id },
    ]);
    return rows
      .filter((row) => !row.deleted_at && this.sameOccurrence(row, meeting))
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .map((row) => ({
        id: String(row.id),
        identity: row.identity,
        from: row.display_name,
        text: row.body,
        at: row.created_at,
      }));
  }

  /**
   * A line belongs to the lesson whose start time the meeting had when it was
   * written. Lines from before that was recorded fall back to the clock: written
   * after this lesson's doors opened. A meeting with no start time is one long
   * room, as it always was.
   */
  private sameOccurrence(row: Row, meeting: Row): boolean {
    const startsAt = meeting.starts_at ? String(meeting.starts_at) : null;
    if (!startsAt) return true;
    if ('occurrence' in row) return row.occurrence === startsAt;
    const opensAt =
      new Date(startsAt).getTime() -
      Number(meeting.early_join_minutes ?? 10) * 60_000;
    return (
      Number.isFinite(opensAt) &&
      new Date(String(row.created_at)).getTime() >= opensAt
    );
  }

  /**
   * Who leads the stage: the identities that joined this meeting as its teacher
   * (`host`) or another teacher (`presenter`). RoomKit carries no metadata on a
   * participant, so the room cannot tell a teacher's tile from a student's on its
   * own — it asks here, with its session id, whenever someone new walks in.
   */
  async hosts(slug: string, sessionId: string) {
    const { meeting } = await this.requireSession(slug, sessionId);
    const rows = await this.data.findMany('meeting_sessions', [
      { column: 'meeting_id', operator: 'eq', value: meeting.id },
    ]);
    return [
      ...new Set(
        rows
          .filter(
            (row) =>
              (row.role === 'host' || row.role === 'presenter') &&
              row.observer !== true,
          )
          .map((row) => String(row.identity)),
      ),
    ];
  }

  /**
   * Soft delete: the teacher removes an inappropriate line from the class's
   * view, but the transcript the school keeps still records that it was said
   * and by whom — which is the point of keeping a transcript at all.
   */
  async deleteMessage(id: string, user: AuthenticatedUser) {
    const row = await this.data.findOne('meeting_messages', [
      { column: 'id', operator: 'eq', value: id },
    ]);
    if (!row) throw new NotFoundException('پیام پیدا نشد.');
    const meeting = await this.data.findOne('meetings', [
      { column: 'id', operator: 'eq', value: row.meeting_id },
    ]);
    if (!meeting) throw new NotFoundException('جلسه پیدا نشد.');
    if ((await this.roleFor(meeting, user)) !== 'host') {
      throw new ForbiddenException(
        'فقط مدرس یا مدیر می‌تواند پیام را حذف کند.',
      );
    }
    await this.data.updateOne('meeting_messages', id, {
      deleted_at: new Date().toISOString(),
      deleted_by: user.id,
    });
    return { ok: true, identity: row.identity };
  }

  /**
   * The session id is a bearer credential, so it has to prove three things: it
   * exists, it belongs to this meeting, and its stay is still open. Without the
   * last one, a student who left could keep writing into the class chat.
   */
  private async requireSession(slug: string, sessionId: string) {
    if (!sessionId)
      throw new ForbiddenException('برای گفتگو باید در جلسه باشید.');
    const meeting = await this.requireMeeting(slug);
    const session = await this.data.findOne('meeting_sessions', [
      { column: 'id', operator: 'eq', value: sessionId },
    ]);
    if (!session || String(session.meeting_id) !== String(meeting.id)) {
      throw new ForbiddenException('این نشست به این جلسه تعلق ندارد.');
    }
    if (session.left_at || !this.isLive(session)) {
      throw new ForbiddenException(
        'نشست شما بسته شده است — دوباره وارد جلسه شوید.',
      );
    }
    return { meeting, session };
  }

  /**
   * What the teacher has allowed this person right now, read from the meeting
   * rather than from LiveKit. The room asks again whenever its grant may have
   * moved, and opens a mic or camera only when both agree. Not `requireSession`:
   * a lesson outlasts its liveness window, and this must keep answering.
   */
  async myGrant(slug: string, sessionId: string) {
    const meeting = await this.requireMeeting(slug);
    const session = sessionId
      ? await this.data.findOne('meeting_sessions', [
          { column: 'id', operator: 'eq', value: sessionId },
        ])
      : null;
    if (!session || String(session.meeting_id) !== String(meeting.id)) {
      throw new ForbiddenException('این نشست به این جلسه تعلق ندارد.');
    }
    return {
      sources: this.publishSources(
        meeting,
        session.role as MeetingRole,
        String(session.identity),
      ),
    };
  }

  /** Who is in the room right now, from our own records — RoomKit exposes no participant list. */
  async participants(slug: string, user: AuthenticatedUser) {
    const meeting = await this.requireMeeting(slug);
    const role = await this.roleFor(meeting, user);
    if (role !== 'host')
      throw new ForbiddenException(
        'فقط مدرس یا مدیر می‌تواند فهرست شرکت‌کنندگان را ببیند.',
      );
    const rows = await this.sessionsOf(meeting);
    return rows.map((row) => ({
      id: row.id,
      identity: row.identity,
      displayName: row.display_name,
      role: row.role,
      userId: row.user_id,
      joinedAt: row.joined_at,
      leftAt: row.left_at,
      live: this.isLive(row),
    }));
  }

  /**
   * Removing someone is two halves: cut the live connection, and refuse them a
   * new token. Only the second half is ours alone — the first needs RoomKit's
   * participant endpoint, so it is best-effort and the ban stands either way.
   */
  async ban(slug: string, identity: string, user: AuthenticatedUser) {
    const meeting = await this.requireMeeting(slug);
    if ((await this.roleFor(meeting, user)) !== 'host')
      throw new ForbiddenException(
        'فقط مدرس یا مدیر می‌تواند کاربر را اخراج کند.',
      );
    if (!identity) throw new BadRequestException('شناسهٔ کاربر الزامی است.');
    const banned = this.bannedIdentities(meeting);
    if (!banned.includes(identity)) banned.push(identity);
    await this.data.updateOne('meetings', String(meeting.id), {
      banned_identities: banned,
    });

    const disconnected = await this.roomkit(
      'DELETE',
      `/api/v1/rooms/${encodeURIComponent(this.roomName(slug))}/participants/${encodeURIComponent(identity)}`,
    )
      .then(() => true)
      .catch(() => false);
    return { ok: true, bannedIdentities: banned, disconnected };
  }

  /** Host-only: list banned identities with their last known display name so an accidental kick can be reversed. */
  async banned(slug: string, user: AuthenticatedUser) {
    const meeting = await this.requireMeeting(slug);
    if ((await this.roleFor(meeting, user)) !== 'host') {
      throw new ForbiddenException(
        'فقط مدرس یا مدیر می‌تواند فهرست اخراج‌شده‌ها را ببیند.',
      );
    }
    const ids = this.bannedIdentities(meeting);
    if (!ids.length) return [];
    const sessions = await this.sessionsOf(meeting);
    const names = new Map<string, string>();
    for (const row of sessions) {
      const id = String(row.identity ?? '');
      const name = String(row.display_name ?? '').trim();
      if (id && name) names.set(id, name);
    }
    return ids.map((identity) => ({
      identity,
      displayName: names.get(identity) ?? identity,
    }));
  }

  /** Host-only: remove someone from the meeting's ban list so they can rejoin. */
  async unban(slug: string, identity: string, user: AuthenticatedUser) {
    const meeting = await this.requireMeeting(slug);
    if ((await this.roleFor(meeting, user)) !== 'host') {
      throw new ForbiddenException(
        'فقط مدرس یا مدیر می‌تواند اخراج کاربر را لغو کند.',
      );
    }
    if (!identity) throw new BadRequestException('شناسهٔ کاربر الزامی است.');
    const next = this.bannedIdentities(meeting).filter((id) => id !== identity);
    await this.data.updateOne('meetings', String(meeting.id), {
      banned_identities: next,
    });
    return { ok: true, bannedIdentities: next };
  }

  /**
   * The teacher's controls inside the room. Every one of them is a request to
   * the API rather than something the browser does directly, because the RoomKit
   * key is what makes them possible and it never leaves this process.
   *
   * `speak` opens a student's microphone, `camera` their video, and `silence`
   * takes both away. The grant is stored on the meeting, so every later token
   * carries it, and is pushed to the live connection through RoomKit's
   * permissions endpoint — the student's browser hears about it from LiveKit
   * and stays in the room. Only when RoomKit cannot apply it live (an older
   * deployment, or a blip) does the answer say `reconnect: true`, and the
   * student picks the grant up by coming back through the door.
   */
  async moderate(
    slug: string,
    identity: string,
    action: ModerationAction,
    user: AuthenticatedUser,
  ) {
    const meeting = await this.requireMeeting(slug);
    if ((await this.roleFor(meeting, user)) !== 'host') {
      throw new ForbiddenException(
        'فقط مدرس یا مدیر می‌تواند جلسه را مدیریت کند.',
      );
    }
    if (!identity) throw new BadRequestException('شناسهٔ کاربر الزامی است.');
    if (identity === `u-${user.id}`)
      throw new BadRequestException('این کار روی خودتان معنا ندارد.');

    if (action === 'remove') return this.ban(slug, identity, user);

    if (action === 'mute') {
      // Best effort for the same reason `ban` is: an older RoomKit may not have
      // the endpoint, and the client-side ask still lands over the data channel.
      const muted = await this.roomkit(
        'POST',
        `/api/v1/rooms/${encodeURIComponent(this.roomName(slug))}/participants/${encodeURIComponent(identity)}/mute`,
      )
        .then(() => true)
        .catch(() => false);
      return { ok: true, muted };
    }

    const grant = (list: string[], add: boolean) =>
      add
        ? [...new Set([...list, identity])]
        : list.filter((id) => id !== identity);
    const speakers =
      action === 'camera'
        ? this.speakerIdentities(meeting)
        : grant(this.speakerIdentities(meeting), action === 'speak');
    const cameras =
      action === 'speak'
        ? this.cameraIdentities(meeting)
        : grant(this.cameraIdentities(meeting), action === 'camera');
    await this.data.updateOne('meetings', String(meeting.id), {
      speaker_identities: speakers,
      camera_identities: cameras,
    });

    // The same answer `join` would give this person now, so the live
    // connection and the next token never disagree. A silenced student loses
    // publishing even where the meeting lets everyone publish by default.
    const sources =
      action === 'silence'
        ? []
        : this.publishSources(
            {
              ...meeting,
              speaker_identities: speakers,
              camera_identities: cameras,
            },
            'attendee',
            identity,
          );
    const live = await this.roomkit(
      'POST',
      `/api/v1/rooms/${encodeURIComponent(this.roomName(slug))}/participants/${encodeURIComponent(identity)}/permissions`,
      sources === null
        ? { canPublish: true }
        : sources.length
          ? { canPublish: true, sources }
          : { canPublish: false },
    )
      .then(() => true)
      .catch(() => false);

    if (!live && action === 'silence') {
      await this.roomkit(
        'POST',
        `/api/v1/rooms/${encodeURIComponent(this.roomName(slug))}/participants/${encodeURIComponent(identity)}/mute`,
      ).catch(() => undefined);
    }
    return {
      ok: true,
      speakerIdentities: speakers,
      cameraIdentities: cameras,
      reconnect: !live,
    };
  }

  /**
   * Turns time-in-the-room into a real attendance record. Deliberately explicit
   * — the teacher presses a button — because this writes to the same
   * `AttendanceRecord` table roll-call does, and overwriting a teacher's own
   * roll-call from a background job would be a surprise.
   *
   * Leave times come from RoomKit's webhook (`/roomkit/events`) when it is
   * configured; `presenceMinutes` clamps a still-open row only as the fallback
   * for when it is not.
   */
  async attendancePreview(
    slug: string,
    user: AuthenticatedUser,
    selectedPeriodId?: string,
  ) {
    const meeting = await this.requireMeeting(slug);
    if (!(await this.canTakeAttendance(meeting, user))) {
      throw new ForbiddenException(
        'فقط معلم این جلسه، کادر مدرسه و مدیران به حضور و غیاب دسترسی دارند.',
      );
    }
    const classIds = meetingClassIds(meeting);
    const periodId = await this.attendancePeriodId(meeting, selectedPeriodId);
    const periods = meeting.period_id
      ? null
      : await this.prisma.schoolPeriod.findMany({
          where: { isActive: true, kind: PeriodKind.CLASS },
          select: { id: true, name: true },
          orderBy: { sortOrder: 'asc' },
        });
    const roster = await this.rosterOf(meeting);
    const sessions = await this.sessionsOf(meeting);
    const now = Date.now();
    const windowStartMs = this.occurrenceWindowStart(meeting, now, sessions);
    const totals = this.sumPresenceMinutes(sessions, meeting, now);
    const onlineIds = new Set(
      sessions
        .filter((row) => row.user_id && this.isLive(row))
        .map((row) => String(row.user_id)),
    );
    const firstJoin = new Map<string, number>();
    for (const row of sessions) {
      if (!row.user_id) continue;
      const at = new Date(String(row.joined_at)).getTime();
      if (!Number.isFinite(at) || at < windowStartMs) continue;
      const id = String(row.user_id);
      const prev = firstJoin.get(id);
      if (prev === undefined || at < prev) firstJoin.set(id, at);
    }
    const rawStartMs = meeting.starts_at
      ? new Date(String(meeting.starts_at)).getTime()
      : NaN;
    const rawEndMs = meeting.ends_at
      ? new Date(String(meeting.ends_at)).getTime()
      : rawStartMs + OPEN_ENDED_SESSION_MS;
    const occStartMs = Number.isFinite(rawStartMs)
      ? currentOccurrence(rawStartMs, rawEndMs, meeting.weekly === true, now)
          .startsAt
      : NaN;
    const lateCutoffMs =
      Number.isFinite(occStartMs) && now - occStartMs <= STALE_SESSION_MS
        ? occStartMs + 10 * 60_000
        : NaN;
    const threshold = this.expectedMinutes(meeting) * PRESENT_RATIO;
    const date = new Date(
      String(
        meeting.starts_at ?? meeting.created_at ?? new Date().toISOString(),
      ),
    );
    date.setUTCHours(0, 0, 0, 0);
    // one register per class: a merged lesson is still each class's own period
    const saved = periodId
      ? (
          await this.prisma.attendanceSession.findMany({
            where: { classId: { in: classIds }, periodId, date },
            include: { records: true },
          })
        ).flatMap((session) => session.records)
      : [];
    const students = await this.prisma.user.findMany({
      where: { id: { in: [...roster.keys()] } },
      select: { id: true, fullName: true },
      orderBy: { fullName: 'asc' },
    });
    return {
      periods,
      students: students.map((student) => {
        const minutes = Math.round(totals.get(student.id) ?? 0);
        const online = onlineIds.has(student.id);
        const savedStatus = saved.find(
          (row) => row.studentId === student.id,
        )?.status;
        const joinedAt = firstJoin.get(student.id);
        const smartStatus = online
          ? Number.isFinite(lateCutoffMs) &&
            joinedAt !== undefined &&
            joinedAt > lateCutoffMs
            ? AttendanceStatus.LATE
            : AttendanceStatus.PRESENT
          : (totals.get(student.id) ?? 0) >= threshold
            ? AttendanceStatus.PRESENT
            : AttendanceStatus.ABSENT;
        return {
          ...student,
          minutes,
          online,
          status: savedStatus ?? smartStatus,
        };
      }),
    };
  }

  async syncAttendance(
    slug: string,
    user: AuthenticatedUser,
    records?: { studentId: string; status: AttendanceStatus }[],
    selectedPeriodId?: string,
  ) {
    const meeting = await this.requireMeeting(slug);
    if (!(await this.canTakeAttendance(meeting, user))) {
      throw new ForbiddenException(
        'فقط معلم این جلسه، کادر مدرسه و مدیران می‌توانند حضور و غیاب را ثبت کنند.',
      );
    }
    const classIds = meetingClassIds(meeting);
    const periodId = await this.attendancePeriodId(meeting, selectedPeriodId);
    if (!periodId)
      throw new BadRequestException(
        'برای ثبت حضور و غیاب، زنگ را انتخاب کنید.',
      );

    const roster = await this.rosterOf(meeting);
    const members = new Set(roster.keys());
    if (
      records &&
      (!Array.isArray(records) ||
        records.length !== members.size ||
        new Set(records.map((row) => row?.studentId)).size !== members.size ||
        records.some(
          (row) =>
            !row ||
            !members.has(row.studentId) ||
            !Object.values(AttendanceStatus).includes(row.status),
        ))
    ) {
      throw new BadRequestException(
        'فهرست حضور و غیاب باید همه دانش‌آموزان کلاس را بدون تکرار داشته باشد',
      );
    }
    const totals = await this.presenceMinutes(meeting);
    const threshold = this.expectedMinutes(meeting) * PRESENT_RATIO;
    const date = new Date(
      String(
        meeting.starts_at ?? meeting.created_at ?? new Date().toISOString(),
      ),
    );
    date.setUTCHours(0, 0, 0, 0);

    // Each class keeps its own register for the period, even when the lesson was merged.
    const sessions = await this.prisma.$transaction(async (tx) => {
      const written: { id: string; classId: string }[] = [];
      for (const classId of classIds) {
        const row = await tx.attendanceSession.upsert({
          where: { classId_periodId_date: { classId, periodId, date } },
          create: {
            classId,
            periodId,
            date,
            teacherId: user.role === Role.TEACHER ? user.id : null,
            createdById: user.id,
          },
          update: {},
        });
        const proposed = [...members]
          .filter((studentId) => roster.get(studentId) === classId)
          .map((studentId) => ({
            studentId,
            status:
              records?.find((item) => item.studentId === studentId)?.status ??
              ((totals.get(studentId) ?? 0) >= threshold
                ? AttendanceStatus.PRESENT
                : AttendanceStatus.ABSENT),
          }));
        const saved = await tx.attendanceRecord.findMany({
          where: { sessionId: row.id },
          select: { studentId: true, status: true },
        });
        for (const { studentId, status } of writableRecords(
          proposed,
          saved,
          user,
        )) {
          await tx.attendanceRecord.upsert({
            where: { sessionId_studentId: { sessionId: row.id, studentId } },
            create: {
              sessionId: row.id,
              studentId,
              status,
              note:
                user.role === Role.TEACHER
                  ? 'ثبت توسط معلم از کلاس آنلاین'
                  : 'ثبت توسط کادر از کلاس آنلاین',
              recordedById: user.id,
            },
            update: { status, recordedById: user.id, recordedAt: new Date() },
          });
        }
        written.push({ id: row.id, classId });
      }
      return written;
    });
    for (const session of sessions)
      await this.attendance.syncParentNotifications(
        session.id,
        session.classId,
        date,
      );
    return {
      sessionId: sessions[0]?.id,
      sessionIds: sessions.map((session) => session.id),
      students: members.size,
      present: records
        ? records.filter((row) => row.status === AttendanceStatus.PRESENT)
            .length
        : [...members].filter((id) => (totals.get(id) ?? 0) >= threshold)
            .length,
    };
  }

  private async canTakeAttendance(
    meeting: Row,
    user: AuthenticatedUser | null,
  ): Promise<boolean> {
    if (!user || audienceOf(meeting) !== 'classes') return false;
    const classIds = meetingClassIds(meeting);
    if (!classIds.length) return false;
    if (
      user.role === Role.STAFF ||
      user.role === Role.ADMIN ||
      user.role === Role.SUPER_ADMIN
    ) {
      return true;
    }
    if (user.role !== Role.TEACHER) return false;
    if (meeting.teacher_id) return meeting.teacher_id === user.id;
    const assigned = await teacherClassIds(this.prisma, user.id);
    return classIds.every((id) => assigned.has(id));
  }

  private async attendancePeriodId(
    meeting: Row,
    selectedPeriodId?: string,
  ): Promise<string | null> {
    if (meeting.period_id) return String(meeting.period_id);
    if (selectedPeriodId === undefined) return null;
    if (typeof selectedPeriodId !== 'string' || !selectedPeriodId.trim()) {
      throw new BadRequestException('زنگ انتخاب‌شده معتبر نیست.');
    }
    const period = await this.prisma.schoolPeriod.findFirst({
      where: { id: selectedPeriodId, isActive: true, kind: PeriodKind.CLASS },
      select: { id: true },
    });
    if (!period) throw new BadRequestException('زنگ انتخاب‌شده فعال نیست.');
    return period.id;
  }

  /**
   * Read-only post-class report for one meeting.
   * A class is considered ended strictly at the moment the teacher leaves/ends it
   * (never `ends_at`, never an automatic timeout). Strictly read-only: never writes
   * to manual attendance registers or triggers parent SMS notifications.
   */
  async classReport(
    slug: string,
    user: AuthenticatedUser,
  ): Promise<MeetingAttendanceReport> {
    this.assertCanReadReport(user);
    const meeting = await this.requireMeeting(slug);
    const [sessions, classes, subjects, roster] = await Promise.all([
      this.sessionsOf(meeting),
      this.data.findMany('classes', []),
      this.data.findMany('subjects', []),
      this.rosterOf(meeting),
    ]);
    const userIds = new Set<string>();
    if (meeting.teacher_id) userIds.add(String(meeting.teacher_id));
    for (const row of sessions) {
      if (row.user_id) userIds.add(String(row.user_id));
    }
    const users = userIds.size
      ? await this.prisma.user.findMany({
          where: { id: { in: [...userIds] } },
          select: { id: true, fullName: true, role: true },
        })
      : [];
    const usersById = new Map(users.map((u) => [u.id, u]));
    const classesById = new Map(
      classes.map((c) => [String(c.id), String(c.name ?? '')]),
    );
    const subjectsById = new Map(
      subjects.map((s) => [String(s.id), String(s.name ?? '')]),
    );
    return this.buildClassReport(
      meeting,
      sessions,
      usersById,
      classesById,
      subjectsById,
      roster,
    );
  }

  /**
   * Read-only list of post-class reports for ended class sessions.
   * Admins and school staff see all ended class sessions; teachers see their own.
   * Students and parents have no access.
   */
  async classReports(
    user: AuthenticatedUser,
  ): Promise<MeetingAttendanceReport[]> {
    this.assertCanReadReport(user);
    const [meetings, allSessions, classes, subjects] = await Promise.all([
      this.data.findMany('meetings', []),
      this.data.findMany('meeting_sessions', []),
      this.data.findMany('classes', []),
      this.data.findMany('subjects', []),
    ]);

    const sessionsByMeeting = new Map<string, Row[]>();
    for (const row of allSessions) {
      const id = String(row.meeting_id ?? '');
      if (!id) continue;
      const list = sessionsByMeeting.get(id);
      if (list) list.push(row);
      else sessionsByMeeting.set(id, [row]);
    }

    const eligibleMeetings = meetings.filter((meeting) => {
      if (audienceOf(meeting) !== 'classes') return false;
      if (user.role === Role.TEACHER) {
        if (meeting.teacher_id === user.id) return true;
        const rows = sessionsByMeeting.get(String(meeting.id)) ?? [];
        return rows.some(
          (row) =>
            String(row.user_id ?? '') === user.id &&
            row.observer !== true &&
            (row.role === 'host' || row.role === 'presenter'),
        );
      }
      return true;
    });

    const userIds = new Set<string>();
    for (const meeting of eligibleMeetings) {
      if (meeting.teacher_id) userIds.add(String(meeting.teacher_id));
      for (const row of sessionsByMeeting.get(String(meeting.id)) ?? []) {
        if (row.user_id) userIds.add(String(row.user_id));
      }
    }

    const users = userIds.size
      ? await this.prisma.user.findMany({
          where: { id: { in: [...userIds] } },
          select: { id: true, fullName: true, role: true },
        })
      : [];
    const usersById = new Map(users.map((u) => [u.id, u]));
    const classesById = new Map(
      classes.map((c) => [String(c.id), String(c.name ?? '')]),
    );
    const subjectsById = new Map(
      subjects.map((s) => [String(s.id), String(s.name ?? '')]),
    );

    const reports: MeetingAttendanceReport[] = [];
    for (const meeting of eligibleMeetings) {
      const sessions = sessionsByMeeting.get(String(meeting.id)) ?? [];
      if (!sessions.length) continue;
      const report = this.buildClassReport(
        meeting,
        sessions,
        usersById,
        classesById,
        subjectsById,
      );
      if (report.ended) reports.push(report);
    }

    return reports.sort((a, b) =>
      String(b.endedAt ?? '').localeCompare(String(a.endedAt ?? '')),
    );
  }

  private assertCanReadReport(user: AuthenticatedUser): void {
    if (
      user.role !== Role.SUPER_ADMIN &&
      user.role !== Role.ADMIN &&
      !this.isSchoolStaff(user)
    ) {
      throw new ForbiddenException(
        'فقط کادر آموزشی و مدیران به گزارش کلاس دسترسی دارند.',
      );
    }
  }

  private buildClassReport(
    meeting: Row,
    sessions: Row[],
    usersById: Map<string, { id: string; fullName: string; role?: Role }>,
    classesById: Map<string, string>,
    subjectsById: Map<string, string>,
    roster?: Map<string, string>,
  ): MeetingAttendanceReport {
    const className =
      meetingClassIds(meeting)
        .map((id) => classesById.get(id) ?? null)
        .filter((name): name is string => !!name)
        .join('، ') || null;
    const subjectName = meeting.subject_id
      ? (subjectsById.get(String(meeting.subject_id)) ?? null)
      : null;

    // Identify the teacher's stays. When `teacher_id` is set, only that user's
    // non-observer stays count; otherwise fall back to TEACHER host/presenter stays.
    let teacherSessions: Row[];
    if (meeting.teacher_id) {
      const tid = String(meeting.teacher_id);
      teacherSessions = sessions.filter(
        (row) => row.observer !== true && String(row.user_id ?? '') === tid,
      );
    } else {
      const explicitTeacher = sessions.filter(
        (row) =>
          row.observer !== true &&
          (row.role === 'host' || row.role === 'presenter') &&
          !!row.user_id &&
          usersById.get(String(row.user_id))?.role === Role.TEACHER,
      );
      teacherSessions = explicitTeacher.length
        ? explicitTeacher
        : sessions.filter(
            (row) =>
              row.observer !== true && row.role === 'host' && !!row.user_id,
          );
    }

    const orderedTeacher = teacherSessions
      .map((row) => ({
        row,
        joinedMs: new Date(String(row.joined_at)).getTime(),
        leftMs: row.left_at ? new Date(String(row.left_at)).getTime() : NaN,
      }))
      .filter((item) => Number.isFinite(item.joinedMs))
      .sort((a, b) => {
        if (a.joinedMs !== b.joinedMs) return a.joinedMs - b.joinedMs;
        // An open stay (no left_at) sorts after a closed stay with the same join time.
        if (!Number.isFinite(a.leftMs) && Number.isFinite(b.leftMs)) return 1;
        if (Number.isFinite(a.leftMs) && !Number.isFinite(b.leftMs)) return -1;
        return (a.leftMs || 0) - (b.leftMs || 0);
      });

    const latest = orderedTeacher[orderedTeacher.length - 1] ?? null;
    const teacherId = meeting.teacher_id
      ? String(meeting.teacher_id)
      : latest?.row.user_id
        ? String(latest.row.user_id)
        : null;
    const teacherName =
      (teacherId ? usersById.get(teacherId)?.fullName : null) ??
      (latest?.row.display_name ? String(latest.row.display_name) : null) ??
      (meeting.host_name ? String(meeting.host_name) : null);

    const base: MeetingAttendanceReport = {
      meetingId: String(meeting.id),
      slug: String(meeting.slug),
      title: String(meeting.title ?? ''),
      className,
      subjectName,
      teacherId,
      teacherName,
      ended: false,
      startedAt: null,
      endedAt: null,
      durationMinutes: null,
      students: [],
    };

    if (!latest) return base;

    // Group consecutive teacher stays into sittings so a weekly/reused meeting
    // reports only the latest sitting rather than summing previous weeks.
    let sittingStartIdx = orderedTeacher.length - 1;
    while (sittingStartIdx > 0) {
      const prev = orderedTeacher[sittingStartIdx - 1];
      const curr = orderedTeacher[sittingStartIdx];
      const prevEnd = Number.isFinite(prev.leftMs)
        ? prev.leftMs
        : prev.joinedMs;
      if (curr.joinedMs - prevEnd <= STALE_SESSION_MS) {
        sittingStartIdx -= 1;
      } else {
        break;
      }
    }
    const sitting = orderedTeacher.slice(sittingStartIdx);
    const startedAtMs = sitting[0].joinedMs;

    // Session end is strictly the moment the teacher leaves/ends it — never `ends_at`,
    // never an automatic timeout when `left_at` is still null.
    if (!Number.isFinite(latest.leftMs)) {
      return { ...base, startedAt: new Date(startedAtMs).toISOString() };
    }

    const endedAtMs = Math.max(
      latest.leftMs,
      ...sitting.map((item) =>
        Number.isFinite(item.leftMs) ? item.leftMs : latest.leftMs,
      ),
    );
    const prevSittingEndMs =
      sittingStartIdx > 0
        ? (() => {
            const prev = orderedTeacher[sittingStartIdx - 1];
            return Number.isFinite(prev.leftMs) ? prev.leftMs : prev.joinedMs;
          })()
        : -Infinity;
    const windowStartMs = this.sittingWindowStart(
      meeting,
      startedAtMs,
      prevSittingEndMs,
    );

    const studentStays = new Map<
      string,
      {
        intervals: [number, number][];
        firstJoinedMs: number;
        fallbackName: string;
      }
    >();
    for (const row of sessions) {
      if (!row.user_id || row.observer === true || row.role !== 'attendee')
        continue;
      const uid = String(row.user_id);
      if (uid === teacherId) continue;
      const userRecord = usersById.get(uid);
      const isStudent =
        userRecord?.role !== undefined
          ? userRecord.role === Role.STUDENT
          : (roster?.has(uid) ?? false);
      if (!isStudent) continue;

      const from = new Date(String(row.joined_at)).getTime();
      // Ignore stale stays from previous days/sittings (even if their `left_at` is null
      // or was stamped days later when the room finished).
      if (!Number.isFinite(from) || from < windowStartMs || from >= endedAtMs)
        continue;
      const rawTo = row.left_at
        ? new Date(String(row.left_at)).getTime()
        : endedAtMs;
      const to = Math.min(
        Number.isFinite(rawTo) ? rawTo : endedAtMs,
        endedAtMs,
      );
      // Measure presence within the actual class span [startedAtMs, endedAtMs] so
      // early-join waiting time never pushes a student past the class duration.
      const spanFrom = Math.max(from, startedAtMs);
      if (to < spanFrom) continue;

      const entry = studentStays.get(uid);
      const displayName = String(row.display_name ?? '').trim();
      if (entry) {
        entry.intervals.push([spanFrom, to]);
        if (from < entry.firstJoinedMs) entry.firstJoinedMs = from;
        if (displayName) entry.fallbackName = displayName;
      } else {
        studentStays.set(uid, {
          intervals: [[spanFrom, to]],
          firstJoinedMs: from,
          fallbackName: displayName,
        });
      }
    }

    const students: MeetingReportStudent[] = [...studentStays.entries()]
      .map(([studentId, { intervals, firstJoinedMs, fallbackName }]) => {
        const merged = mergeIntervals(intervals);
        const totalMs = merged.reduce(
          (sum, [start, end]) => sum + (end - start),
          0,
        );
        return {
          studentId,
          fullName:
            usersById.get(studentId)?.fullName || fallbackName || studentId,
          minutes: Math.round(totalMs / 60_000),
          firstJoinedAt: new Date(firstJoinedMs).toISOString(),
          lastLeftAt: new Date(merged[merged.length - 1][1]).toISOString(),
          sessionsCount: intervals.length,
        };
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'fa'));

    return {
      ...base,
      ended: true,
      startedAt: new Date(startedAtMs).toISOString(),
      endedAt: new Date(endedAtMs).toISOString(),
      durationMinutes: Math.max(
        0,
        Math.round((endedAtMs - startedAtMs) / 60_000),
      ),
      students,
    };
  }

  /**
   * Recording is host-only and proxied: the RoomKit API key never leaves the
   * API, so the teacher's browser asks us and we ask RoomKit.
   */
  async recording(
    slug: string,
    action: 'start' | 'stop' | 'list',
    user: AuthenticatedUser,
  ) {
    const meeting = await this.requireMeeting(slug);
    if ((await this.roleFor(meeting, user)) !== 'host') {
      throw new ForbiddenException(
        'فقط مدرس یا مدیر می‌تواند ضبط را کنترل کند.',
      );
    }
    const base = `/api/v1/rooms/${encodeURIComponent(this.roomName(slug))}/recordings`;
    if (action === 'list') return this.roomkit('GET', base);
    if (action === 'stop') return this.roomkit('POST', `${base}/stop`);
    return this.roomkit('POST', base, { startedBy: `u-${user.id}` });
  }

  /**
   * The archive, scoped to the caller. Staff see everything; a student sees the
   * classes they are enrolled in and a parent sees their children's — filtered
   * here rather than in the client, and deliberately not through `/data/query`,
   * which would hand any signed-in user the whole table.
   */
  async recordings(user: AuthenticatedUser) {
    const rows = await this.data.findMany('meeting_recordings', [
      { column: 'status', operator: 'eq', value: 'complete' },
    ]);
    const staff =
      user.role === Role.SUPER_ADMIN ||
      user.role === Role.ADMIN ||
      this.isSchoolStaff(user);
    const visible = staff ? rows : await this.filterToOwnClasses(rows, user);

    const now = Date.now();
    return visible
      .filter(
        (row) =>
          !row.expires_at || new Date(String(row.expires_at)).getTime() > now,
      )
      .sort((a, b) =>
        String(b.recorded_at).localeCompare(String(a.recorded_at)),
      )
      .map((row) => ({
        id: row.id,
        title: row.title,
        meetingSlug: row.meeting_slug,
        classId: row.class_id,
        subjectId: row.subject_id,
        durationSeconds: row.duration_seconds,
        recordedAt: row.recorded_at,
        playbackUrl: row.playback_url,
        allowDownload: row.allow_download === true,
      }));
  }

  /**
   * The lesson's material after the lesson. Scoped exactly like `recordings`:
   * staff see everything, a student sees their own classes and a parent their
   * children's. A file the teacher closed downloads on is listed but not
   * fetchable — `fileContent` is the one that decides that, not this.
   */
  async fileArchive(user: AuthenticatedUser) {
    const rows = await this.data.findMany('meeting_files', []);
    const staff =
      user.role === Role.SUPER_ADMIN ||
      user.role === Role.ADMIN ||
      this.isSchoolStaff(user);
    const visible = staff ? rows : await this.filterToOwnClasses(rows, user);
    return visible
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .map((row) => ({
        ...this.fileView(row),
        meetingSlug: row.meeting_slug,
        classId: row.class_id,
        subjectId: row.subject_id,
      }));
  }

  private async filterToOwnClasses(
    rows: Row[],
    user: AuthenticatedUser,
  ): Promise<Row[]> {
    const studentIds =
      user.role === Role.PARENT ? await this.childIds(user.id) : [user.id];
    const students = await this.data.findMany('profiles', [
      { column: 'id', operator: 'in', value: studentIds },
    ]);
    const myClasses = new Set(
      students.flatMap((row) => (row.class_id ? [String(row.class_id)] : [])),
    );
    // A recording with no class is a webinar — it belongs to nobody's roster,
    // so it is not something a student gets by default. Nor is a parents' meeting.
    return rows.filter(
      (row) =>
        meetingClassIds(row).some((id) => myClasses.has(id)) &&
        !(user.role === Role.STUDENT && row.audience === 'parents'),
    );
  }

  /**
   * Deletes both halves — the row here and the file at RoomKit. RoomKit first,
   * because a row pointing at a file that is gone is recoverable and an
   * orphaned file nobody has a row for is not.
   */
  async deleteRecording(id: string, user: AuthenticatedUser) {
    if (user.role !== Role.SUPER_ADMIN && user.role !== Role.ADMIN) {
      throw new ForbiddenException('فقط مدیر می‌تواند ضبط را حذف کند.');
    }
    const row = await this.data.findOne('meeting_recordings', [
      { column: 'id', operator: 'eq', value: id },
    ]);
    if (!row) throw new NotFoundException('ضبط پیدا نشد.');
    await this.roomkit(
      'DELETE',
      `/api/v1/recordings/${encodeURIComponent(String(row.recording_id))}`,
    ).catch(() => undefined);
    await this.data.deleteOne('meeting_recordings', id);
    return { ok: true };
  }

  async admin(body: Row, user: AuthenticatedUser) {
    if (body.action === 'usage') {
      if (user.role !== Role.SUPER_ADMIN) {
        throw new ForbiddenException(
          'فقط مدیر کل سامانه می‌تواند مصرف کل سرویس را ببیند.',
        );
      }
      if (user.isDemo && !this.config.get<string>('ROOMKIT_API_KEY')) {
        return {
          planMode: 'unlimited',
          includedUnits: 0,
          usedUnits: 0,
          creditLimitUnits: 0,
          remainingUnits: null,
        };
      }
      return this.roomkit('GET', '/api/v1/usage');
    }
    if (body.action === 'create') return this.create(body, user.id);
    if (body.action === 'update') return this.update(body);
    if (body.action === 'delete') return this.remove(body);
    throw new BadRequestException('action نامعتبر است.');
  }

  // ---------------------------------------------------------------- roles

  /**
   * Teaching staff and the office staff beside them. A `STAFF` account is invited to
   * the staff meetings and the parents' meetings exactly as a teacher is; hosting is
   * still decided by `teacher_id`, so being staff does not take a lesson over.
   */
  private isSchoolStaff(user: AuthenticatedUser): boolean {
    return user.role === Role.TEACHER || user.role === Role.STAFF;
  }

  /**
   * Online class sessions that are live now or start within the week, for the caller's
   * own panel: a teacher's own sessions, every online class for school staff (`STAFF`),
   * the staff meetings they are invited to and every parents' meeting; a student's
   * class's lessons; the parents' meetings of a parent's children's classes. Admins
   * manage every meeting on «جلسات» and get nothing here.
   */
  async myClassSessions(user: AuthenticatedUser) {
    let mine: (meeting: Row) => boolean;
    if (this.isSchoolStaff(user)) {
      mine = (meeting) =>
        meeting.teacher_id === user.id ||
        (user.role === Role.STAFF && audienceOf(meeting) === 'classes') ||
        audienceOf(meeting) === 'parents' ||
        (audienceOf(meeting) === 'staff' &&
          staffIds(meeting).includes(user.id));
    } else if (user.role === Role.STUDENT || user.role === Role.PARENT) {
      // a parent is called to the parents' meetings, not to sit in the child's lessons
      const wanted = user.role === Role.PARENT ? 'parents' : 'classes';
      const studentIds =
        user.role === Role.PARENT ? await this.childIds(user.id) : [user.id];
      const students = studentIds.length
        ? await this.data.findMany('profiles', [
            { column: 'id', operator: 'in', value: studentIds },
          ])
        : [];
      const classIds = new Set(
        students.flatMap((row) => (row.class_id ? [String(row.class_id)] : [])),
      );
      mine = (meeting) =>
        audienceOf(meeting) === wanted &&
        meetingClassIds(meeting).some((id) => classIds.has(id));
    } else {
      return [];
    }

    const now = Date.now();
    const [meetings, classes, subjects] = await Promise.all([
      this.data.findMany('meetings', []),
      this.data.findMany('classes', []),
      this.data.findMany('subjects', []),
    ]);
    const nameOf = (rows: Row[], id: unknown) =>
      id ? ((rows.find((row) => row.id === id)?.name as string) ?? null) : null;

    return meetings
      .filter(
        (meeting) => meeting.is_active && meeting.starts_at && mine(meeting),
      )
      .flatMap((meeting) => {
        const rawStart = new Date(String(meeting.starts_at)).getTime();
        const rawEnd = meeting.ends_at
          ? new Date(String(meeting.ends_at)).getTime()
          : rawStart + OPEN_ENDED_SESSION_MS;
        const { startsAt, endsAt } = currentOccurrence(
          rawStart,
          rawEnd,
          meeting.weekly === true,
          now,
        );
        if (
          !Number.isFinite(startsAt) ||
          endsAt <= now ||
          startsAt > now + UPCOMING_WINDOW_MS
        )
          return [];
        const early = Number(meeting.early_join_minutes ?? 10) * 60_000;
        const hosting =
          this.isSchoolStaff(user) &&
          (meeting.teacher_id === user.id || audienceOf(meeting) === 'classes');
        return [
          {
            id: String(meeting.id),
            slug: String(meeting.slug),
            title: String(meeting.title ?? ''),
            className:
              meetingClassIds(meeting)
                .map((id) => nameOf(classes, id))
                .filter(Boolean)
                .join('، ') || null,
            subjectName: nameOf(subjects, meeting.subject_id),
            audience: audienceOf(meeting),
            startsAt: new Date(startsAt).toISOString(),
            endsAt: meeting.ends_at ? new Date(endsAt).toISOString() : null,
            weekly: meeting.weekly === true,
            live: startsAt <= now,
            // A teacher may open their own room any time; everyone else — students, parents,
            // and teachers coming to a staff or parents' meeting — from the early-join window.
            canJoin: hosting || now >= startsAt - early,
          },
        ];
      })
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }

  private async roleFor(
    meeting: Row,
    user: AuthenticatedUser,
  ): Promise<MeetingRole> {
    if (user.role === Role.SUPER_ADMIN || user.role === Role.ADMIN)
      return 'host';
    if (audienceOf(meeting) === 'parents') {
      // The school's teachers all may come; the children may not.
      if (this.isSchoolStaff(user))
        return meeting.teacher_id === user.id ? 'host' : 'presenter';
      if (user.role !== Role.PARENT)
        throw new ForbiddenException('این جلسه ویژهٔ اولیا و مربیان است.');
      const members = await this.rosterOf(meeting);
      if (!(await this.childIds(user.id)).some((id) => members.has(id)))
        throw new ForbiddenException('فرزند شما در کلاس‌های این جلسه نیست.');
      return 'attendee';
    }
    if (isStaffMeeting(meeting)) {
      // The principal runs it with the teachers they invited; one may be named its host.
      if (!this.isSchoolStaff(user))
        throw new ForbiddenException('این جلسه ویژهٔ کادر مدرسه است.');
      if (meeting.teacher_id === user.id) return 'host';
      if (!staffIds(meeting).includes(user.id))
        throw new ForbiddenException('شما به این جلسه دعوت نشده‌اید.');
      return 'attendee';
    }
    if (this.isSchoolStaff(user)) {
      return !meeting.teacher_id || meeting.teacher_id === user.id
        ? 'host'
        : 'presenter';
    }
    if (!meetingClassIds(meeting).length) return 'attendee';
    if (user.role === Role.STUDENT) {
      if (!(await this.rosterOf(meeting)).has(user.id))
        throw new ForbiddenException('شما در این کلاس ثبت‌نام نشده‌اید.');
      return 'attendee';
    }
    if (user.role === Role.PARENT) {
      const children = await this.childIds(user.id);
      const members = await this.rosterOf(meeting);
      if (!children.some((id) => members.has(id)))
        throw new ForbiddenException('فرزند شما در این کلاس نیست.');
      return 'attendee';
    }
    return 'attendee';
  }

  private guestRole(
    meeting: Row,
    body: { passcode?: string },
    ip: string,
  ): MeetingRole {
    if (meeting.allow_guests === false)
      throw new ForbiddenException(
        'برای ورود به این کلاس باید با حساب کاربری خود وارد شوید.',
      );
    const schoolId = getCurrentSchoolId() ?? 'default';
    const key = `${schoolId}:${ip}:${String(meeting.slug)}`;
    const entry = this.attempts.get(key);
    if (
      entry &&
      entry.until > Date.now() &&
      entry.count >= GUEST_ATTEMPT_LIMIT
    ) {
      throw new ForbiddenException(
        'تلاش‌های ناموفق زیاد بود. چند دقیقه دیگر دوباره تلاش کنید.',
      );
    }
    if (!body.passcode || meeting.passcode !== body.passcode) {
      const count = entry && entry.until > Date.now() ? entry.count + 1 : 1;
      this.attempts.set(key, {
        count,
        until: Date.now() + GUEST_ATTEMPT_WINDOW_MS,
      });
      throw new ForbiddenException('جلسه پیدا نشد یا رمز اشتباه است.');
    }
    this.attempts.delete(key);
    return 'guest';
  }

  /**
   * What this person may send: `null` for everything, otherwise the sources the
   * teacher granted them one by one — an empty list is a listener.
   */
  private publishSources(
    meeting: Row,
    role: MeetingRole,
    identity: string,
  ): PublishSource[] | null {
    if (role === 'host' || role === 'presenter') return null;
    if (this.everyoneMayPublish(meeting)) return null;
    const sources: PublishSource[] = [];
    if (this.speakerIdentities(meeting).includes(identity))
      sources.push('microphone');
    if (this.cameraIdentities(meeting).includes(identity))
      sources.push('camera');
    return sources;
  }

  /**
   * The teacher's leave to speak or show video belongs to one sitting, not to
   * the meeting for good: a student allowed once would otherwise walk into
   * every later lesson already able to open their mic and camera. It survives
   * only a join that follows straight on from a stay — the rejoin a grant
   * forces, a refresh, another tab still open.
   */
  private async expireGrant(meeting: Row, identity: string): Promise<Row> {
    const granted =
      this.speakerIdentities(meeting).includes(identity) ||
      this.cameraIdentities(meeting).includes(identity);
    if (!granted) return meeting;
    const stays = (await this.sessionsOf(meeting)).filter(
      (row) => row.identity === identity,
    );
    const sameSitting = stays.some(
      (row) =>
        this.isLive(row) ||
        (!!row.left_at &&
          Date.now() - new Date(String(row.left_at)).getTime() <
            GRANT_GRACE_MS),
    );
    return sameSitting ? meeting : this.revokeGrant(meeting, identity);
  }

  private async revokeGrant(meeting: Row, identity: string): Promise<Row> {
    const speakers = this.speakerIdentities(meeting);
    const cameras = this.cameraIdentities(meeting);
    if (!speakers.includes(identity) && !cameras.includes(identity))
      return meeting;
    const change = {
      speaker_identities: speakers.filter((id) => id !== identity),
      camera_identities: cameras.filter((id) => id !== identity),
    };
    await this.data.updateOne('meetings', String(meeting.id), change);
    return { ...meeting, ...change };
  }

  private everyoneMayPublish(meeting: Row): boolean {
    // A plain webinar has no roster and behaves as it always did: everyone may publish.
    if (meeting.student_can_publish === undefined) return !meeting.class_id;
    return meeting.student_can_publish === true;
  }

  private speakerIdentities(meeting: Row): string[] {
    return Array.isArray(meeting.speaker_identities)
      ? meeting.speaker_identities.map(String)
      : [];
  }

  private cameraIdentities(meeting: Row): string[] {
    return Array.isArray(meeting.camera_identities)
      ? meeting.camera_identities.map(String)
      : [];
  }

  private assertJoinWindow(meeting: Row, role: MeetingRole): void {
    if (role === 'host' || role === 'presenter' || !meeting.starts_at) return;
    const early = Number(meeting.early_join_minutes ?? 10);
    const rawStart = new Date(String(meeting.starts_at)).getTime();
    const rawEnd = meeting.ends_at
      ? new Date(String(meeting.ends_at)).getTime()
      : rawStart + OPEN_ENDED_SESSION_MS;
    const { startsAt } = currentOccurrence(
      rawStart,
      rawEnd,
      meeting.weekly === true,
      Date.now(),
    );
    const opensAt = startsAt - early * 60_000;
    if (Number.isFinite(opensAt) && Date.now() < opensAt) {
      throw new ForbiddenException(
        audienceOf(meeting) === 'classes'
          ? 'هنوز زمان ورود به کلاس نرسیده است.'
          : 'هنوز زمان ورود به جلسه نرسیده است.',
      );
    }
  }

  private bannedIdentities(meeting: Row): string[] {
    return Array.isArray(meeting.banned_identities)
      ? meeting.banned_identities.map(String)
      : [];
  }

  // ------------------------------------------------------------- presence

  private sessionsOf(meeting: Row) {
    return this.data.findMany('meeting_sessions', [
      { column: 'meeting_id', operator: 'eq', value: meeting.id },
    ]);
  }

  private isLive(row: Row): boolean {
    if (row.left_at) return false;
    return (
      Date.now() - new Date(String(row.joined_at)).getTime() < STALE_SESSION_MS
    );
  }

  /** minutes each user was connected, merged across overlapping stays in the current sitting. */
  private async presenceMinutes(meeting: Row): Promise<Map<string, number>> {
    return this.sumPresenceMinutes(await this.sessionsOf(meeting), meeting);
  }

  private sumPresenceMinutes(
    sessions: Row[],
    meeting?: Row,
    now = Date.now(),
  ): Map<string, number> {
    const windowStartMs = meeting
      ? this.occurrenceWindowStart(meeting, now, sessions)
      : -Infinity;
    const staysByUser = new Map<string, [number, number][]>();
    for (const row of sessions) {
      if (!row.user_id) continue;
      const from = new Date(String(row.joined_at)).getTime();
      if (!Number.isFinite(from) || from < windowStartMs) continue;
      const rawTo = row.left_at
        ? new Date(String(row.left_at)).getTime()
        : Math.min(now, from + STALE_SESSION_MS);
      // Cap even a recorded `left_at` at `from + STALE_SESSION_MS` so an abandoned row
      // closed days later by `room_finished` cannot inflate presence to multi-day totals.
      const to = Math.min(
        Number.isFinite(rawTo) ? rawTo : now,
        from + STALE_SESSION_MS,
      );
      if (!Number.isFinite(to) || to <= from) continue;
      const id = String(row.user_id);
      const list = staysByUser.get(id);
      if (list) list.push([from, to]);
      else staysByUser.set(id, [[from, to]]);
    }
    const totals = new Map<string, number>();
    for (const [id, intervals] of staysByUser.entries()) {
      const merged = mergeIntervals(intervals);
      const totalMs = merged.reduce(
        (sum, [start, end]) => sum + (end - start),
        0,
      );
      totals.set(id, totalMs / 60_000);
    }
    return totals;
  }

  /**
   * Earliest join timestamp that can belong to a sitting starting at `startedAtMs`.
   * Allows the meeting's early-join buffer (and a late teacher when `starts_at` is
   * within `STALE_SESSION_MS`), while excluding abandoned rows from earlier days.
   */
  private sittingWindowStart(
    meeting: Row,
    startedAtMs: number,
    prevSittingEndMs: number,
  ): number {
    const earlyJoinMs =
      Math.max(Number(meeting.early_join_minutes ?? 10) || 0, 15) * 60_000;
    let earliest = startedAtMs - earlyJoinMs;
    if (meeting.starts_at) {
      const rawStart = new Date(String(meeting.starts_at)).getTime();
      if (Number.isFinite(rawStart)) {
        const occStart =
          meeting.weekly === true && startedAtMs >= rawStart
            ? rawStart +
              Math.floor((startedAtMs - rawStart) / WEEK_MS) * WEEK_MS
            : rawStart;
        if (
          occStart <= startedAtMs &&
          startedAtMs - occStart <= STALE_SESSION_MS
        ) {
          earliest = Math.min(earliest, occStart - earlyJoinMs);
        }
      }
    }
    return Math.max(prevSittingEndMs, earliest, startedAtMs - STALE_SESSION_MS);
  }

  /** Earliest join timestamp for the active/latest occurrence of a meeting. */
  private occurrenceWindowStart(
    meeting: Row,
    now: number,
    sessions?: Row[],
  ): number {
    const earlyJoinMs =
      Math.max(Number(meeting.early_join_minutes ?? 10) || 0, 15) * 60_000;
    if (!meeting.starts_at) {
      return this.hasRecentSession(sessions, now)
        ? now - STALE_SESSION_MS
        : -Infinity;
    }
    const rawStart = new Date(String(meeting.starts_at)).getTime();
    if (!Number.isFinite(rawStart)) return -Infinity;
    const occStart =
      meeting.weekly === true && now >= rawStart - earlyJoinMs
        ? rawStart +
          Math.floor((now - (rawStart - earlyJoinMs)) / WEEK_MS) * WEEK_MS
        : rawStart;
    const windowStart = occStart - earlyJoinMs;
    // If the scheduled start is still in the future (e.g. room opened early),
    // do not drop live sessions that are already active now.
    if (windowStart > now) {
      return now - STALE_SESSION_MS;
    }
    // For a reused non-weekly meeting with an older `starts_at`, scope active
    // sittings to the recent window so prior-day stays are not summed in.
    if (
      meeting.weekly !== true &&
      now - windowStart > STALE_SESSION_MS &&
      this.hasRecentSession(sessions, now)
    ) {
      return now - STALE_SESSION_MS;
    }
    return windowStart;
  }

  private hasRecentSession(sessions: Row[] | undefined, now: number): boolean {
    if (!sessions?.length) return false;
    return sessions.some((row) => {
      const joinedMs = new Date(String(row.joined_at)).getTime();
      return (
        Number.isFinite(joinedMs) &&
        joinedMs <= now &&
        now - joinedMs < STALE_SESSION_MS
      );
    });
  }

  private expectedMinutes(meeting: Row): number {
    if (meeting.starts_at && meeting.ends_at) {
      const span =
        (new Date(String(meeting.ends_at)).getTime() -
          new Date(String(meeting.starts_at)).getTime()) /
        60_000;
      if (Number.isFinite(span) && span > 0) return span;
    }
    return 45;
  }

  /** Every student the meeting admits, each mapped to their own class. */
  private async rosterOf(meeting: Row): Promise<Map<string, string>> {
    const classIds = meetingClassIds(meeting);
    if (!classIds.length) return new Map();
    const rows = await this.data.findMany('profiles', [
      { column: 'class_id', operator: 'in', value: classIds },
      { column: 'role', operator: 'eq', value: 'student' },
    ]);
    return new Map(rows.map((row) => [String(row.id), String(row.class_id)]));
  }

  private async childIds(parentId: string): Promise<string[]> {
    const rows = await this.data.findMany('parent_students', [
      { column: 'parent_id', operator: 'eq', value: parentId },
    ]);
    return rows.map((row) => String(row.student_id));
  }

  private async requireMeeting(slug: string): Promise<Row> {
    const meeting = await this.data.findOne('meetings', [
      { column: 'slug', operator: 'eq', value: slug },
    ]);
    if (!meeting) throw new NotFoundException('جلسه پیدا نشد.');
    return meeting;
  }

  // ---------------------------------------------------------------- admin

  private validate(body: Row): void {
    if (typeof body.slug !== 'string' || !/^[a-zA-Z0-9-]+$/.test(body.slug)) {
      throw new BadRequestException(
        'شناسهٔ جلسه فقط می‌تواند حرف انگلیسی، رقم و خط تیره داشته باشد.',
      );
    }
    if (isReservedMeetingSlug(body.slug)) {
      throw new BadRequestException(
        'قالب شناسهٔ جلسه با پیشوند رزروشدهٔ سامانه تداخل دارد.',
      );
    }
    if (typeof body.title !== 'string' || !body.title.trim())
      throw new BadRequestException('عنوان جلسه الزامی است.');
    if (typeof body.passcode !== 'string' || body.passcode.length < 4)
      throw new BadRequestException('رمز جلسه حداقل ۴ نویسه است.');
    if (body.audience === 'staff' && !requestedIds(body.staffIds).length) {
      throw new BadRequestException('دست‌کم یک معلم را برای جلسه انتخاب کنید.');
    }
    if (body.audience === 'parents' && !this.requestedClassIds(body).length) {
      throw new BadRequestException(
        'کلاس‌هایی را که اولیایشان دعوت‌اند انتخاب کنید.',
      );
    }
    if (
      body.startsAt &&
      body.endsAt &&
      String(body.endsAt) <= String(body.startsAt)
    ) {
      throw new BadRequestException('پایان کلاس باید بعد از شروع آن باشد.');
    }
  }

  private async create(body: Row, userId: string) {
    this.validate(body);
    await this.createRoom(body);
    try {
      return await this.data.insertOne(
        'meetings',
        this.record(body, { created_by: userId, is_active: true }),
      );
    } catch (error) {
      await this.roomkit(
        'DELETE',
        `/api/v1/rooms/${encodeURIComponent(this.roomName(String(body.slug)))}`,
      ).catch(() => undefined);
      throw error;
    }
  }

  private async update(body: Row) {
    this.validate(body);
    if (typeof body.id !== 'string')
      throw new BadRequestException('id الزامی است.');
    const existing = await this.data.findOne('meetings', [
      { column: 'id', operator: 'eq', value: body.id },
    ]);
    if (!existing) throw new NotFoundException('جلسه پیدا نشد.');
    if (existing.slug !== body.slug) {
      // A new slug is a new room: RoomKit cannot rename one.
      await this.roomkit(
        'DELETE',
        `/api/v1/rooms/${encodeURIComponent(this.roomName(String(existing.slug)))}`,
      ).catch(() => undefined);
      await this.createRoom(body);
    } else if (
      existing.passcode !== body.passcode ||
      existing.max_participants !== (body.maxParticipants ?? 20) ||
      existing.title !== body.title
    ) {
      // Edited in place, so a class in progress keeps going; a raised cap
      // applies from the next person who joins.
      await this.roomkit(
        'PATCH',
        `/api/v1/rooms/${encodeURIComponent(this.roomName(String(existing.slug)))}`,
        {
          name: body.title,
          passcode: body.passcode,
          maxParticipants: body.maxParticipants ?? 20,
        },
      );
    }
    return this.data.updateOne('meetings', body.id, this.record(body));
  }

  private async remove(body: Row) {
    if (typeof body.id !== 'string')
      throw new BadRequestException('id الزامی است.');
    const existing = await this.data.findOne('meetings', [
      { column: 'id', operator: 'eq', value: body.id },
    ]);
    if (!existing) throw new NotFoundException('جلسه پیدا نشد.');
    await this.roomkit(
      'DELETE',
      `/api/v1/rooms/${encodeURIComponent(this.roomName(String(existing.slug)))}`,
    ).catch(() => undefined);
    await this.data.deleteOne('meetings', body.id);
    return { ok: true };
  }

  private roomName(slug: string): string {
    return roomkitRoomName(slug, getCurrentSchoolId());
  }

  private scopedMeetingFilePath(path: string): string {
    const schoolId = getCurrentSchoolId();
    if (schoolId && path.startsWith('schools/')) {
      return this.storage.tenantPath(schoolId, path);
    }
    return path;
  }

  private createRoom(body: Row) {
    return this.roomkit('POST', '/api/v1/rooms', {
      slug: this.roomName(String(body.slug)),
      name: body.title,
      visibility: 'private',
      passcode: body.passcode,
      maxParticipants: body.maxParticipants ?? 20,
    });
  }

  /**
   * The classes the form sent: a list now, a single `classId` from an older client.
   * Ids reach `app_records` filters, so anything not shaped like one is dropped.
   */
  private requestedClassIds(body: Row): string[] {
    return requestedIds(
      Array.isArray(body.classIds)
        ? body.classIds
        : body.classId
          ? [body.classId]
          : [],
    );
  }

  private record(body: Row, extra: Row = {}): Row {
    // Only a class session is a lesson with a subject and a bell. A staff meeting has
    // no class either; a parents' meeting keeps its classes, to know whose parents.
    const audience =
      body.audience === 'staff' || body.audience === 'parents'
        ? body.audience
        : 'classes';
    const staff = audience === 'staff';
    const lesson = audience === 'classes';
    const classIds = staff ? [] : this.requestedClassIds(body);
    return {
      slug: body.slug,
      title: String(body.title).trim(),
      description: body.description || null,
      passcode: body.passcode,
      max_participants: body.maxParticipants ?? 20,
      host_name: body.hostName || null,
      scheduled_at: body.scheduledAt || null,
      audience,
      staff_ids: staff ? requestedIds(body.staffIds) : [],
      class_id: classIds[0] ?? null,
      class_ids: classIds,
      subject_id: lesson ? body.subjectId || null : null,
      teacher_id: body.teacherId || null,
      period_id: lesson ? body.periodId || null : null,
      starts_at: body.startsAt || null,
      ends_at: body.endsAt || null,
      weekly: body.weekly === true,
      early_join_minutes: Number(body.earlyJoinMinutes ?? 10),
      student_can_publish: body.studentCanPublish === true,
      allow_guests: body.allowGuests !== false,
      chat_mode: body.chatMode ?? 'everyone',
      updated_at: new Date().toISOString(),
      ...extra,
    };
  }

  private async roomkit<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const apiKey = this.config.get<string>('ROOMKIT_API_KEY');
    if (!apiKey)
      throw new BadGatewayException('ROOMKIT_API_KEY تنظیم نشده است.');
    const baseUrl =
      this.config.get<string>('ROOMKIT_BASE_URL') ?? 'https://roomkit.ir';
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'X-Api-Key': apiKey,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 402)
      throw new HttpException(
        'اعتبار روم‌کیت تمام شده است. تا شارژ نشود جلسه‌ای برگزار نمی‌شود.',
        402,
      );
    // A full room (409) or a session past its time cap (410) is an answer for the
    // person joining, not an outage: pass RoomKit's own Persian message through so
    // the room app can show it instead of a gateway error that invites retries.
    if (response.status === 409 || response.status === 410) {
      throw new HttpException(
        await roomkitMessage(
          response,
          response.status === 409
            ? 'ظرفیت این کلاس تکمیل است.'
            : 'زمان این جلسه به پایان رسیده است.',
        ),
        response.status,
      );
    }
    if (!response.ok)
      throw new BadGatewayException(
        `روم‌کیت خطا داد (HTTP ${response.status})`,
      );
    return response.status === 204
      ? (null as T)
      : ((await response.json()) as T);
  }
}

/** Who the meeting is for; a row from before the field is a class session or webinar. */
function audienceOf(meeting: Row): 'classes' | 'staff' | 'parents' {
  return meeting.audience === 'staff' || meeting.audience === 'parents'
    ? meeting.audience
    : 'classes';
}

/** The school meeting its teachers (`audience: 'staff'`) rather than a class. */
function isStaffMeeting(meeting: Row): boolean {
  return audienceOf(meeting) === 'staff';
}

/** The teachers a staff meeting was called with. */
function staffIds(meeting: Row): string[] {
  return Array.isArray(meeting.staff_ids) ? meeting.staff_ids.map(String) : [];
}

/** Ids reach `app_records` filters, so anything not shaped like one is dropped. */
function requestedIds(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : [];
  return [
    ...new Set(
      list.filter(
        (id): id is string =>
          typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id),
      ),
    ),
  ];
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** For weekly recurring sessions, advance (startsAt, endsAt) by whole weeks to the current/next occurrence. */
function currentOccurrence(
  startsAt: number,
  endsAt: number,
  weekly: boolean,
  now: number,
): { startsAt: number; endsAt: number } {
  if (
    !weekly ||
    !Number.isFinite(startsAt) ||
    !Number.isFinite(endsAt) ||
    endsAt > now
  ) {
    return { startsAt, endsAt };
  }
  const weeks = Math.floor((now - endsAt) / WEEK_MS) + 1;
  return {
    startsAt: startsAt + weeks * WEEK_MS,
    endsAt: endsAt + weeks * WEEK_MS,
  };
}

/** RoomKit's own error text (Nest's `{ message }` body), or the fallback when it has none. */
async function roomkitMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  const body = (await response.json().catch(() => null)) as {
    message?: unknown;
  } | null;
  return typeof body?.message === 'string' && body.message.trim()
    ? body.message
    : fallback;
}

/** Merge overlapping [start, end] stays so two open tabs do not double-count presence time. */
function mergeIntervals(intervals: [number, number][]): [number, number][] {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of sorted) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) {
      if (end > last[1]) last[1] = end;
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}
