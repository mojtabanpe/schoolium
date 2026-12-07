import { DatePipe, NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { MeetingAttendanceReport } from '@schoolium/models';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideChartBar,
  lucideCircleHelp,
  lucideClipboardCheck,
  lucideHand,
  lucideLogOut,
  lucideMessageSquare,
  lucideMic,
  lucideMicOff,
  lucideMonitorUp,
  lucidePaperclip,
  lucidePresentation,
  lucideSlidersHorizontal,
  lucideSmile,
  lucideSwitchCamera,
  lucideUsers,
  lucideVideo,
  lucideVideoOff,
} from '@ng-icons/lucide';
import { ActivatedRoute, Router } from '@angular/router';
import { JoinService, OutOfCreditError, type JoinGrant, type MeetingAttendancePeriod, type MeetingAttendanceStudent } from '../../core/join.service';
import { FilesService, type RoomFile } from '../../core/files.service';
import { InteractionService } from '../../core/interaction.service';
import {
  LiveRoomService,
  type GrantChange,
  type ModerationAction,
  type Tile,
} from '../../core/live-room.service';
import { SessionService } from '../../core/session.service';
import { QualityBeaconService } from '../../core/quality-beacon.service';
import { TrackMedia } from '../../core/track-media.directive';
import { DevicesService, type DeviceKind } from '../../core/devices.service';
import { WhiteboardService } from '../../core/whiteboard.service';
import { DevicePanel } from './devices/device-panel';
import { Whiteboard } from './whiteboard/whiteboard';
import { PersianCountPipe } from '@schoolium/numerals-ui';

type Phase = 'lobby' | 'connecting' | 'live' | 'left';
/** the lobby is one of two doors: sign in as yourself, or enter as a guest. */
type Door = 'account' | 'guest';
type Panel = 'none' | 'people' | 'poll' | 'qa' | 'files' | 'devices' | 'attendance';

/** wide enough for the video, the roster and the chat side by side */
const WIDE_QUERY = '(min-width: 1024px)';

/**
 * At most four cameras on the stage at once. Raised from two after the server
 * upgrade (10 cores, 16 GB); adaptive stream still sends phones the small
 * layer, so the extra faces cost a student little data.
 */
const MAX_CAMERAS = 4;
/** a student asking for one of those places, and the teacher's answer */
const CAM_TOPIC = 'cam';
/** broadcasts whether a participant's camera feed should be horizontally flipped */
const FLIP_TOPIC = 'flip';

interface CamRequest {
  identity: string;
  name: string;
}

/** one entry on the teacher's waiting list */
interface WaitingRequest extends CamRequest {
  kind: 'speak' | 'camera';
}

const ROLE_LABEL: Record<string, string> = {
  host: 'مدرس',
  presenter: 'ارائه‌دهنده',
  attendee: 'دانش‌آموز',
  guest: 'مهمان',
};

@Component({
  selector: 'gam-room-meeting',
  imports: [
    DatePipe,
    NgTemplateOutlet,
    FormsModule,
    NgIcon,
    TrackMedia,
    Whiteboard,
    DevicePanel,
    PersianCountPipe,
  ],
  providers: [
    LiveRoomService,
    QualityBeaconService,
    InteractionService,
    FilesService,
    WhiteboardService,
    provideIcons({
      lucideChartBar,
      lucideCircleHelp,
      lucideClipboardCheck,
      lucideHand,
      lucideLogOut,
      lucideMessageSquare,
      lucideMic,
      lucideMicOff,
      lucideMonitorUp,
      lucidePaperclip,
      lucidePresentation,
      lucideSlidersHorizontal,
      lucideSmile,
      lucideSwitchCamera,
      lucideUsers,
      lucideVideo,
      lucideVideoOff,
    }),
  ],
  templateUrl: './meeting.html',
  styleUrl: './meeting.scss',
})
export class Meeting {
  private readonly joinService = inject(JoinService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly chatLog = viewChild<ElementRef<HTMLElement>>('chatLog');

  protected readonly live = inject(LiveRoomService);
  private readonly qualityBeacon = inject(QualityBeaconService);
  protected readonly session = inject(SessionService);

  protected readonly slug = this.route.snapshot.paramMap.get('slug') ?? '';
  protected readonly phase = signal<Phase>('lobby');
  protected readonly error = signal<string | null>(null);
  protected readonly title = signal('جلسهٔ مجازی');
  protected readonly grant = signal<JoinGrant | null>(null);

  protected readonly signedIn = computed(() => this.session.user() !== null);
  protected readonly door = signal<Door>('account');
  protected readonly roleLabel = computed(() => {
    const role = this.grant()?.role;
    return role ? ROLE_LABEL[role] ?? role : '';
  });

  protected readonly interaction = inject(InteractionService);
  protected readonly fileStore = inject(FilesService);
  protected readonly board = inject(WhiteboardService);
  protected readonly devices = inject(DevicesService);
  /** on a phone, 'none' is not empty: it is the chat, docked under the video */
  protected readonly panel = signal<Panel>('none');
  /** the emoji row folds under the toolbar so the icons stay one row */
  protected readonly reactOpen = signal(false);
  /** the lobby's equipment check, folded away until asked for */
  protected readonly showCheck = signal(false);
  /** bound into the device panel, which must not know about the room */
  protected readonly switchDevice = (kind: DeviceKind, id: string) =>
    void this.live.switchDevice(kind, id);
  protected readonly flipCamera = () => void this.live.flipFacingCamera();
  /** applied to the next upload, not to files already there */
  protected readonly uploadDownloadable = signal(true);
  protected pollForm = { question: '', options: ['', ''] };
  protected readonly qaDraft = signal('');
  /** kept apart from `error`, which belongs to the lobby and the join */
  protected readonly chatError = signal<string | null>(null);
  protected readonly attendanceStudents = signal<MeetingAttendanceStudent[] | null>(null);
  protected readonly attendancePeriods = signal<MeetingAttendancePeriod[] | null>(null);
  protected readonly attendancePeriodId = signal('');
  protected readonly attendanceSummary = computed(() => {
    const list = this.attendanceStudents() ?? [];
    const liveIds = new Set(this.live.people().map((p) => p.identity));
    let present = 0;
    let late = 0;
    let absent = 0;
    let excused = 0;
    let onlineNow = 0;
    for (const row of list) {
      if (row.online || liveIds.has(`u-${row.id}`)) onlineNow++;
      if (row.status === 'PRESENT') present++;
      else if (row.status === 'LATE') late++;
      else if (row.status === 'EXCUSED') excused++;
      else absent++;
    }
    return { total: list.length, present, late, absent, excused, onlineNow };
  });

  protected isStudentOnline(student: MeetingAttendanceStudent): boolean {
    return student.online === true || this.live.people().some((p) => p.identity === `u-${student.id}`);
  }

  protected setAttendanceStatus(studentId: string, status: MeetingAttendanceStudent['status']) {
    this.attendanceStudents.update((list) =>
      list ? list.map((row) => (row.id === studentId ? { ...row, status } : row)) : list,
    );
  }

  protected async previewAttendance(periodId = this.attendancePeriodId()) {
    if (!this.canTakeAttendance() || this.attendanceSaving()) return;
    this.panel.set('attendance');
    this.attendancePeriodId.set(periodId);
    this.attendanceStudents.set(null);
    this.attendanceSaving.set(true);
    this.attendanceError.set(null);
    this.attendanceResult.set(null);
    try {
      const { students, periods } = await this.joinService.attendancePreview(this.slug, periodId || undefined);
      this.attendancePeriods.set(periods ?? null);
      if (!periods) this.attendancePeriodId.set('');
      const liveIds = new Set(this.live.people().map((p) => p.identity));
      this.attendanceStudents.set(
        students.map((student) => {
          const online = student.online === true || liveIds.has(`u-${student.id}`);
          const status =
            student.status === 'ABSENT' && online ? 'PRESENT' : student.status;
          return { ...student, online, status };
        }),
      );
    }
    catch (error) { this.attendanceError.set(error instanceof Error ? error.message : 'دریافت فهرست ممکن نشد'); }
    finally { this.attendanceSaving.set(false); }
  }
  protected readonly attendanceSaving = signal(false);
  protected readonly attendanceResult = signal<{ students: number; present: number } | null>(null);
  protected readonly attendanceError = signal<string | null>(null);
  /** Read-only post-class summary shown to staff/admins right after leaving. */
  protected readonly leaveReport = signal<MeetingAttendanceReport | null>(null);
  // The role and grant checks also cover older API grants that omit `attendance`.
  protected readonly canTakeAttendance = computed(() => {
    const grant = this.grant();
    const role = this.session.user()?.role.toUpperCase() ?? '';
    const allowedRole =
      role === 'TEACHER' || role === 'STAFF' || role === 'ADMIN' || role === 'SUPER_ADMIN';
    if (!grant || !allowedRole || grant.attendance === false) return false;
    if (grant.attendance === true) return true;
    return grant.role === 'host' || (role === 'STAFF' && grant.role === 'presenter');
  });
  protected readonly canSaveAttendance = computed(() =>
    this.canTakeAttendance() && !this.attendanceSaving() && this.attendanceStudents() !== null
    && (this.attendancePeriods() === null || !!this.attendancePeriodId()));

  protected async takeAttendance() {
    const students = this.attendanceStudents();
    if (!this.canSaveAttendance() || !students) return;
    this.attendanceSaving.set(true);
    this.attendanceError.set(null);
    try {
      const records = students.map((row) => ({ studentId: row.id, status: row.status }));
      this.attendanceResult.set(await this.joinService.syncAttendance(this.slug, records, this.attendancePeriodId() || undefined));
    }
    catch (error) { this.attendanceError.set(error instanceof Error ? error.message : 'ثبت حضور و غیاب ممکن نشد'); }
    finally { this.attendanceSaving.set(false); }
  }

  /**
   * On a desktop the roster and the chat stay open for everyone, beside the
   * video; on a phone there is no room for that and they stay behind buttons.
   */
  private readonly wideQuery = globalThis.matchMedia?.(WIDE_QUERY);
  protected readonly wide = signal(this.wideQuery?.matches ?? false);

  /** identities that joined as a teacher — RoomKit cannot tell us, the API can */
  protected readonly hostIdentities = signal<ReadonlySet<string>>(new Set());
  /** remote participants who turned on horizontal flip for their camera feed */
  protected readonly flippedIdentities = signal<ReadonlySet<string>>(new Set());
  /** everyone we have already asked the API about, so a quiet room asks once */
  private readonly checkedIdentities = new Set<string>();

  /**
   * The teacher leads the stage. A student only appears once they open their
   * mic or camera, and then beside the teacher, who shrinks to make room. A
   * shared screen always leads: it is what everyone is there to look at.
   */
  protected readonly stage = computed(() => {
    const hosts = this.hostIdentities();
    const lead: Tile[] = [];
    const others: Tile[] = [];
    const silent: Tile[] = [];
    for (const tile of this.live.tiles()) {
      if (tile.isScreenShare || hosts.has(tile.identity)) lead.push(tile);
      else if (tile.micOn || tile.camOn) others.push(tile);
      else silent.push(tile);
    }
    // The request flow keeps a third camera off, but two students can still
    // race for the last place. Whoever comes later shows as a letter, not a face.
    let cameras = 0;
    const capped = (t: Tile): Tile => {
      if (t.isScreenShare || !t.video) return t;
      return ++cameras > MAX_CAMERAS ? { ...t, video: null } : t;
    };
    return { lead: lead.map(capped), others: others.map(capped), silent };
  });

  /** who has a camera on right now — the places a new camera would compete for */
  protected readonly camerasOn = computed(() => this.live.people().filter((p) => p.camOn));
  /** the teacher's queue of students waiting for a camera */
  private readonly camRequests = signal<CamRequest[]>([]);
  /**
   * Everyone waiting on the teacher, oldest first within each kind: a raised
   * hand from someone who may not speak yet, and every camera request. A
   * request leaves only when the teacher allows it, the student withdraws it or
   * the student leaves — "not now" is not a no, so it stays on the list.
   */
  protected readonly waiting = computed<WaitingRequest[]>(() => {
    const people = new Map(this.live.people().map((p) => [p.identity, p]));
    const list: WaitingRequest[] = [];
    for (const identity of this.live.hands()) {
      const person = people.get(identity);
      if (person && !person.isLocal && !person.canMic) {
        list.push({ identity, name: person.name, kind: 'speak' });
      }
    }
    for (const request of this.camRequests()) {
      const person = people.get(request.identity);
      if (person) list.push({ ...request, name: person.name, kind: 'camera' });
    }
    return list;
  });
  /** a camera the teacher allowed while two are on — they pick whose makes way */
  protected readonly makingRoom = signal<CamRequest | null>(null);
  /** a student the teacher clicked ⛔ on — requires confirmation so a slip never bans */
  protected readonly confirmingRemove = signal<{ identity: string; name: string } | null>(null);
  /** students banned from this meeting, shown to the host so an accidental kick can be undone */
  protected readonly bannedPeople = signal<{ identity: string; displayName: string }[]>([]);
  /** a student whose request is waiting on the teacher */
  protected readonly camPending = signal(false);
  protected readonly camNotice = signal<string | null>(null);
  private camNoticeTimer: ReturnType<typeof setTimeout> | undefined;

  protected readonly isHost = computed(() => this.grant()?.role === 'host');
  protected readonly handRaised = computed(() =>
    this.live.people().some((p) => p.isLocal && p.handRaised),
  );
  /** the pip on the roster button: the teacher counts who waits on them */
  protected readonly raisedCount = computed(() =>
    this.isHost() ? this.waiting().length : this.live.hands().length,
  );
  protected readonly reactionChoices = ['👍', '👏', '❓', '😀', '🎉'];
  protected readonly draft = signal('');

  /**
   * `chat_mode` lives on the meeting and is enforced here, not by RoomKit —
   * `teacher_only` still lets a student read along, it just takes away the box.
   */
  protected readonly canChat = computed(() => {
    const grant = this.grant();
    if (!grant) return false;
    if (grant.chatMode === 'disabled') return false;
    if (grant.chatMode === 'everyone') return true;
    return grant.role === 'host' || grant.role === 'presenter';
  });
  protected readonly chatVisible = computed(() => this.grant()?.chatMode !== 'disabled');

  protected form = { displayName: '', passcode: '' };
  protected credentials = { identifier: '', password: '' };

  /**
   * getUserMedia is refused on plain http, and the console reason is not obvious
   * — say so up front rather than letting the join fail with a vague error.
   */
  protected readonly insecure =
    !globalThis.isSecureContext && location.hostname !== 'localhost';

  constructor() {
    // A closed tab must still close the attendance row, or the student looks
    // like they stayed for the whole class.
    const onHide = () => {
      const id = this.grant()?.sessionId;
      if (id) this.joinService.endSessionBeacon(id);
    };
    globalThis.addEventListener('pagehide', onHide);
    this.destroyRef.onDestroy(() => globalThis.removeEventListener('pagehide', onHide));
    this.destroyRef.onDestroy(() => this.qualityBeacon.stop());

    const onWide = (event: MediaQueryListEvent) => this.wide.set(event.matches);
    this.wideQuery?.addEventListener('change', onWide);
    this.destroyRef.onDestroy(() => this.wideQuery?.removeEventListener('change', onWide));

    // Someone we have not placed yet walked in: ask who the teachers are. Their
    // session row is written before they can connect, so the answer includes them.
    effect(() => {
      const people = this.live.people();
      const sessionId = this.grant()?.sessionId;
      if (!sessionId || this.phase() !== 'live') return;
      if (people.every((person) => this.checkedIdentities.has(person.identity))) return;
      for (const person of people) this.checkedIdentities.add(person.identity);
      void this.joinService
        .hosts(this.slug, sessionId)
        .then((hosts) => this.hostIdentities.set(new Set(hosts)))
        .catch(() => undefined);
    });

    const offCam = this.live.subscribe(CAM_TOPIC, (data, from) => this.onCam(data, from?.identity, from?.name));
    this.destroyRef.onDestroy(offCam);

    const offFlip = this.live.subscribe(FLIP_TOPIC, (data, from) => {
      if (!from?.identity) return;
      if (data['action'] === 'hello') {
        if (this.devices.flipCamera()) {
          void this.live
            .publish(FLIP_TOPIC, { action: 'set', flipped: true }, [from.identity])
            .catch(() => undefined);
        }
        return;
      }
      const flipped = data['flipped'] === true;
      this.flippedIdentities.update((current) => {
        if (current.has(from.identity) === flipped) return current;
        const next = new Set(current);
        if (flipped) next.add(from.identity);
        else next.delete(from.identity);
        return next;
      });
    });
    this.destroyRef.onDestroy(offFlip);

    effect(() => {
      const flipped = this.devices.flipCamera();
      if (this.phase() !== 'live') return;
      void this.live.publish(FLIP_TOPIC, { action: 'set', flipped }).catch(() => undefined);
    });

    // The teacher answered: LiveKit changed what we may send, live.
    let seenGrant = -1;
    effect(() => {
      const change = this.live.grantChange();
      if (!change || change.seq === seenGrant) return;
      seenGrant = change.seq;
      untracked(() => this.onGrant(change));
    });

    // A request lives in the teacher's browser. When a teacher walks in — or
    // reloads — ask again, so nobody silently drops off the waiting list.
    let knownHosts = new Set<string>();
    effect(() => {
      const present = new Set(this.presentHosts());
      const arrived = [...present].filter((id) => !knownHosts.has(id));
      knownHosts = present;
      if (!arrived.length) return;
      untracked(() => {
        if (this.isHost()) return;
        if (this.handRaised()) void this.live.raiseHand(true).catch(() => undefined);
        if (this.camPending()) {
          void this.live.publish(CAM_TOPIC, { type: 'request' }, arrived).catch(() => undefined);
        }
      });
    });

    // The API could not change our grant live, so it has to come with a fresh
    // token. Skip the first read: the signal starts at 0 and rejoining on
    // arrival would loop the join forever.
    let seen = 0;
    effect(() => {
      const n = this.live.rejoinNeeded();
      if (n > seen && this.phase() === 'live') void this.rejoin();
      seen = n;
    });

    // A message that arrives below the fold reads as no message at all. The
    // scroll has to wait for the new row to exist, hence afterNextRender.
    effect(() => {
      this.live.messages();
      afterNextRender(
        () => {
          const log = this.chatLog()?.nativeElement;
          if (log) log.scrollTop = log.scrollHeight;
        },
        { injector: this.injector },
      );
    });
  }

  protected async signIn() {
    this.error.set(null);
    const message = await this.session.signIn(
      this.credentials.identifier.trim(),
      this.credentials.password,
    );
    if (message) {
      this.error.set(message);
      return;
    }
    await this.join();
  }

  protected async join() {
    if (this.insecure) return;
    this.error.set(null);
    // The preview holds the camera. On some machines a device can only be open
    // once, and leaving it running here is exactly how a join ends in
    // "NotReadableError" a second after a test that worked.
    this.devices.stopTest();
    this.phase.set('connecting');

    try {
      const grant = await this.joinService.join(
        this.slug,
        this.form.passcode,
        this.form.displayName,
      );
      this.grant.set(grant);
      this.title.set(grant.title);
      this.live.grantLookup = () => this.joinService.myGrant(this.slug, this.grant()?.sessionId ?? '');
      const userRole = this.session.user()?.role;
      const startMuted =
        grant.role === 'attendee' ||
        grant.role === 'guest' ||
        grant.role === 'presenter' ||
        grant.observer === true ||
        userRole === 'staff';
      await this.live.connect(grant.serverUrl, grant.token, {
        publish: grant.canPublish,
        sources: grant.sources,
        // سند: میکروفن دانش‌آموزان و ناظران کادر مدرسه به‌صورت پیش‌فرض خاموش باشد
        startMuted,
      });
      this.phase.set('live');
      // quality reports every 30s while in the room; the role from the grant
      // folds into teacher/student on the API side
      this.qualityBeacon.start(this.slug, grant.role);

      this.fileStore.attach(this.slug, grant.sessionId);
      // the teacher's browser is the board's copy of record; everyone else asks
      // the room what is already drawn, since they may be walking in late
      this.board.attach(grant.role === 'host');
      void this.live.publish(FLIP_TOPIC, { action: 'hello' }).catch(() => undefined);
      if (grant.role === 'host') void this.loadBanned();

      // Late arrivals get what was already said. A failure here is not worth
      // failing the join over — the chat simply starts from now.
      if (grant.sessionId && grant.chatMode !== 'disabled') {
        await this.joinService
          .history(this.slug, grant.sessionId)
          .then((lines) => this.live.loadHistory(lines, grant.displayName))
          .catch(() => undefined);
      }
    } catch (err) {
      this.error.set(
        err instanceof OutOfCreditError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'اتصال به جلسه ممکن نشد.',
      );
      this.phase.set('lobby');
    }
  }

  protected async pickFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) await this.fileStore.upload(file, this.uploadDownloadable());
    // let the same file be chosen again after a failed upload
    input.value = '';
  }

  /** A file the browser can render opens in a tab; anything else is a download. */
  protected viewable(file: RoomFile): boolean {
    return file.mime.startsWith('image/') || file.mime === 'application/pdf';
  }

  protected async presentFileOnBoard(file: RoomFile) {
    if (!this.isHost() || !this.viewable(file)) return;
    await this.board.presentDocument(file);
    if (!this.wide()) this.panel.set('none');
  }

  protected isMirrored(tile: Tile): boolean {
    if (tile.isScreenShare) return false;
    const remoteFlip = tile.isLocal
      ? this.devices.flipCamera()
      : this.flippedIdentities().has(tile.identity);
    const selfMirror = tile.isLocal && this.devices.mirrorSelf();
    return remoteFlip !== selfMirror;
  }

  protected sizeLabel(bytes: number): string {
    return bytes >= 1024 * 1024
      ? `${(bytes / 1024 / 1024).toFixed(1)} م‌ب`
      : `${Math.max(1, Math.round(bytes / 1024))} ک‌ب`;
  }

  protected addOption() {
    if (this.pollForm.options.length < 6) this.pollForm.options.push('');
  }

  protected async openPoll() {
    await this.interaction.openPoll(this.pollForm.question, this.pollForm.options);
    this.pollForm = { question: '', options: ['', ''] };
  }

  protected async ask() {
    const text = this.qaDraft().trim();
    if (!text) return;
    this.qaDraft.set('');
    await this.interaction.ask(text);
  }

  protected togglePanel(name: Panel) {
    this.panel.set(this.panel() === name ? 'none' : name);
  }

  protected async react(emoji: string) {
    this.reactOpen.set(false);
    await this.live.react(emoji);
  }

  /**
   * A student without the teacher's leave asks first, every time. One who has
   * it turns the camera on while there is a place; once two are on they ask
   * too, and the teacher decides whose camera makes way. The teacher's own
   * camera never waits — the stage puts them first regardless.
   */
  protected async toggleCam() {
    if (this.live.camOn() || this.isHost()) return this.live.toggleCam();

    if (this.camPending()) {
      this.camPending.set(false);
      this.showCamNotice(null);
      await this.live.publish(CAM_TOPIC, { type: 'cancel' }, this.presentHosts()).catch(() => undefined);
      return;
    }

    const allowed = this.live.canCam();
    if (allowed && this.camerasOn().length < MAX_CAMERAS) return this.live.toggleCam();

    const hosts = this.presentHosts();
    if (!hosts.length) {
      this.showCamNotice(
        allowed
          ? 'دو تصویر روشن است و مدرس در کلاس نیست که جا باز کند.'
          : 'مدرس در کلاس نیست که اجازهٔ تصویر بدهد.',
        true,
      );
      return;
    }
    try {
      await this.live.publish(CAM_TOPIC, { type: 'request' }, hosts);
    } catch {
      this.showCamNotice('درخواست تصویر فرستاده نشد.', true);
      return;
    }
    this.camPending.set(true);
    this.showCamNotice(
      allowed
        ? 'دو تصویر روشن است؛ درخواست شما برای مدرس فرستاده شد…'
        : 'درخواست نمایش تصویر برای مدرس فرستاده شد؛ منتظر تأیید بمانید…',
    );
  }

  /**
   * The mic button of someone who may not speak yet is a request, the same as
   * the hand: it puts them on the teacher's waiting list until the teacher
   * allows it or they withdraw.
   */
  protected async toggleMic() {
    if (this.live.canMic()) return this.live.toggleMic();
    await this.toggleHand();
  }

  /** The teacher's yes to one waiting request. */
  protected async allow(request: WaitingRequest) {
    if (request.kind === 'speak') {
      await this.moderate(request.identity, 'speak');
      return;
    }
    if (this.camerasOn().length >= MAX_CAMERAS) {
      this.makingRoom.set(request);
      return;
    }
    await this.grantCamera(request);
  }

  /** The teacher turns one camera off to make room, then lets the student in. */
  protected async makeRoomFor(request: CamRequest, identity: string) {
    this.makingRoom.set(null);
    if (identity === this.live.identity()) await this.live.setCam(false);
    else await this.live.publish(CAM_TOPIC, { type: 'off', identity }).catch(() => undefined);
    await this.grantCamera(request);
  }

  /** The request stays on the waiting list; only the dialog closes. */
  protected notNow() {
    this.makingRoom.set(null);
  }

  /**
   * The camera permission itself is the API's to give; the `allow` packet only
   * tells a student who already holds it that a place is free.
   */
  private async grantCamera(request: CamRequest) {
    // Always through the API, even when LiveKit already shows a camera allowed:
    // an older RoomKit reports one for anyone holding the mic, and the student's
    // room opens the camera only on the grant the API stored.
    if (!(await this.moderate(request.identity, 'camera'))) return;
    await this.answerCam(request, true);
  }

  private async answerCam(request: CamRequest, allow: boolean) {
    this.dropCamRequest(request.identity);
    // broadcast, not addressed: a second teacher in the room clears it too
    await this.live
      .publish(CAM_TOPIC, { type: allow ? 'allow' : 'deny', identity: request.identity })
      .catch(() => undefined);
  }

  /**
   * Nothing on the data channel is authenticated, so only what a packet costs
   * its recipient is honoured from anyone claiming to be the teacher: an `off`
   * closes your own camera, an `allow` opens one you yourself asked to open.
   */
  private onCam(data: Record<string, unknown>, from?: string, fromName?: string) {
    const type = data['type'];
    const target = typeof data['identity'] === 'string' ? data['identity'] : null;
    const me = this.live.identity();
    const fromHost = !!from && this.hostIdentities().has(from);

    if (this.isHost() && from) {
      if (type === 'request') {
        // Every request waits for the teacher. LiveKit's "may send a camera" is
        // not proof of a grant — an older RoomKit reports it for anyone holding
        // the mic — so it is no reason to wave a student through.
        if (!this.camRequests().some((r) => r.identity === from)) {
          this.camRequests.update((list) => [...list, { identity: from, name: fromName?.trim() || from }]);
        }
        return;
      }
      if (type === 'cancel') this.dropCamRequest(from);
      if ((type === 'allow' || type === 'deny') && target) this.dropCamRequest(target);
    }

    if (target !== me || !fromHost) return;
    // Without the permission yet, the camera opens when it arrives (`onGrant`).
    if (type === 'allow' && this.camPending() && this.live.canCam()) {
      this.camPending.set(false);
      this.showCamNotice(null);
      void this.live.setCam(true);
    } else if (type === 'deny' && this.camPending()) {
      this.camPending.set(false);
      this.showCamNotice('مدرس فعلاً اجازهٔ روشن کردن تصویر را نداد.', true);
    } else if (type === 'off') {
      void this.live.setCam(false);
      this.showCamNotice('مدرس تصویر شما را خاموش کرد تا جا برای نفر دیگری باز شود.', true);
    }
  }

  /**
   * The teacher's answer, as LiveKit delivers it. A student who asked gets what
   * they asked for opened at once; one who did not is only told they may.
   */
  private onGrant(change: GrantChange) {
    if (change.source === 'mic') {
      if (!change.allowed) {
        this.showCamNotice('اجازهٔ صحبت شما برداشته شد.', true);
      } else if (this.handRaised()) {
        void this.live.raiseHand(false).catch(() => undefined);
        void this.live.setMic(true);
        this.showCamNotice('مدرس اجازهٔ صحبت داد؛ میکروفون شما روشن شد.', true);
      } else {
        this.showCamNotice('مدرس اجازهٔ صحبت داد؛ هر وقت خواستید میکروفون را روشن کنید.', true);
      }
      return;
    }
    if (!change.allowed) {
      this.camPending.set(false);
      this.showCamNotice('اجازهٔ نمایش تصویر شما برداشته شد.', true);
    } else if (this.camPending()) {
      this.camPending.set(false);
      this.showCamNotice(null);
      void this.live.setCam(true);
    } else {
      this.showCamNotice('مدرس اجازهٔ نمایش تصویر داد؛ هر وقت خواستید دوربین را روشن کنید.', true);
    }
  }

  private dropCamRequest(identity: string) {
    this.camRequests.update((list) => list.filter((r) => r.identity !== identity));
  }

  private presentHosts(): string[] {
    const hosts = this.hostIdentities();
    return this.live.people().filter((p) => !p.isLocal && hosts.has(p.identity)).map((p) => p.identity);
  }

  /** a passing notice clears itself; the "waiting" one stays until answered */
  private showCamNotice(text: string | null, passing = false) {
    clearTimeout(this.camNoticeTimer);
    this.camNotice.set(text);
    if (text && passing) this.camNoticeTimer = setTimeout(() => this.camNotice.set(null), 6000);
  }

  protected async toggleHand() {
    await this.live.raiseHand(!this.handRaised());
  }

  /**
   * The API decides and enforces; the broadcast only makes the student's own
   * browser react immediately. If the API refuses, nothing is announced.
   */
  protected async moderate(identity: string, action: ModerationAction): Promise<boolean> {
    this.error.set(null);
    try {
      const { reconnect } = await this.joinService.moderate(this.slug, identity, action);
      await this.live.announceModeration(identity, action, reconnect).catch(() => undefined);
      return true;
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'این کار انجام نشد.');
      return false;
    }
  }

  protected askRemove(identity: string, name: string) {
    this.confirmingRemove.set({ identity, name });
  }

  protected async confirmRemove() {
    const target = this.confirmingRemove();
    this.confirmingRemove.set(null);
    if (!target) return;
    if (await this.moderate(target.identity, 'remove')) {
      await this.loadBanned();
    }
  }

  protected async unban(identity: string) {
    this.error.set(null);
    try {
      await this.joinService.unban(this.slug, identity);
      await this.loadBanned();
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'رفع اخراج انجام نشد.');
    }
  }

  private async loadBanned() {
    try {
      this.bannedPeople.set(await this.joinService.banned(this.slug));
    } catch {
      // non-fatal: a missing list must not interrupt the live lesson
    }
  }

  /** Mute-all is a loop rather than one call: RoomKit mutes one identity at a time. */
  protected async muteAll() {
    for (const person of this.live.people()) {
      if (!person.isLocal && person.micOn) await this.moderate(person.identity, 'mute');
    }
  }

  /**
   * Permissions live in the token, so widening or narrowing them means walking
   * back through the door. The old attendance row is closed first, or the two
   * stays would overlap and count twice.
   */
  private async rejoin() {
    const id = this.grant()?.sessionId;
    this.qualityBeacon.stop();
    await this.live.leave();
    if (id) await this.joinService.endSession(id);
    this.checkedIdentities.clear();
    await this.join();
  }

  /**
   * Stored first, then broadcast. The API is the one that decides whether this
   * person may write at all, and the row it creates is the id everyone needs to
   * refer to the line later — so a refused message never reaches the room.
   */
  protected async send() {
    const text = this.draft().trim();
    const sessionId = this.grant()?.sessionId;
    if (!text || !this.canChat() || !sessionId) return;
    this.draft.set('');

    let id: string | null = null;
    try {
      id = await this.joinService.saveMessage(this.slug, sessionId, text);
    } catch (err) {
      this.chatError.set(err instanceof Error ? err.message : 'پیام ذخیره نشد.');
      return;
    }
    this.chatError.set(null);
    await this.live.sendChat(text, id);
  }

  protected async deleteMessage(id: string) {
    try {
      await this.joinService.deleteMessage(id);
      await this.live.announceDeletion(id);
    } catch (err) {
      this.chatError.set(err instanceof Error ? err.message : 'پیام حذف نشد.');
    }
  }

  protected async leave() {
    const id = this.grant()?.sessionId;
    const role = this.session.user()?.role.toUpperCase();
    const canReadReport =
      role === 'TEACHER' || role === 'STAFF' || role === 'ADMIN' || role === 'SUPER_ADMIN';
    this.qualityBeacon.stop();
    await this.live.leave();
    if (id) await this.joinService.endSession(id, true);
    this.camPending.set(false);
    this.camRequests.set([]);
    this.makingRoom.set(null);
    this.grant.set(null);
    this.leaveReport.set(null);
    this.phase.set('left');
    if (canReadReport) {
      const report = await this.joinService.classReport(this.slug).catch(() => null);
      if (report?.ended) this.leaveReport.set(report);
    }
  }

  protected backHome() {
    this.router.navigate(['/']);
  }
}
