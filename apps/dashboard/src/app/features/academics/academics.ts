import { SlicePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import type { Class, Profile, Subject } from '@schoolium/models';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import { AttendanceApi, type SchoolPeriod } from '../attendance/attendance-api';
import {
  AcademicsApi,
  type ClassSubject,
  type Progress,
  type ReportCard,
  type ScheduleEntry,
} from './academics-api';
import { toPersianDigits } from '@schoolium/numerals';
import { PersianCountPipe, PersianNumberPipe, PersianPercentPipe } from '@schoolium/numerals-ui';

/** `Date.getUTCDay()` order, so the weekday number matches the API's convention. */
const WEEKDAYS = [
  { value: 6, label: 'شنبه' },
  { value: 0, label: 'یکشنبه' },
  { value: 1, label: 'دوشنبه' },
  { value: 2, label: 'سه‌شنبه' },
  { value: 3, label: 'چهارشنبه' },
  { value: 4, label: 'پنجشنبه' },
];

@Component({
  selector: 'gam-academics',
  imports: [FormsModule, SlicePipe, HlmButton, HlmLabel, PersianCountPipe, PersianNumberPipe, PersianPercentPipe],
  templateUrl: './academics.html',
})
export class Academics implements OnInit {
  private readonly api = inject(AcademicsApi);
  private readonly attendance = inject(AttendanceApi);
  private readonly database = inject(DatabaseService);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);

  protected readonly weekdays = WEEKDAYS;
  protected readonly periods = signal<SchoolPeriod[]>([]);
  protected readonly classes = signal<Class[]>([]);
  protected readonly subjects = signal<Subject[]>([]);
  protected readonly teachers = signal<Profile[]>([]);
  protected readonly students = signal<Profile[]>([]);
  protected readonly entries = signal<ScheduleEntry[]>([]);
  protected readonly reportCard = signal<ReportCard | null>(null);
  protected readonly progress = signal<Progress | null>(null);
  /** P9-9. What each class studies and who teaches it — read-only here. */
  protected readonly curriculum = signal<ClassSubject[]>([]);

  protected readonly section = signal<'schedule' | 'report' | 'curriculum'>('schedule');
  protected selectedClassId = '';
  protected selectedStudentId = '';
  /** `weekday:periodId` → the cell being edited, so the grid edits in place. */
  protected draft: Record<string, { subjectId: string; teacherId: string }> = {};

  protected readonly canEditSchedule = computed(
    () => this.auth.isSuperAdmin() || this.auth.hasPermission('manage_classes'),
  );
  /**
   * A teacher comes here for their week and nothing else: the report cards and
   * the class curricula are the office's.
   */
  protected readonly teacherOnly = computed(() => this.auth.isTeacher() && !this.canEditSchedule());
  protected readonly canPickStudent = computed(
    () => this.auth.isSuperAdmin() || this.auth.isAdmin() || this.auth.isTeacher(),
  );

  async ngOnInit() {
    try {
      this.periods.set((await this.attendance.periods()).filter((period) => period.isActive && period.kind !== 'ENTRY'));
      if (this.canPickStudent()) await this.loadReferenceData();
      if (!this.canPickStudent()) {
        // A student reads their own card; a parent reads a child's — `/users/me` lists
        // the children, since the parent links themselves are staff-only.
        const profile = this.auth._profile();
        this.selectedStudentId = this.auth.isParent() ? (profile?.children?.[0]?.id ?? '') : (profile?.id ?? '');
      }
      await this.loadSchedule();
      // Fails soft: a missing curriculum must not blank the timetable beside it.
      this.curriculum.set(await this.api.curriculum().catch(() => []));
    } catch (error) {
      this.fail(error);
    } finally {
      this.loading.set(false);
    }
  }

  private async loadReferenceData() {
    const client = this.database.client;
    const [classes, subjects, profiles] = await Promise.all([
      client.from('classes').select('*').order('name'),
      client.from('subjects').select('*').order('name'),
      client.from('profiles').select('*').order('full_name'),
    ]);
    this.classes.set((classes.data ?? []) as Class[]);
    this.subjects.set((subjects.data ?? []) as Subject[]);
    const people = (profiles.data ?? []) as Profile[];
    this.teachers.set(people.filter((person) => person.role === 'teacher'));
    this.students.set(people.filter((person) => person.role === 'student'));
  }

  protected async loadSchedule() {
    this.clearMessages();
    try {
      const rows = this.auth.isTeacher() && !this.selectedClassId
        ? await this.api.mySchedule()
        : await this.api.schedule(this.selectedClassId || undefined);
      this.entries.set(rows);
      this.draft = {};
      for (const entry of rows) {
        this.draft[`${entry.weekday}:${entry.periodId}`] = {
          subjectId: entry.subjectId ?? '',
          teacherId: entry.teacherId ?? '',
        };
      }
    } catch (error) {
      this.fail(error);
    }
  }

  protected cell(weekday: number, periodId: string) {
    return this.draft[`${weekday}:${periodId}`] ?? { subjectId: '', teacherId: '' };
  }
  protected setCell(weekday: number, periodId: string, patch: { subjectId?: string; teacherId?: string }) {
    const key = `${weekday}:${periodId}`;
    this.draft[key] = { ...this.cell(weekday, periodId), ...patch };
  }

  protected async saveSchedule() {
    if (!this.selectedClassId) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      const entries = Object.entries(this.draft)
        .filter(([, value]) => value.subjectId || value.teacherId)
        .map(([key, value]) => {
          const [weekday, periodId] = key.split(':');
          return {
            weekday: Number(weekday),
            periodId,
            subjectId: value.subjectId || undefined,
            teacherId: value.teacherId || undefined,
          };
        });
      this.entries.set(await this.api.replaceSchedule(this.selectedClassId, entries));
      this.success.set('برنامه هفتگی ذخیره شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async loadReport() {
    if (!this.selectedStudentId) return;
    this.clearMessages();
    try {
      const [card, progress] = await Promise.all([
        this.api.reportCard(this.selectedStudentId),
        this.api.progress(this.selectedStudentId),
      ]);
      this.reportCard.set(card);
      this.progress.set(progress);
    } catch (error) {
      this.fail(error);
    }
  }

  protected async show(section: 'schedule' | 'report' | 'curriculum') {
    this.section.set(section);
    this.clearMessages();
    if (section === 'report' && !this.reportCard() && this.selectedStudentId) await this.loadReport();
  }

  /** A parent's children, for the report-card picker. */
  protected readonly children = computed(() => (this.auth.isParent() ? this.auth._profile()?.children ?? [] : []));

  /** Staff resolve from the subject list; a family gets the name from the API row. */
  protected subjectName(id: string | null, fromApi?: string | null) {
    return this.subjects().find((item) => item.id === id)?.name ?? fromApi ?? '—';
  }
  protected className(id: string) {
    return this.classes().find((item) => item.id === id)?.name ?? id;
  }
  /** Staff see a class column; a family reads one class and does not need one. */
  protected readonly showsClassColumn = computed(
    () => this.classes().length > 0 && new Set(this.curriculum().map((row) => row.classId)).size > 1,
  );
  /**
   * P10-19. The week as a timetable for students, parents and teachers — the same
   * periods-by-days grid the office fills in, rather than one line per lesson. Only
   * the periods and days that hold a lesson are drawn, so a phone has less to scroll.
   */
  protected readonly scheduleGrid = computed(() => {
    const rows = this.entries();
    const periods = [...new Map(rows.map((entry) => [entry.periodId, entry.period])).values()].sort(
      (a, b) => a.sortOrder - b.sortOrder,
    );
    const days = WEEKDAYS.filter((day) => rows.some((entry) => entry.weekday === day.value));
    const cells = new Map<string, ScheduleEntry[]>();
    for (const entry of rows) {
      const key = `${entry.weekday}:${entry.periodId}`;
      cells.set(key, [...(cells.get(key) ?? []), entry]);
    }
    return { periods, days, cells };
  });
  protected periodTime(period: { startMinute: number; endMinute: number }) {
    const time = (minute: number) => `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`;
    return toPersianDigits(`${time(period.startMinute)}–${time(period.endMinute)}`);
  }
  protected weekdayLabel(value: number) {
    return WEEKDAYS.find((day) => day.value === value)?.label ?? String(value);
  }
  protected termLabel(term: string) {
    return { term1: 'نوبت اول', term2: 'نوبت دوم', term3: 'نوبت سوم', final: 'پایانی' }[term] ?? term;
  }
  /** Bar height for the progress chart, as a percentage of the tallest month. */
  protected barHeight(percent: number) {
    return `${Math.max(percent, 2)}%`;
  }

  private clearMessages() {
    this.error.set(null);
    this.success.set(null);
  }
  private fail(error: unknown) {
    this.error.set(error instanceof Error ? error.message : 'خطا');
  }
}
