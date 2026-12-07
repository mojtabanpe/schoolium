import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  GamDateInput,
  JalaliDatePipe,
  schoolDateTimeToIso,
  toSchoolDateTimeInput,
} from '@schoolium/date-input';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import type {
  Class,
  Meeting,
  MeetingAttendanceReport,
  MeetingAudience,
  MeetingChatMode,
  Profile,
  RoomkitUsage,
  Subject,
} from '@schoolium/models';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import {
  RoomkitService,
  type MeetingFileView,
} from '../../core/services/roomkit.service';
import { ClassSubjectsService } from '../../shared/class-subjects';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { AttendanceApi, type SchoolPeriod } from '../attendance/attendance-api';
import { formatCount } from '@schoolium/numerals';
import { GamNumberInput } from '@schoolium/numerals-ui';
import { PersianCountPipe } from '@schoolium/numerals-ui';

@Component({
  selector: 'gam-meetings',
  imports: [
    FormsModule,
    HlmInput,
    HlmButton,
    HlmLabel,
    SkeletonRows,
    GamDateInput,
    JalaliDatePipe,
    GamNumberInput,
    PersianCountPipe,
  ],
  templateUrl: './meetings.html',
})
export class Meetings implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly roomkit = inject(RoomkitService);
  private readonly database = inject(DatabaseService);
  private readonly attendance = inject(AttendanceApi);
  private readonly classSubjects = inject(ClassSubjectsService);

  protected readonly loading = signal(true);
  /** the pickers that turn a plain meeting into a class session */
  protected readonly classes = signal<Class[]>([]);
  protected readonly subjects = signal<Subject[]>([]);
  protected readonly teachers = signal<Profile[]>([]);
  /** narrowed to the picked class(es)'s curriculum when audience === 'classes' */
  protected readonly formSubjects = signal<Subject[]>([]);
  protected readonly formTeachers = signal<Profile[]>([]);
  protected readonly subjectsScoped = signal(false);
  protected readonly teachersScoped = signal(false);
  protected readonly pickersLoading = signal(false);
  private pickerRequest = 0;
  protected readonly periods = signal<SchoolPeriod[]>([]);
  protected readonly items = signal<Meeting[]>([]);
  protected readonly searchQuery = signal('');
  protected readonly statusFilter = signal<'all' | 'active' | 'inactive'>(
    'all',
  );
  protected readonly filteredItems = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const status = this.statusFilter();
    const subjectsById = new Map(this.subjects().map((s) => [s.id, s.name]));
    const teachersById = new Map(
      this.teachers().map((t) => [t.id, t.full_name]),
    );
    return this.items().filter((m) => {
      if (status === 'active' && !m.is_active) return false;
      if (status === 'inactive' && m.is_active) return false;
      if (!query) return true;
      const haystack = [
        m.title,
        m.slug,
        m.host_name ?? '',
        m.description ?? '',
        this.classNames(m),
        this.staffNames(m),
        m.subject_id ? (subjectsById.get(m.subject_id) ?? '') : '',
        m.teacher_id ? (teachersById.get(m.teacher_id) ?? '') : '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  });
  protected readonly usage = signal<RoomkitUsage | null>(null);
  protected readonly usageError = signal<string | null>(null);

  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected readonly deleting = signal<Meeting | null>(null);
  protected readonly copied = signal<string | null>(null);

  /** the meeting whose material panel is open, if any */
  protected readonly filesFor = signal<Meeting | null>(null);
  protected readonly files = signal<MeetingFileView[]>([]);
  protected readonly filesBusy = signal(false);
  protected readonly filesError = signal<string | null>(null);
  protected readonly fileDownloadable = signal(true);

  /** read-only post-class attendance report modal */
  protected readonly reportFor = signal<Meeting | null>(null);
  protected readonly report = signal<MeetingAttendanceReport | null>(null);
  protected readonly reportLoading = signal(false);
  protected readonly reportError = signal<string | null>(null);

  protected mForm = blankForm();

  // ------------------------------------------------------ post-class report

  protected async openReport(meeting: Meeting) {
    this.reportFor.set(meeting);
    this.report.set(null);
    this.reportError.set(null);
    this.reportLoading.set(true);
    try {
      this.report.set(await this.roomkit.report(meeting.slug));
    } catch (error) {
      this.reportError.set(
        error instanceof Error ? error.message : 'گزارش جلسه دریافت نشد.',
      );
    } finally {
      this.reportLoading.set(false);
    }
  }

  protected closeReport() {
    this.reportFor.set(null);
    this.report.set(null);
    this.reportError.set(null);
  }

  // ------------------------------------------------------ class material

  protected async openFiles(meeting: Meeting) {
    this.filesFor.set(meeting);
    this.filesError.set(null);
    this.files.set([]);
    await this.reloadFiles();
  }

  protected async pickFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    const meeting = this.filesFor();
    // reset first: a rejected file has to be selectable again
    input.value = '';
    if (!file || !meeting) return;

    this.filesBusy.set(true);
    this.filesError.set(null);
    try {
      await this.roomkit.uploadFile(
        meeting.slug,
        file,
        this.fileDownloadable(),
      );
      await this.reloadFiles();
    } catch (error) {
      this.filesError.set(
        error instanceof Error ? error.message : 'بارگذاری ناموفق بود',
      );
    } finally {
      this.filesBusy.set(false);
    }
  }

  protected async toggleFileDownload(file: MeetingFileView) {
    await this.guardFiles(() =>
      this.roomkit.setFileDownloadable(file.id, !file.allowDownload),
    );
  }

  protected async removeFile(file: MeetingFileView) {
    await this.guardFiles(() => this.roomkit.removeFile(file.id));
  }

  private async guardFiles(action: () => Promise<void>) {
    this.filesError.set(null);
    try {
      await action();
      await this.reloadFiles();
    } catch (error) {
      this.filesError.set(error instanceof Error ? error.message : 'انجام نشد');
    }
  }

  private async reloadFiles() {
    const meeting = this.filesFor();
    if (!meeting) return;
    try {
      this.files.set(await this.roomkit.files(meeting.slug));
    } catch (error) {
      this.filesError.set(
        error instanceof Error ? error.message : 'فهرست فایل‌ها نیامد',
      );
    }
  }

  protected fileSize(bytes: number): string {
    return bytes >= 1024 * 1024
      ? `${(bytes / 1024 / 1024).toFixed(1)} مگابایت`
      : `${Math.max(1, Math.round(bytes / 1024))} کیلوبایت`;
  }

  async ngOnInit() {
    const tasks: Promise<unknown>[] = [this.load(), this.loadPickers()];
    if (this.auth.isSuperAdmin()) {
      tasks.push(this.loadUsage());
    }
    await Promise.all(tasks);
  }

  private async loadPickers() {
    const [classes, subjects, profiles] = await Promise.all([
      this.database.client.from('classes').select('*').order('name'),
      this.database.client.from('subjects').select('*').order('name'),
      this.database.client.from('profiles').select('*').eq('role', 'teacher'),
    ]);
    this.classes.set((classes.data ?? []) as Class[]);
    this.subjects.set((subjects.data ?? []) as Subject[]);
    this.teachers.set((profiles.data ?? []) as Profile[]);
    this.formTeachers.set(this.teachers());
    // periods are Prisma-backed and only matter for the attendance roll-up; an online
    // class is a lesson, so the entry window is never one to pick
    this.periods.set(
      (await this.attendance.periods().catch(() => [])).filter(
        (period) => period.kind !== 'ENTRY',
      ),
    );
  }

  private async load() {
    this.loading.set(true);
    this.items.set(await this.roomkit.list());
    this.loading.set(false);
  }

  private async loadUsage() {
    try {
      this.usage.set(await this.roomkit.usage());
    } catch (err) {
      this.usageError.set(err instanceof Error ? err.message : 'خطای نامشخص');
    }
  }

  protected inviteUrl(m: Meeting) {
    return this.roomkit.inviteUrl(m.slug);
  }

  /** minutes of call left for one participant, which is how staff think about it */
  protected readonly remainingLabel = () => {
    const u = this.usage();
    if (!u) return '';
    if (u.remainingUnits === null) return 'نامحدود';
    return `${formatCount(Math.floor(u.remainingUnits / 60))} دقیقه‌نفر`;
  };

  protected readonly usedLabel = () => {
    const u = this.usage();
    if (!u) return '';
    return `${formatCount(Math.floor(u.usedUnits / 60))} دقیقه‌نفر`;
  };

  protected async copyInvite(m: Meeting) {
    await navigator.clipboard.writeText(
      `${m.title}\nلینک: ${this.inviteUrl(m)}\nرمز: ${m.passcode}`,
    );
    this.copied.set(m.id);
    setTimeout(() => this.copied.set(null), 2000);
  }

  protected openModal() {
    this.editingId.set(null);
    this.mForm = blankForm();
    this.formSubjects.set([]);
    this.formTeachers.set(this.teachers());
    this.subjectsScoped.set(false);
    this.teachersScoped.set(false);
    this.pickersLoading.set(false);
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected edit(m: Meeting) {
    this.editingId.set(m.id);
    this.mForm = {
      slug: m.slug,
      title: m.title,
      description: m.description ?? '',
      passcode: m.passcode,
      maxParticipants: m.max_participants,
      hostName: m.host_name ?? '',
      scheduledAt: toSchoolDateTimeInput(m.scheduled_at),
      audience: m.audience ?? 'classes',
      staffIds: [...(m.staff_ids ?? [])],
      classIds: m.class_ids?.length
        ? [...m.class_ids]
        : m.class_id
          ? [m.class_id]
          : [],
      subjectId: m.subject_id ?? '',
      teacherId: m.teacher_id ?? '',
      periodId: m.period_id ?? '',
      startsAt: toSchoolDateTimeInput(m.starts_at),
      weekly: m.weekly === true,
      endsAt: toSchoolDateTimeInput(m.ends_at),
      earlyJoinMinutes: m.early_join_minutes ?? 10,
      studentCanPublish: m.student_can_publish ?? false,
      allowGuests: m.allow_guests ?? true,
      chatMode: m.chat_mode ?? 'everyone',
    };
    this.formSubjects.set([]);
    this.formTeachers.set(this.teachers());
    this.subjectsScoped.set(false);
    this.teachersScoped.set(false);
    this.modalError.set(null);
    this.showModal.set(true);
    void this.refreshClassPickers({ preserveSelection: true });
  }

  protected closeModal() {
    this.showModal.set(false);
  }

  protected async save() {
    this.modalError.set(null);
    this.saving.set(true);

    const input = {
      slug: this.mForm.slug.trim(),
      title: this.mForm.title.trim(),
      description: this.mForm.description.trim() || null,
      passcode: this.mForm.passcode.trim(),
      maxParticipants: Number(this.mForm.maxParticipants) || 20,
      hostName: this.mForm.hostName.trim() || null,
      scheduledAt: this.mForm.scheduledAt
        ? schoolDateTimeToIso(this.mForm.scheduledAt)
        : null,
      audience: this.mForm.audience,
      staffIds: this.mForm.audience === 'staff' ? this.mForm.staffIds : [],
      classIds: this.mForm.classIds,
      subjectId: this.mForm.subjectId || null,
      teacherId: this.mForm.teacherId || null,
      periodId: this.mForm.periodId || null,
      startsAt: this.mForm.startsAt
        ? schoolDateTimeToIso(this.mForm.startsAt)
        : null,
      endsAt: this.mForm.endsAt ? schoolDateTimeToIso(this.mForm.endsAt) : null,
      earlyJoinMinutes: Number(this.mForm.earlyJoinMinutes) || 0,
      weekly: this.mForm.weekly,
      studentCanPublish: this.mForm.studentCanPublish,
      allowGuests: this.mForm.allowGuests,
      chatMode: this.mForm.chatMode,
    };

    try {
      const id = this.editingId();
      if (id) {
        await this.roomkit.update(id, input);
      } else {
        await this.roomkit.create(input);
      }
      this.showModal.set(false);
      await this.load();
    } catch (err) {
      this.modalError.set(err instanceof Error ? err.message : 'ذخیره نشد.');
    } finally {
      this.saving.set(false);
    }
  }

  protected async toggleActive(m: Meeting) {
    await this.roomkit.setActive(m.id, !m.is_active);
    await this.load();
  }

  protected async doDelete() {
    const m = this.deleting();
    if (!m) return;
    this.saving.set(true);
    try {
      await this.roomkit.remove(m.id);
      this.deleting.set(null);
      await this.load();
    } catch (err) {
      this.modalError.set(err instanceof Error ? err.message : 'حذف نشد.');
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * Teachers in a staff meeting are colleagues, not a class waiting for leave to speak,
   * so switching to it opens their mics; and it is for the invited teachers only, so the
   * passcode door for guests closes. Both boxes stay there to undo. A parents' meeting
   * keeps the guest door open: not every parent has an account yet.
   */
  protected setAudience(audience: MeetingAudience) {
    if (this.mForm.audience === audience) return;
    this.mForm.audience = audience;
    this.mForm.studentCanPublish = audience === 'staff';
    this.mForm.allowGuests = audience !== 'staff';
    void this.refreshClassPickers();
  }

  protected toggleStaff(id: string) {
    const picked = this.mForm.staffIds;
    this.mForm.staffIds = picked.includes(id)
      ? picked.filter((item) => item !== id)
      : [...picked, id];
  }

  protected allStaffPicked(): boolean {
    return (
      this.teachers().length > 0 &&
      this.teachers().every((t) => this.mForm.staffIds.includes(t.id))
    );
  }

  protected toggleAllStaff() {
    this.mForm.staffIds = this.allStaffPicked()
      ? []
      : this.teachers().map((t) => t.id);
  }

  protected toggleClass(id: string) {
    const picked = this.mForm.classIds;
    this.mForm.classIds = picked.includes(id)
      ? picked.filter((item) => item !== id)
      : [...picked, id];
    return this.refreshClassPickers();
  }

  protected async onSubjectChange(subjectId: string) {
    const form = this.mForm;
    const pickerRequest = this.pickerRequest;
    this.mForm.subjectId = subjectId;
    if (
      this.mForm.audience !== 'classes' ||
      !subjectId ||
      !this.mForm.classIds.length
    )
      return;
    const classIds = [...this.mForm.classIds];
    const key = classIds.join();
    const teacherIds = await Promise.all(
      classIds.map((classId) =>
        this.classSubjects.teacherFor(classId, subjectId),
      ),
    );
    if (
      this.mForm !== form ||
      this.pickerRequest !== pickerRequest ||
      this.mForm.audience !== 'classes' ||
      this.mForm.subjectId !== subjectId ||
      this.mForm.classIds.join() !== key
    ) {
      return;
    }
    const unique = [...new Set(teacherIds.filter((id): id is string => !!id))];
    if (unique.length === 1) {
      this.mForm.teacherId = unique[0];
    }
  }

  /**
   * Narrows the subject and teacher pickers to the curriculum of the picked class(es)
   * when scheduling a class session, so duplicate subject names across classes (e.g.
   * two separate «شیمی» entries) do not collide.
   */
  private async refreshClassPickers(
    options: { preserveSelection?: boolean } = {},
  ) {
    const request = ++this.pickerRequest;
    const form = this.mForm;
    this.formSubjects.set([]);
    if (!options.preserveSelection) form.subjectId = '';

    if (form.audience !== 'classes' || !form.classIds.length) {
      this.formTeachers.set(this.teachers());
      this.subjectsScoped.set(false);
      this.teachersScoped.set(false);
      this.pickersLoading.set(false);
      return;
    }

    const classIds = [...form.classIds];
    this.pickersLoading.set(true);

    const homeroomByClassId = new Map(
      this.classes().map((c) => [c.id, c.teacher_id]),
    );
    const [subjectLists, teacherResult] = await Promise.all([
      Promise.all(
        classIds.map((id) =>
          this.classSubjects.subjectsFor(id, this.subjects()),
        ),
      ),
      this.classSubjects.teachersForClasses(
        classIds,
        this.teachers(),
        homeroomByClassId,
      ),
    ]);

    if (this.mForm !== form || request !== this.pickerRequest) return;

    const subjectUnion = new Map<string, Subject>();
    for (const list of subjectLists) {
      if (!list.scoped) continue;
      for (const subject of list.subjects)
        subjectUnion.set(subject.id, subject);
    }
    const scopedSubjects = subjectLists.every((list) => list.scoped);
    let subjects = [...subjectUnion.values()].sort((a, b) =>
      a.name.localeCompare(b.name, 'fa'),
    );
    let teachers = teacherResult.teachers;

    if (options.preserveSelection) {
      if (this.mForm.subjectId && !subjectUnion.has(this.mForm.subjectId)) {
        const saved = this.subjects().find(
          (item) => item.id === this.mForm.subjectId,
        );
        if (saved) subjects = [saved, ...subjects];
      }
      if (
        this.mForm.teacherId &&
        !teachers.some((item) => item.id === this.mForm.teacherId)
      ) {
        const saved = this.teachers().find(
          (item) => item.id === this.mForm.teacherId,
        );
        if (saved) teachers = [saved, ...teachers];
      }
    } else {
      if (
        teacherResult.scoped &&
        this.mForm.teacherId &&
        !teachers.some((item) => item.id === this.mForm.teacherId)
      ) {
        this.mForm.teacherId = '';
      }
    }

    this.formSubjects.set(subjects);
    this.subjectsScoped.set(scopedSubjects);
    this.formTeachers.set(teachers);
    this.teachersScoped.set(teacherResult.scoped);
    this.pickersLoading.set(false);
  }

  protected classNames(m: Meeting): string {
    const ids = m.class_ids?.length
      ? m.class_ids
      : m.class_id
        ? [m.class_id]
        : [];
    return ids
      .map((id) => this.classes().find((item) => item.id === id)?.name ?? '—')
      .join('، ');
  }

  protected staffNames(m: Meeting): string {
    return (m.staff_ids ?? [])
      .map(
        (id) =>
          this.teachers().find((item) => item.id === id)?.full_name ?? '—',
      )
      .join('، ');
  }

  /** a slug the admin does not have to invent; still editable in the form */
  protected suggestSlug() {
    this.mForm.slug = `jalase-${Math.random().toString(36).slice(2, 8)}`;
  }

  protected suggestPasscode() {
    this.mForm.passcode = String(Math.floor(1000 + Math.random() * 9000));
  }
}

function blankForm() {
  return {
    slug: '',
    title: '',
    description: '',
    passcode: '',
    maxParticipants: 20,
    hostName: '',
    scheduledAt: '',
    audience: 'classes' as MeetingAudience,
    staffIds: [] as string[],
    classIds: [] as string[],
    subjectId: '',
    teacherId: '',
    periodId: '',
    startsAt: '',
    weekly: false,
    endsAt: '',
    earlyJoinMinutes: 10,
    // سند: میکروفن دانش‌آموزان به‌صورت پیش‌فرض خاموش
    studentCanPublish: false,
    allowGuests: true,
    chatMode: 'everyone' as MeetingChatMode,
  };
}
