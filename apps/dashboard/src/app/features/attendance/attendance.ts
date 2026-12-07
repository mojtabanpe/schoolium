import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GamDateInput, JalaliDatePipe, toLocalDateTimeInput } from '@schoolium/date-input';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { HlmLabel } from '@schoolium/label';
import type { Class, Profile } from '@schoolium/models';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import {
  AttendanceApi,
  type AbsenceExcuse,
  type AttendanceAnalytics,
  type AttendanceReportClassPeriodRow,
  type AttendanceReportPeriodBreakdown,
  type AttendanceReportResponse,
  type AttendanceReportStudentRow,
  type AttendanceRisk,
  type AttendanceSession,
  type AttendanceSettings,
  type AttendanceState,
  type ParentMeeting,
  type ParentMeetingState,
  type SchoolPeriod,
} from './attendance-api';
import { GamNumberInput } from '@schoolium/numerals-ui';
import { PersianCountPipe } from '@schoolium/numerals-ui';
import { TeacherClassesService } from '../../shared/teacher-classes';

interface RollCallRow {
  studentId: string;
  studentName: string;
  status: AttendanceState;
  note: string;
}
interface PeriodDraft extends Omit<SchoolPeriod, 'startMinute' | 'endMinute'> {
  startTime: string;
  endTime: string;
}

/**
 * The school's calendar day. `toISOString()` is UTC, which until 03:30 in Tehran is
 * still yesterday — a register taken first thing would have been filed a day early.
 */
function tehranToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date());
}

function shiftIsoDate(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Saturday of the Iranian school week containing `iso`. */
export function iranWeekStart(iso: string): string {
  const day = new Date(`${iso}T00:00:00.000Z`).getUTCDay(); // 0=Sun..6=Sat
  const offset = (day + 1) % 7; // Sat->0, Sun->1, ..., Fri->6
  return shiftIsoDate(iso, -offset);
}

function escapeCsvCell(value: string | number): string {
  const raw = String(value);
  return /[",\n\r]/.test(raw) ? `"${raw.replaceAll('"', '""')}"` : raw;
}

export function formatPeriodBreakdown(periods: AttendanceReportPeriodBreakdown[]): string {
  return periods
    .map((p) => {
      const parts: string[] = [];
      if (p.absent) parts.push(`${p.absent} غیبت`);
      if (p.late) parts.push(`${p.late} تأخیر`);
      if (p.excused) parts.push(`${p.excused} موجه`);
      return `${p.periodName} (${parts.join('، ')})`;
    })
    .join(' | ');
}

export function buildAttendanceReportCsv(
  view: 'students' | 'classPeriod',
  students: AttendanceReportStudentRow[],
  classPeriods: AttendanceReportClassPeriodRow[],
): string {
  const rows: (string | number)[][] =
    view === 'students'
      ? [
          ['نام دانش‌آموز', 'کلاس', 'غیبت', 'تأخیر', 'موجه', 'کل ثبت', 'تفکیک زنگ‌ها'],
          ...students.map((r) => [
            r.studentName,
            r.className,
            r.absent,
            r.late,
            r.excused,
            r.total,
            formatPeriodBreakdown(r.periods),
          ]),
          [
            'جمع کل',
            '',
            students.reduce((s, r) => s + r.absent, 0),
            students.reduce((s, r) => s + r.late, 0),
            students.reduce((s, r) => s + r.excused, 0),
            students.reduce((s, r) => s + r.total, 0),
            '',
          ],
        ]
      : [
          ['کلاس', 'زنگ', 'تعداد جلسه', 'غیبت', 'تأخیر', 'موجه', 'حاضر', 'کل ثبت'],
          ...classPeriods.map((r) => [
            r.className,
            r.periodName,
            r.sessions,
            r.absent,
            r.late,
            r.excused,
            r.present,
            r.total,
          ]),
          [
            'جمع کل',
            '',
            classPeriods.reduce((s, r) => s + r.sessions, 0),
            classPeriods.reduce((s, r) => s + r.absent, 0),
            classPeriods.reduce((s, r) => s + r.late, 0),
            classPeriods.reduce((s, r) => s + r.excused, 0),
            classPeriods.reduce((s, r) => s + r.present, 0),
            classPeriods.reduce((s, r) => s + r.total, 0),
          ],
        ];
  return '\uFEFF' + rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

@Component({
  selector: 'gam-attendance',
  imports: [FormsModule, JalaliDatePipe, HlmInput, HlmButton, HlmLabel, GamDateInput, GamNumberInput, PersianCountPipe],
  templateUrl: './attendance.html',
})
export class AttendancePage implements OnInit {
  private readonly api = inject(AttendanceApi);
  private readonly database = inject(DatabaseService);
  protected readonly auth = inject(AuthService);
  private readonly teacherClasses = inject(TeacherClassesService);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);
  protected readonly classes = signal<Class[]>([]);
  protected readonly periods = signal<SchoolPeriod[]>([]);
  protected readonly sessions = signal<AttendanceSession[]>([]);
  protected readonly rollRows = signal<RollCallRow[]>([]);
  protected readonly excuses = signal<AbsenceExcuse[]>([]);
  protected readonly analytics = signal<AttendanceAnalytics[]>([]);
  protected readonly atRisk = signal<AttendanceRisk[]>([]);
  protected readonly periodDrafts = signal<PeriodDraft[]>([]);
  protected readonly parentMeetings = signal<ParentMeeting[]>([]);
  protected readonly section = signal<
    'rollcall' | 'history' | 'excuses' | 'meetings' | 'analytics' | 'settings'
  >('rollcall');
  protected readonly selectedClassId = signal('');
  protected readonly selectedPeriodId = signal('');
  protected attendanceDate = tehranToday();
  /**
   * P14-4. The day the history shows — today unless another is picked. It used to be
   * the last hundred registers of every day, which buried today's under older ones.
   */
  protected historyDate = tehranToday();
  protected analyticsMonth = tehranToday().slice(0, 7);
  protected readonly reportPreset = signal<'daily' | 'weekly' | 'monthly' | 'custom'>('weekly');
  protected readonly reportView = signal<'students' | 'classPeriod'>('students');
  protected reportFrom = iranWeekStart(tehranToday());
  protected reportTo = tehranToday();
  protected reportClassId = '';
  protected reportPeriodId = '';
  protected reportStatus: '' | 'ABSENT' | 'LATE' | 'EXCUSED' = '';
  protected reportSearch = '';
  protected readonly reportLoading = signal(false);
  protected readonly reportData = signal<AttendanceReportResponse | null>(null);
  protected readonly studentSort = signal<{
    key: 'studentName' | 'className' | 'absent' | 'late' | 'excused' | 'total';
    dir: 'asc' | 'desc';
  }>({ key: 'absent', dir: 'desc' });
  protected readonly classPeriodSort = signal<{
    key: 'className' | 'periodName' | 'sessions' | 'absent' | 'late' | 'excused' | 'present' | 'total';
    dir: 'asc' | 'desc';
  }>({ key: 'absent', dir: 'desc' });
  protected settingsForm: AttendanceSettings = {
    monthlyAbsenceThreshold: 3,
    morningCutoffMinute: 450,
  };
  protected readonly deletingExcuse = signal<string | null>(null);
  protected restoreExcuseStatus: 'ABSENT' | 'LATE' | '' = '';
  protected excuseRecordId = '';
  protected excuseReason = '';
  protected excuseFile: File | null = null;
  protected showExcuseModal = false;
  protected meetingDraft = { id: '', scheduledAt: '', location: '', minutes: '' };

  protected readonly canManage = computed(
    () =>
      this.auth.isSuperAdmin() || this.auth.hasPermission('manage_attendance'),
  );
  /**
   * P10-6: excusing an absence belongs to the office, not to the teacher — and
   * P12-6 counts the deputies («کادر مدرسه») as the office, since they are the ones
   * handed the note. `canExcuse` in `attendance.service.ts` is the matching rule.
   */
  protected readonly canExcuse = computed(
    () => this.auth.isSuperAdmin() || this.auth.isAdmin() || this.auth.isStaff(),
  );
  /**
   * A teacher takes the roll and nothing more: reading the record and excusing
   * absences are the disciplinary deputy's (معاون انضباطی) work.
   */
  protected readonly seesRecords = computed(() => !this.auth.isTeacher());
  protected readonly canDeleteExcuse = computed(
    () => this.auth.isSuperAdmin() || (this.auth.isAdmin() && this.auth.hasPermission('manage_attendance')),
  );
  protected readonly canViewAnalytics = computed(
    () =>
      this.auth.isSuperAdmin() ||
      ((this.auth.isAdmin() || this.auth.isStaff()) &&
        this.auth.hasPermission('manage_attendance')),
  );
  protected readonly canViewReport = computed(
    () =>
      this.auth.isSuperAdmin() ||
      this.auth.isAdmin() ||
      this.auth.isStaff() ||
      this.auth.isTeacher(),
  );
  protected readonly sortedReportStudents = computed(() => {
    const rows = [...(this.reportData()?.byStudent ?? [])];
    const { key, dir } = this.studentSort();
    const factor = dir === 'asc' ? 1 : -1;
    return rows.sort((a, b) => {
      if (key === 'studentName' || key === 'className') {
        return a[key].localeCompare(b[key], 'fa') * factor;
      }
      return (a[key] - b[key]) * factor || a.studentName.localeCompare(b.studentName, 'fa');
    });
  });
  protected readonly sortedReportClassPeriods = computed(() => {
    const rows = [...(this.reportData()?.byClassPeriod ?? [])];
    const { key, dir } = this.classPeriodSort();
    const factor = dir === 'asc' ? 1 : -1;
    return rows.sort((a, b) => {
      if (key === 'className' || key === 'periodName') {
        return a[key].localeCompare(b[key], 'fa') * factor;
      }
      return (a[key] - b[key]) * factor || a.className.localeCompare(b.className, 'fa');
    });
  });
  protected readonly reportStudentTotals = computed(() => {
    const rows = this.sortedReportStudents();
    return {
      absent: rows.reduce((s, r) => s + r.absent, 0),
      late: rows.reduce((s, r) => s + r.late, 0),
      excused: rows.reduce((s, r) => s + r.excused, 0),
      total: rows.reduce((s, r) => s + r.total, 0),
    };
  });
  protected readonly reportClassPeriodTotals = computed(() => {
    const rows = this.sortedReportClassPeriods();
    return {
      sessions: rows.reduce((s, r) => s + r.sessions, 0),
      absent: rows.reduce((s, r) => s + r.absent, 0),
      late: rows.reduce((s, r) => s + r.late, 0),
      excused: rows.reduce((s, r) => s + r.excused, 0),
      present: rows.reduce((s, r) => s + r.present, 0),
      total: rows.reduce((s, r) => s + r.total, 0),
    };
  });
  protected readonly canConfigure = computed(
    () =>
      (this.auth.isSuperAdmin() || this.auth.isAdmin()) &&
      this.auth.hasPermission('manage_attendance'),
  );

  async ngOnInit() {
    try {
      const [periods, settings] = await Promise.all([
        this.api.periods(),
        this.api.settings(),
      ]);
      this.periods.set(periods);
      this.periodDrafts.set(
        periods.map((period) => ({
          ...period,
          startTime: this.time(period.startMinute),
          endTime: this.time(period.endMinute),
        })),
      );
      this.settingsForm = settings;
      await Promise.all([
        this.loadClasses(),
        this.loadHistory(),
        this.loadExcuses(),
      ]);
      await this.loadParentMeetings();
      if (this.canViewAnalytics()) await this.loadAnalytics();
      if (this.canViewReport()) await this.loadReport();
      if (!this.canManage()) this.section.set(this.canViewReport() ? 'analytics' : 'history');
    } catch (error) {
      this.fail(error);
    } finally {
      this.loading.set(false);
    }
  }

  private async loadClasses() {
    // the class list is staff reference data; a family reads class names off the sessions
    if (!this.canManage() && !this.canViewReport()) return;
    const { data, error } = await this.database.client.from('classes').select('*').order('name');
    if (error) throw new Error(error.message);
    this.classes.set(await this.teacherClasses.narrow((data ?? []) as Class[], this.auth.isTeacher()));
  }

  protected async prepareRollCall() {
    this.clearMessages();
    const classId = this.selectedClassId();
    if (!classId || !this.selectedPeriodId() || !this.attendanceDate) return;
    const { data, error } = await this.database.client
      .from('profiles')
      .select('id, full_name')
      .eq('role', 'student')
      .eq('class_id', classId)
      .order('full_name');
    if (error) return this.fail(error);
    const students = (data ?? []) as Profile[];
    const sessions = await this.api.sessions(classId, this.attendanceDate);
    const existing = sessions.find(
      (session) => session.period.id === this.selectedPeriodId(),
    );
    this.rollRows.set(
      students.map((student) => {
        const record = existing?.records.find(
          (item) => item.studentId === student.id,
        );
        return {
          studentId: student.id,
          studentName: student.full_name,
          status: record?.status ?? 'PRESENT',
          note: record?.note ?? '',
        };
      }),
    );
  }

  protected async saveRollCall() {
    if (
      !this.selectedClassId() ||
      !this.selectedPeriodId() ||
      !this.rollRows().length
    )
      return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.rollCall({
        classId: this.selectedClassId(),
        periodId: this.selectedPeriodId(),
        date: this.attendanceDate,
        records: this.rollRows().map(({ studentId, status, note }) => ({
          studentId,
          status,
          note,
        })),
      });
      this.success.set(
        'حضور و غیاب کلاس ثبت شد و اعلان‌های والدین به‌روزرسانی شدند.',
      );
      await this.loadHistory();
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected setAll(status: AttendanceState) {
    // an excused row is the office's record; a teacher's "all present" skips it
    this.rollRows.update((rows) =>
      rows.map((row) =>
        row.status === 'EXCUSED' && !this.canExcuse() ? row : { ...row, status },
      ),
    );
  }
  protected updateRow(index: number, patch: Partial<RollCallRow>) {
    this.rollRows.update((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  }

  protected async loadHistory() {
    if (!this.seesRecords()) return;
    this.sessions.set(await this.api.sessions(undefined, this.historyDate || tehranToday()));
  }
  protected async loadExcuses() {
    if (!this.seesRecords()) return;
    this.excuses.set(await this.api.excuses());
  }
  protected async loadParentMeetings() {
    // Teachers have no business in the deputy's meeting list, and the API says so too.
    if (this.auth.isTeacher()) return;
    this.parentMeetings.set(await this.api.parentMeetings());
  }
  protected async loadAnalytics() {
    const result = await this.api.analytics(this.analyticsMonth);
    this.analytics.set(result.groups);
    this.atRisk.set(result.atRisk);
  }
  protected async applyReportPreset(preset: 'daily' | 'weekly' | 'monthly') {
    const today = tehranToday();
    this.reportPreset.set(preset);
    this.reportTo = today;
    if (preset === 'daily') this.reportFrom = today;
    else if (preset === 'weekly') this.reportFrom = iranWeekStart(today);
    else this.reportFrom = shiftIsoDate(today, -29);
    await this.loadReport();
  }
  protected onReportDateChange() {
    this.reportPreset.set('custom');
  }
  protected async loadReport() {
    if (!this.canViewReport()) return;
    this.reportLoading.set(true);
    this.error.set(null);
    try {
      const result = await this.api.report({
        from: this.reportFrom || tehranToday(),
        to: this.reportTo || this.reportFrom || tehranToday(),
        classId: this.reportClassId || undefined,
        periodId: this.reportPeriodId || undefined,
        status: this.reportStatus || undefined,
        search: this.reportSearch.trim() || undefined,
      });
      this.reportData.set(result);
    } catch (error) {
      this.fail(error);
    } finally {
      this.reportLoading.set(false);
    }
  }
  protected toggleStudentSort(
    key: 'studentName' | 'className' | 'absent' | 'late' | 'excused' | 'total',
  ) {
    this.studentSort.update((cur) =>
      cur.key === key
        ? { key, dir: cur.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'studentName' || key === 'className' ? 'asc' : 'desc' },
    );
  }
  protected toggleClassPeriodSort(
    key: 'className' | 'periodName' | 'sessions' | 'absent' | 'late' | 'excused' | 'present' | 'total',
  ) {
    this.classPeriodSort.update((cur) =>
      cur.key === key
        ? { key, dir: cur.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'className' || key === 'periodName' ? 'asc' : 'desc' },
    );
  }
  protected sortArrow(currentKey: string, currentDir: 'asc' | 'desc', key: string): string {
    if (currentKey !== key) return '';
    return currentDir === 'asc' ? ' ↑' : ' ↓';
  }
  protected periodBreakdownText(periods: AttendanceReportPeriodBreakdown[]): string {
    return formatPeriodBreakdown(periods);
  }
  protected exportReportCsv() {
    const csv = buildAttendanceReportCsv(
      this.reportView(),
      this.sortedReportStudents(),
      this.sortedReportClassPeriods(),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance-report-${this.reportFrom}-to-${this.reportTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  protected addPeriod() {
    const order = this.periodDrafts().length
      ? Math.max(...this.periodDrafts().map((item) => item.sortOrder)) + 1
      : 1;
    this.periodDrafts.update((items) => [
      ...items,
      {
        id: '',
        name: `زنگ ${order}`,
        sortOrder: order,
        startTime: '08:00',
        endTime: '08:45',
        kind: 'CLASS',
        isActive: true,
      },
    ]);
  }

  /** The entry window being edited, if the school keeps one. */
  protected readonly entryDraft = computed(() =>
    this.periodDrafts().find((item) => item.kind === 'ENTRY' && item.isActive) ?? null,
  );

  protected addEntry() {
    const drafts = this.periodDrafts();
    // an entry window switched off earlier comes back rather than piling up a second row
    const old = drafts.findIndex((item) => item.kind === 'ENTRY');
    if (old >= 0) {
      this.periodDrafts.update((items) => items.map((item, i) => (i === old ? { ...item, isActive: true } : item)));
      return;
    }
    const taken = new Set(drafts.map((item) => item.sortOrder));
    const order = taken.has(0) ? Math.max(...taken) + 1 : 0;
    this.periodDrafts.update((items) => [
      { id: '', name: 'ورود به مدرسه', sortOrder: order, startTime: '07:00', endTime: '07:45', kind: 'ENTRY', isActive: true },
      ...items,
    ]);
  }

  protected removeEntry() {
    this.periodDrafts.update((items) =>
      items.map((item) => (item.kind === 'ENTRY' ? { ...item, isActive: false } : item)),
    );
  }
  protected removePeriod(index: number) {
    this.periodDrafts.update((items) =>
      items.map((item, i) =>
        i === index ? { ...item, isActive: false } : item,
      ),
    );
  }
  protected async saveConfiguration() {
    this.saving.set(true);
    this.clearMessages();
    try {
      const saved = await this.api.savePeriods(
        // Field by field: a saved period also carries `createdAt`/`updatedAt`, and the
        // API refuses any property it does not expect.
        this.periodDrafts().map((period) => ({
          ...(period.id ? { id: period.id } : {}),
          name: period.name,
          sortOrder: period.sortOrder,
          kind: period.kind,
          isActive: period.isActive,
          startMinute: this.minute(period.startTime),
          endMinute: this.minute(period.endTime),
        })),
      );
      // the loaded row also carries `id`/`updatedAt`, which the API refuses
      await this.api.saveSettings({
        monthlyAbsenceThreshold: this.settingsForm.monthlyAbsenceThreshold,
        morningCutoffMinute: this.settingsForm.morningCutoffMinute,
      });
      this.periods.set(saved);
      this.periodDrafts.set(
        saved.map((period) => ({
          ...period,
          startTime: this.time(period.startMinute),
          endTime: this.time(period.endMinute),
        })),
      );
      this.success.set('تنظیمات حضور و غیاب ذخیره شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected openExcuse(recordId: string) {
    this.excuseRecordId = recordId;
    this.excuseReason = '';
    this.excuseFile = null;
    this.showExcuseModal = true;
  }
  protected chooseExcuseFile(event: Event) {
    this.excuseFile = (event.target as HTMLInputElement).files?.[0] ?? null;
  }
  protected async submitExcuse() {
    if (!this.excuseReason.trim()) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      const attachments = [];
      if (this.excuseFile) {
        const path = `${this.auth._profile()?.id}/${crypto.randomUUID()}-${this.excuseFile.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const result = await this.database.client.storage
          .from('attendance-documents')
          .upload(path, this.excuseFile);
        if (result.error) throw new Error(result.error.message);
        attachments.push({
          url: this.database.client.storage
            .from('attendance-documents')
            .getPublicUrl(path).data.publicUrl,
          fileName: this.excuseFile.name,
          mimeType: this.excuseFile.type || undefined,
          sizeBytes: this.excuseFile.size,
        });
      }
      await this.api.submitExcuse(
        this.excuseRecordId,
        this.excuseReason,
        attachments,
      );
      this.showExcuseModal = false;
      this.success.set('درخواست موجه‌سازی برای بررسی ثبت شد.');
      await this.loadExcuses();
      await this.loadHistory();
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  /** Staff and admins excuse an absence straight from the record. */
  protected async excuseDirectly(recordId: string, studentName: string) {
    const note = window.prompt(`غیبت/تأخیر «${studentName}» موجه شود؟ توضیح (اختیاری):`);
    if (note === null) return;
    this.clearMessages();
    try {
      await this.api.excuseRecord(recordId, note || undefined);
      this.success.set('موجه شد.');
      await Promise.all([this.loadExcuses(), this.loadHistory()]);
    } catch (error) {
      this.fail(error);
    }
  }

  protected startDeleteExcuse(excuse: AbsenceExcuse) {
    this.clearMessages();
    this.restoreExcuseStatus = '';
    this.deletingExcuse.set(excuse.id);
  }

  protected async deleteExcuse(excuse: AbsenceExcuse) {
    if (!this.canDeleteExcuse() || this.saving() || (excuse.status === 'APPROVED' && !this.restoreExcuseStatus)) return;
    this.clearMessages();
    this.saving.set(true);
    try {
      await this.api.deleteExcuse(excuse.id, excuse.status === 'APPROVED' ? this.restoreExcuseStatus || undefined : undefined);
      this.deletingExcuse.set(null);
      await Promise.all([
        this.loadExcuses(),
        this.loadHistory(),
        this.canConfigure() ? this.loadAnalytics() : Promise.resolve(),
      ]);
      // A register already open in the roll-call form must not save the old EXCUSED state.
      if (this.selectedClassId() && this.selectedPeriodId()) await this.prepareRollCall();
      this.success.set('موجه‌سازی حذف شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async review(
    excuse: AbsenceExcuse,
    status: 'APPROVED' | 'REJECTED',
  ) {
    const decisionNote =
      window.prompt(
        status === 'APPROVED' ? 'توضیح تأیید (اختیاری)' : 'علت رد درخواست',
      ) ?? undefined;
    try {
      await this.api.reviewExcuse(excuse.id, status, decisionNote);
      await Promise.all([
        this.loadExcuses(),
        this.loadHistory(),
        this.canConfigure() ? this.loadAnalytics() : Promise.resolve(),
      ]);
    } catch (error) {
      this.fail(error);
    }
  }

  protected editMeeting(meeting: ParentMeeting) {
    this.meetingDraft = {
      id: meeting.id,
      scheduledAt: toLocalDateTimeInput(meeting.scheduledAt),
      location: meeting.location ?? '',
      minutes: meeting.minutes ?? '',
    };
  }
  protected cancelMeetingEdit() {
    this.meetingDraft = { id: '', scheduledAt: '', location: '', minutes: '' };
  }
  protected async saveMeeting(status: ParentMeetingState) {
    const draft = this.meetingDraft;
    if (!draft.id) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.updateParentMeeting(draft.id, {
        status,
        scheduledAt: draft.scheduledAt
          ? new Date(draft.scheduledAt).toISOString()
          : undefined,
        location: draft.location || undefined,
        minutes: draft.minutes || undefined,
      });
      this.cancelMeetingEdit();
      this.success.set('جلسه اولیا به‌روزرسانی شد.');
      await this.loadParentMeetings();
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }
  /** Analytics are stored in Gregorian month buckets; show their actual Persian date range. */
  protected monthRange(month: string): string {
    if (!/^\d{4}-\d{2}$/.test(month)) return '—';
    const [year, number] = month.split('-').map(Number);
    if (number < 1 || number > 12) return '—';
    const pipe = new JalaliDatePipe();
    return `${pipe.transform(`${month}-01`)} تا ${pipe.transform(new Date(year, number, 0, 12))}`;
  }

  protected async generateMeetings() {
    this.saving.set(true);
    this.clearMessages();
    try {
      const result = await this.api.generateParentMeetings(this.analyticsMonth);
      this.success.set(
        `${result.created} درخواست جدید برای بازهٔ ${this.monthRange(result.monthKey)} ساخته شد.`,
      );
      await this.loadParentMeetings();
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }
  protected meetingStatus(status: ParentMeetingState) {
    return {
      REQUESTED: 'در انتظار زمان‌بندی',
      SCHEDULED: 'زمان‌بندی شده',
      HELD: 'برگزار شد',
      NOT_HELD: 'برگزار نشد',
      CANCELLED: 'لغو شده',
    }[status];
  }

  protected statusLabel(status: AttendanceState) {
    return { PRESENT: 'حاضر', ABSENT: 'غایب', LATE: 'تأخیر', EXCUSED: 'موجه' }[
      status
    ];
  }
  protected excuseStatus(status: AbsenceExcuse['status']) {
    return { PENDING: 'در انتظار', APPROVED: 'تأیید شده', REJECTED: 'رد شده' }[
      status
    ];
  }
  protected weekday(day: number) {
    return [
      'یکشنبه',
      'دوشنبه',
      'سه‌شنبه',
      'چهارشنبه',
      'پنجشنبه',
      'جمعه',
      'شنبه',
    ][day];
  }
  protected className(id: string) {
    return this.classes().find((item) => item.id === id)?.name ?? id;
  }
  protected canRequestExcuse(
    status: AttendanceState,
    excuse?: AbsenceExcuse | null,
  ) {
    return (
      !this.canManage() &&
      (status === 'ABSENT' || status === 'LATE') &&
      excuse?.status !== 'PENDING'
    );
  }

  protected time(minutes: number) {
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  }
  protected minute(value: string) {
    const [hour, minute] = value.split(':').map(Number);
    return hour * 60 + minute;
  }
  private clearMessages() {
    this.error.set(null);
    this.success.set(null);
  }
  private fail(error: unknown) {
    this.error.set(
      error instanceof Error
        ? error.message
        : String((error as { message?: string })?.message ?? 'خطا'),
    );
  }
}
