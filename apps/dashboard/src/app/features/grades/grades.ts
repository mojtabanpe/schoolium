import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import type { Class, Grade, Profile, Subject } from '@schoolium/models';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import { ClassSubjectsService } from '../../shared/class-subjects';
import { AcademicsApi, type ClassSubject, type FamilyGrade } from '../academics/academics-api';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { GamNumberInput } from '@schoolium/numerals-ui';
import { PersianNumberPipe, PersianPercentPipe } from '@schoolium/numerals-ui';
import { formatCount, toLatinDigits, toPersianDigits } from '@schoolium/numerals';
import { currentGradeMonth, gradeReportCsv, gradeStatistics, PERSIAN_MONTHS } from './monthly-grades';

interface GradeRow extends Omit<Grade, 'term' | 'academic_year'> {
  term?: string;
  academic_year?: string;
  student_name?: string;
  subject_name?: string;
  month?: string;
  assessment_slot?: number;
}

type SheetWrite = Omit<Partial<GradeRow>, 'score' | 'term'> & { score: number | null; term?: string };

interface SheetCell {
  grade_id: string | null;
  score: number | null;
  note: string;
  saved: { score: number | null; note: string };
}

interface SheetRow {
  student_id: string;
  full_name: string;
  cells: SheetCell[];
}

const GRADE_SELECTION = '*, profiles!grades_student_id_fkey(full_name), subjects!grades_subject_id_fkey(name)';

function mapGrade(g: Record<string, unknown>): GradeRow {
  return {
    ...(g as unknown as Grade),
    student_name: (g['profiles'] as { full_name: string } | null)?.full_name,
    subject_name: (g['subjects'] as { name: string } | null)?.name,
  };
}

function sheetCell(grade?: GradeRow): SheetCell {
  const score = grade ? Number(grade.score) : null;
  const note = grade?.note ?? '';
  return { grade_id: grade?.id ?? null, score, note, saved: { score, note } };
}

@Component({
  selector: 'gam-grades',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows, GamNumberInput, PersianNumberPipe, PersianPercentPipe],
  templateUrl: './grades.html',
})
export class Grades implements OnInit {
  private readonly database = inject(DatabaseService);
  private readonly classSubjects = inject(ClassSubjectsService);
  private readonly academics = inject(AcademicsApi);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly grades = signal<GradeRow[]>([]);
  protected readonly classes = signal<Class[]>([]);
  protected readonly students = signal<Profile[]>([]);
  protected readonly subjects = signal<Subject[]>([]);
  /**
   * P9-10. The subjects offered for the selected class — its curriculum when one is
   * defined, the whole catalogue when it is not. `subjectsScoped` says which, so the
   * form can tell the difference instead of the operator guessing.
   */
  protected readonly classSubjectOptions = signal<Subject[]>([]);
  protected readonly subjectsScoped = signal(false);
  protected readonly filterClassId = signal('');
  protected readonly filterStudentId = signal('');
  protected readonly filterSubjectId = signal('');
  protected readonly filterTerm = signal('');
  protected readonly monthly = signal(false);
  private readonly today = currentGradeMonth();
  protected readonly months = PERSIAN_MONTHS;
  protected readonly year = signal(toPersianDigits(this.today.year));
  protected readonly month = signal(this.today.month);
  protected readonly selectedMonth = computed(() => {
    const year = toLatinDigits(this.year()).trim();
    return /^[1-9][0-9]{3}$/.test(year) ? `${year}-${this.month()}` : '';
  });
  protected readonly listError = signal<string | null>(null);
  private gradesRequest = 0;
  private sheetRequest = 0;
  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected mForm: { student_id: string; subject_id: string; term: string; score: number | null; note: string } =
    { student_id: '', subject_id: '', term: '', score: null, note: '' };
  protected readonly editingGrade = signal<GradeRow | null>(null);

  /**
   * The class sheet: every student of the class on one page, for the subject and term
   * in the filters, so a teacher marks the class in one pass instead of one modal each.
   */
  protected readonly sheet = signal<SheetRow[]>([]);
  protected readonly sheetLoading = signal(false);
  protected readonly sheetSaving = signal(false);
  protected readonly sheetError = signal<string | null>(null);
  protected readonly sheetSaved = signal<string | null>(null);
  protected readonly sheetReady = computed(() => this.canEdit() && !!this.filterClassId() && !!this.filterSubjectId() &&
    !!(this.monthly() ? this.selectedMonth() : this.filterTerm()));
  protected readonly slotCount = signal(1);
  private readonly monthlyMarks = signal<GradeRow[]>([]);
  protected readonly monthlyReport = computed(() => {
    const marks = this.monthlyMarks();
    const students = new Map<string, { name: string; scores: (number | null)[] }>();
    for (const mark of marks) {
      const student = students.get(mark.student_id) ?? {
        name: mark.student_name ?? '—',
        scores: Array<number | null>(this.slotCount()).fill(null),
      };
      student.scores[(mark.assessment_slot ?? 1) - 1] = Number(mark.score);
      students.set(mark.student_id, student);
    }
    return {
      total: gradeStatistics(marks.map((mark) => Number(mark.score))),
      students: [...students.entries()]
        .map(([id, student]) => ({
          id, ...student, stats: gradeStatistics(student.scores.filter((score) => score !== null)),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'fa')),
    };
  });
  protected readonly sheetChanged = computed(() => this.sheet().reduce(
    (count, row) => count + row.cells.filter((cell) => this.changed(cell)).length, 0,
  ));

  protected readonly canEdit = computed(() => this.auth.isSuperAdmin() || this.auth.isAdmin() || this.auth.isTeacher());
  protected readonly pageTitle = computed(() => {
    if (this.auth.isStudent()) return 'نمرات شما';
    if (this.auth.isParent()) return 'نمرات فرزند';
    return 'نمرات';
  });

  /** A student or a parent: they read their own grades through a scoped endpoint. */
  protected readonly family = computed(() => this.auth.isStudent() || this.auth.isParent());
  /** Everything the family endpoint returned; the filters narrow it in the browser. */
  private familyGrades: FamilyGrade[] = [];
  /**
   * P10-5. A teacher's own (class, subject) pairs from the curriculum — the API
   * admits them to those marks only, so the screen offers exactly those.
   */
  private teaching: ClassSubject[] = [];

  async ngOnInit() {
    // classes, subjects and parent links are staff tables — a family asking for them
    // is refused, so the family screen never does
    if (this.family()) {
      await this.loadGrades();
      return;
    }
    if (this.auth.isTeacher()) this.teaching = await this.academics.myCurriculum().catch(() => []);
    await Promise.all([this.loadClasses(), this.loadSubjects()]);
    await this.loadGrades();
  }

  private async loadClasses() {
    const { data } = await this.database.client.from('classes').select('*').order('name');
    const classes = (data ?? []) as Class[];
    // a teacher's classes are the ones they teach a subject in, not only their homeroom
    if (!this.auth.isTeacher()) return this.classes.set(classes);
    const taught = new Set(this.teaching.map((row) => row.classId));
    this.classes.set(classes.filter((item) => taught.has(item.id)));
  }

  /** Called when the class filter moves: the subject list belongs to a class. */
  protected async loadClassSubjects(classId: string) {
    if (!classId) {
      this.classSubjectOptions.set(this.subjects());
      this.subjectsScoped.set(false);
      return;
    }
    if (this.auth.isTeacher()) {
      const mine = new Set(this.teaching.filter((row) => row.classId === classId).map((row) => row.subjectId));
      this.classSubjectOptions.set(this.subjects().filter((item) => mine.has(item.id)));
      this.subjectsScoped.set(true);
    } else {
      const { subjects, scoped } = await this.classSubjects.subjectsFor(classId, this.subjects());
      if (classId !== this.filterClassId()) return;
      this.classSubjectOptions.set(subjects);
      this.subjectsScoped.set(scoped);
    }
    const subjects = this.classSubjectOptions();
    // A subject no longer on this class's list must not stay selected underneath.
    if (this.subjectsScoped() && this.mForm.subject_id && !subjects.some((item) => item.id === this.mForm.subject_id)) {
      this.mForm.subject_id = '';
    }
    if (this.subjectsScoped() && this.filterSubjectId() && !subjects.some((item) => item.id === this.filterSubjectId())) {
      this.filterSubjectId.set('');
    }
  }

  protected async loadStudents(classId: string) {
    if (!classId) { this.students.set([]); return; }
    const { data } = await this.database.client
      .from('profiles')
      .select('id, full_name')
      .eq('role', 'student')
      .eq('class_id', classId)
      .order('full_name');
    if (classId === this.filterClassId()) this.students.set((data ?? []) as Profile[]);
  }

  protected async changeClass(classId: string) {
    ++this.sheetRequest;
    ++this.gradesRequest;
    this.filterClassId.set(classId);
    this.filterStudentId.set('');
    this.students.set([]);
    this.classSubjectOptions.set([]);
    this.sheet.set([]);
    this.monthlyMarks.set([]);
    await Promise.all([this.loadStudents(classId), this.loadClassSubjects(classId)]);
    if (classId === this.filterClassId()) await this.loadGrades();
  }

  protected changeMode(monthly: boolean) {
    if (this.monthly() === monthly) return;
    this.monthly.set(monthly);
    void this.loadGrades();
  }

  private async loadSubjects() {
    const { data } = await this.database.client.from('subjects').select('*').order('name');
    const subjects = (data ?? []) as Subject[];
    // a teacher picks among the subjects they teach, not the school's whole catalogue
    const taught = new Set(this.teaching.map((row) => row.subjectId));
    this.subjects.set(this.auth.isTeacher() ? subjects.filter((item) => taught.has(item.id)) : subjects);
    this.classSubjectOptions.set(this.subjects());
  }

  protected async loadGrades(refreshSheet = true) {
    const request = ++this.gradesRequest;
    const monthly = this.monthly();
    const month = this.selectedMonth();
    this.loading.set(true);
    this.listError.set(null);
    const sheet = refreshSheet ? this.loadSheet() : Promise.resolve();
    if (monthly && !month) {
      this.grades.set([]);
      this.loading.set(false);
      return;
    }
    if (this.family()) {
      if (!this.familyGrades.length) {
        const [grades, curriculum] = await Promise.all([
          this.academics.myGrades(),
          this.academics.curriculum().catch(() => [] as ClassSubject[]),
        ]).catch(() => [null, []] as const);
        if (request !== this.gradesRequest) return;
        if (!grades) {
          this.listError.set('نمره‌ها بارگذاری نشدند.');
          this.loading.set(false);
          return;
        }
        this.familyGrades = grades;
        const seen = new Map(curriculum.map((row) => [row.subjectId, row.subjectName || '—']));
        for (const g of grades) if (!seen.has(g.subject_id)) seen.set(g.subject_id, g.subject_name ?? '—');
        this.subjects.set([...seen].map(([id, name]) => ({ id, name }) as Subject));
      }
      this.grades.set(
        this.familyGrades
          .filter((g) => !this.filterSubjectId() || g.subject_id === this.filterSubjectId())
          .filter((g) => monthly ? g.month === month : !g.month && (!this.filterTerm() || g.term === this.filterTerm()))
          .map((g) => ({ ...(g as unknown as GradeRow), student_name: g.student_name ?? undefined, subject_name: g.subject_name ?? undefined })),
      );
      this.loading.set(false);
      return;
    }
    let q = this.database.client.from(monthly ? 'monthly_grades' : 'grades').select(GRADE_SELECTION);
    if (this.filterStudentId()) q = q.eq('student_id', this.filterStudentId());
    if (this.filterClassId()) q = q.eq('class_id', this.filterClassId());
    if (this.filterSubjectId()) q = q.eq('subject_id', this.filterSubjectId());
    if (monthly) q = q.eq('month', month);
    else if (this.filterTerm()) q = q.eq('term', this.filterTerm());
    const { data, error } = await q.order('created_at', { ascending: false }).limit(100);
    if (request !== this.gradesRequest) return;
    this.grades.set((data ?? []).map(mapGrade));
    if (error) this.listError.set('نمره‌ها بارگذاری نشدند.');
    this.loading.set(false);
    await sheet;
  }

  private async loadSheet(keepColumns = false) {
    const request = ++this.sheetRequest;
    this.sheetError.set(null);
    this.sheetSaved.set(null);
    this.sheet.set([]);
    this.monthlyMarks.set([]);
    this.sheetLoading.set(this.sheetReady());
    if (!this.sheetReady()) return;
    const classId = this.filterClassId();
    const subjectId = this.filterSubjectId();
    const monthly = this.monthly();
    const period = monthly ? this.selectedMonth() : this.filterTerm();
    try {
      const [students, marks] = await Promise.all([
        this.database.client.from('profiles').select('id, full_name').eq('role', 'student').eq('class_id', classId).order('full_name'),
        this.database.client.from(monthly ? 'monthly_grades' : 'grades').select(monthly ? GRADE_SELECTION : '*')
          .eq('class_id', classId).eq('subject_id', subjectId).eq(monthly ? 'month' : 'term', period)
          .order('created_at', { ascending: false }),
      ]);
      if (request !== this.sheetRequest) return;
      if (students.error || marks.error) throw new Error('برگهٔ نمرات کلاس بارگذاری نشد.');
      const grades = (marks.data ?? []).map(mapGrade);
      const columns = new Map<string, Map<number, GradeRow>>();
      let highestSlot = monthly ? Math.max(3, keepColumns ? this.slotCount() : 0) : 1;
      for (const grade of grades) {
        const slot = monthly ? grade.assessment_slot ?? 1 : 1;
        highestSlot = Math.max(highestSlot, slot);
        const bySlot = columns.get(grade.student_id) ?? new Map<number, GradeRow>();
        if (!bySlot.has(slot)) bySlot.set(slot, grade);
        columns.set(grade.student_id, bySlot);
      }
      this.slotCount.set(highestSlot);
      this.sheet.set(((students.data ?? []) as Profile[]).map((student) => ({
        student_id: student.id,
        full_name: student.full_name,
        cells: Array.from({ length: highestSlot }, (_, index) => sheetCell(columns.get(student.id)?.get(index + 1))),
      })));
      if (monthly) this.monthlyMarks.set(grades);
    } catch (e: unknown) {
      if (request === this.sheetRequest) this.sheetError.set(e instanceof Error ? e.message : 'برگهٔ نمرات کلاس بارگذاری نشد.');
    } finally {
      if (request === this.sheetRequest) this.sheetLoading.set(false);
    }
  }

  protected changed(cell: SheetCell): boolean {
    return cell.score !== null && (cell.score !== cell.saved.score || cell.note.trim() !== cell.saved.note);
  }

  protected touchSheet() {
    this.sheet.update((rows) => [...rows]);
    this.sheetSaved.set(null);
  }

  protected addColumn() {
    if (this.slotCount() >= 999) return;
    this.slotCount.update((count) => count + 1);
    this.sheet.update((rows) => rows.map((row) => ({ ...row, cells: [...row.cells, sheetCell()] })));
  }

  protected async saveSheet() {
    if (this.sheetSaving() || !this.sheetReady()) return;
    const monthly = this.monthly();
    const context = { subject_id: this.filterSubjectId(), class_id: this.filterClassId() };
    const values = this.sheet().flatMap((row) => row.cells.flatMap<SheetWrite>((cell, index) => {
      if (!this.changed(cell)) return [];
      const mark = { score: cell.score, note: cell.note.trim() };
      if (monthly) return [{ ...context, score: cell.score, student_id: row.student_id, month: this.selectedMonth(), assessment_slot: index + 1 }];
      if (cell.grade_id) return [{ id: cell.grade_id, ...mark }];
      return [{
        ...context, ...mark, student_id: row.student_id, term: this.filterTerm(), academic_year: new Date().getFullYear().toString(),
      }];
    }));
    if (!values.length) return;
    if (values.some(({ score }) => score === null || !Number.isFinite(score) || score < 0 || score > 20)) {
      this.sheetError.set('نمره باید بین ۰ تا ۲۰ باشد.');
      return;
    }
    this.sheetSaving.set(true);
    this.sheetError.set(null);
    try {
      const { error } = await this.database.client.from(monthly ? 'monthly_grades' : 'grades').upsert(values);
      if (error) throw new Error(error.message);
      await Promise.all([this.loadGrades(false), this.loadSheet(true)]);
      this.sheetSaved.set(`${formatCount(values.length)} نمره ثبت شد.`);
    } catch (e: unknown) {
      this.sheetError.set(e instanceof Error ? e.message : 'نمره‌ها ذخیره نشدند.');
    } finally {
      this.sheetSaving.set(false);
    }
  }

  protected monthLabel(month: string): string {
    const [year, value] = month.split('-');
    const label = this.months.find((item) => item.value === value)?.label;
    return label ? `${label} ${toPersianDigits(year)}` : month;
  }

  protected exportMonthlyReport() {
    const { total, students } = this.monthlyReport();
    const slots = Math.max(...students.map((student) => student.scores.reduce<number>((last, score, index) => score === null ? last : index + 1, 0)), 0);
    const round = (value: number | null) => value === null ? null : Math.round(value * 100) / 100;
    const statistics = ({ count, average, percent, deviation }: typeof total) =>
      [count, round(average), round(percent), round(deviation)];
    const csv = gradeReportCsv([
      ['ماه', this.monthLabel(this.selectedMonth())],
      ['کلاس', this.classes().find((item) => item.id === this.filterClassId())?.name ?? ''],
      ['درس', this.classSubjectOptions().find((item) => item.id === this.filterSubjectId())?.name ?? ''],
      ['دانش‌آموز', ...Array.from({ length: slots }, (_, index) => `نمرهٔ ${index + 1}`), 'تعداد نمره', 'میانگین از ۲۰', 'درصد معادل', 'انحراف معیار'],
      ...students.map((student) => [student.name, ...student.scores.slice(0, slots), ...statistics(student.stats)]),
      ['کل کلاس', ...Array<null>(slots).fill(null), ...statistics(total)],
    ]);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `grade-report-${this.selectedMonth()}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  protected termLabel(t: string): string {
    return { term1: 'ترم اول', term2: 'ترم دوم', term3: 'ترم سوم', final: 'پایانی' }[t] ?? t;
  }

  protected openModal() {
    this.editingId.set(null);
    this.editingGrade.set(null);
    this.mForm = { student_id: '', subject_id: '', term: '', score: null, note: '' };
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected editGrade(grade: GradeRow) {
    this.editingId.set(grade.id);
    this.editingGrade.set(grade);
    this.mForm = { student_id: grade.student_id, subject_id: grade.subject_id, term: grade.term ?? '', score: Number(grade.score), note: grade.note ?? '' };
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected closeModal() { this.showModal.set(false); }

  protected async saveGrade() {
    if (this.saving()) return;
    const { score, note, student_id, subject_id, term } = this.mForm;
    if (score === null || !Number.isFinite(score) || score < 0 || score > 20) {
      this.modalError.set('نمره باید بین ۰ تا ۲۰ باشد.');
      return;
    }
    const existing = this.editingGrade();
    this.saving.set(true);
    this.modalError.set(null);
    try {
      if (existing?.month) {
        const { class_id, student_id, subject_id, month, assessment_slot } = existing;
        const { error } = await this.database.client.from('monthly_grades')
          .upsert({ class_id, student_id, subject_id, month, assessment_slot, score, note });
        if (error) throw new Error(error.message);
      } else {
        const class_id = this.filterClassId() || existing?.class_id;
        if (!student_id || !subject_id || !term || !class_id) throw new Error('کلاس، دانش‌آموز، درس و ترم را انتخاب کنید.');
        const payload = { student_id, subject_id, class_id, term: term as Grade['term'], score, note, academic_year: existing?.academic_year ?? new Date().getFullYear().toString() };
        const table = this.database.client.from('grades');
        const { error } = existing ? await table.update(payload).eq('id', existing.id) : await table.insert(payload);
        if (error) throw new Error(error.message);
      }
      this.closeModal();
      await this.loadGrades();
    } catch (e: unknown) {
      this.modalError.set(e instanceof Error ? e.message : 'نمره ذخیره نشد.');
    } finally {
      this.saving.set(false);
    }
  }
}
