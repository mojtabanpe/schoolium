import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import type { Class, Profile, Subject } from '@schoolium/models';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { PersianCountPipe } from '@schoolium/numerals-ui';
import { AcademicsApi } from '../academics/academics-api';
import { ClassSubjectsService } from '../../shared/class-subjects';
import { TeacherClassesService } from '../../shared/teacher-classes';

/** One editable row of the curriculum panel. */
interface CurriculumRow {
  subjectId: string;
  teacherId: string;
  weeklyHours: number | null;
}

interface ClassWithTeacher extends Class {
  teacher_name?: string;
}

@Component({
  selector: 'gam-classes',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows, PersianCountPipe],
  templateUrl: './classes.html',
})
export class Classes implements OnInit {
  private readonly database = inject(DatabaseService);
  private readonly academics = inject(AcademicsApi);
  private readonly classSubjects = inject(ClassSubjectsService);
  private readonly auth = inject(AuthService);
  private readonly teacherClasses = inject(TeacherClassesService);
  protected readonly loading = signal(true);
  /**
   * Creating, editing and filling classes is the office's job (`manage_classes`).
   * A teacher opens this screen too, but only to see their own classes: the ones
   * they are homeroom teacher of, and the ones they teach a subject in.
   */
  protected readonly canManage = computed(
    () => this.auth.isSuperAdmin() || this.auth.hasPermission('manage_classes'),
  );
  /** For a teacher: the subjects they teach in each of their classes. */
  protected readonly mySubjects = signal<Record<string, string[]>>({});
  protected readonly classes = signal<ClassWithTeacher[]>([]);
  protected readonly teachers = signal<Profile[]>([]);
  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected form = { name: '', grade_level: '', academic_year: '', teacher_id: '' };

  /* ── P9-9: the class's curriculum ─────────────────────────────────────────── */

  /** The class whose subjects are open, if any. */
  protected readonly curriculumOf = signal<ClassWithTeacher | null>(null);
  protected readonly subjects = signal<Subject[]>([]);
  protected readonly curriculumRows = signal<CurriculumRow[]>([]);
  protected readonly curriculumBusy = signal(false);
  protected readonly curriculumError = signal<string | null>(null);
  protected readonly curriculumSaved = signal(false);
  /** Subject counts per class, so the table can say «۵ درس» without opening each. */
  protected readonly subjectCounts = signal<Record<string, number>>({});

  /** Subjects not yet on this class's list — no point offering a duplicate. */
  protected readonly availableSubjects = computed(() => {
    const taken = new Set(this.curriculumRows().map((row) => row.subjectId));
    return this.subjects().filter((subject) => !taken.has(subject.id));
  });

  /* ── The class's roster ───────────────────────────────────────────────────── */

  /** The class whose students are open, if any. */
  protected readonly rosterOf = signal<ClassWithTeacher | null>(null);
  /** Every student; each carries the one class they sit in (`class_id`). */
  protected readonly allStudents = signal<Profile[]>([]);
  /** Ticked student ids; saving sets their `class_id` to this class. */
  protected readonly rosterSelected = signal<Set<string>>(new Set());
  protected readonly rosterBusy = signal(false);
  protected readonly rosterError = signal<string | null>(null);
  protected readonly rosterSaved = signal(false);
  protected readonly rosterSearch = signal('');
  /** Student counts per class, for the table. */
  protected readonly studentCounts = signal<Record<string, number>>({});

  protected readonly rosterShown = computed(() => {
    const term = this.rosterSearch().trim().toLowerCase();
    return this.allStudents().filter((s) => !term || s.full_name.toLowerCase().includes(term));
  });

  async ngOnInit() {
    await Promise.all([this.loadClasses(), this.loadTeachers(), this.loadSubjects(), this.loadStudents()]);
    await this.loadCounts();
  }

  private async loadStudents() {
    const { data } = await this.database.client.from('profiles').select('*').eq('role', 'student').order('full_name');
    const students = (data ?? []) as Profile[];
    this.allStudents.set(students);
    const counts: Record<string, number> = {};
    for (const s of students) if (s.class_id) counts[s.class_id] = (counts[s.class_id] ?? 0) + 1;
    this.studentCounts.set(counts);
  }

  protected async openRoster(item: ClassWithTeacher) {
    this.rosterOf.set(item);
    this.rosterError.set(null);
    this.rosterSaved.set(false);
    this.rosterSearch.set('');
    this.rosterBusy.set(true);
    try {
      await this.loadStudents();
      this.rosterSelected.set(new Set(this.allStudents().filter((s) => s.class_id === item.id).map((s) => s.id)));
    } catch (e: unknown) {
      this.rosterError.set(e instanceof Error ? e.message : 'دریافت دانش‌آموزان کلاس ناموفق بود');
    } finally {
      this.rosterBusy.set(false);
    }
  }

  protected closeRoster() {
    this.rosterOf.set(null);
  }

  /** The name of the class a student sits in, when it is not the open one. */
  protected otherClassName(student: Profile): string | null {
    const open = this.rosterOf()?.id;
    if (!student.class_id || student.class_id === open) return null;
    return this.classes().find((c) => c.id === student.class_id)?.name ?? 'کلاس دیگر';
  }

  protected toggleStudent(student: Profile) {
    if (this.otherClassName(student)) return;
    const id = student.id;
    this.rosterSaved.set(false);
    this.rosterSelected.update((set) => {
      const next = new Set(set);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  /** Only the difference is written: ticked students join this class, unticked ones leave it. */
  protected async saveRoster() {
    const item = this.rosterOf();
    if (!item) return;
    this.rosterBusy.set(true);
    this.rosterError.set(null);
    try {
      const selected = this.rosterSelected();
      const changes = this.allStudents().flatMap((s): { id: string; class_id: string | null }[] => {
        const inClass = s.class_id === item.id;
        if (selected.has(s.id) && !inClass) return [{ id: s.id, class_id: item.id }];
        if (!selected.has(s.id) && inClass) return [{ id: s.id, class_id: null }];
        return [];
      });
      for (const change of changes) {
        const { error } = await this.database.client
          .from('profiles')
          .update({ class_id: change.class_id })
          .eq('id', change.id);
        if (error) throw error;
      }
      await this.loadStudents();
      this.rosterSaved.set(true);
    } catch (e: unknown) {
      this.rosterError.set(e instanceof Error ? e.message : 'ذخیرهٔ دانش‌آموزان کلاس ناموفق بود');
    } finally {
      this.rosterBusy.set(false);
    }
  }

  private async loadSubjects() {
    const { data } = await this.database.client.from('subjects').select('*').order('name');
    this.subjects.set((data ?? []) as Subject[]);
  }

  private async loadCounts() {
    try {
      const rows = await this.academics.curriculum();
      const counts: Record<string, number> = {};
      for (const row of rows) counts[row.classId] = (counts[row.classId] ?? 0) + 1;
      this.subjectCounts.set(counts);
    } catch {
      // A count is decoration; the screen still works without it.
      this.subjectCounts.set({});
    }
  }

  protected subjectName(subjectId: string): string {
    return this.subjects().find((subject) => subject.id === subjectId)?.name ?? subjectId;
  }

  protected async openCurriculum(item: ClassWithTeacher) {
    this.curriculumOf.set(item);
    this.curriculumError.set(null);
    this.curriculumSaved.set(false);
    this.curriculumBusy.set(true);
    try {
      const rows = await this.academics.curriculum(item.id);
      this.curriculumRows.set(
        rows.map((row) => ({
          subjectId: row.subjectId,
          teacherId: row.teacherId ?? '',
          weeklyHours: row.weeklyHours,
        })),
      );
    } catch (e: unknown) {
      this.curriculumError.set(e instanceof Error ? e.message : 'دریافت درس‌های کلاس ناموفق بود');
      this.curriculumRows.set([]);
    } finally {
      this.curriculumBusy.set(false);
    }
  }

  protected closeCurriculum() {
    this.curriculumOf.set(null);
  }

  protected addCurriculumRow(subjectId: string) {
    if (!subjectId) return;
    this.curriculumSaved.set(false);
    this.curriculumRows.update((rows) => [...rows, { subjectId, teacherId: '', weeklyHours: null }]);
  }

  protected removeCurriculumRow(subjectId: string) {
    this.curriculumSaved.set(false);
    this.curriculumRows.update((rows) => rows.filter((row) => row.subjectId !== subjectId));
  }

  protected setRowTeacher(subjectId: string, teacherId: string) {
    this.curriculumSaved.set(false);
    this.curriculumRows.update((rows) =>
      rows.map((row) => (row.subjectId === subjectId ? { ...row, teacherId } : row)),
    );
  }

  /** The whole list is sent at once, the way the timetable is: the screen edits a list. */
  protected async saveCurriculum() {
    const item = this.curriculumOf();
    if (!item) return;
    this.curriculumBusy.set(true);
    this.curriculumError.set(null);
    try {
      await this.academics.replaceCurriculum(
        item.id,
        this.curriculumRows().map((row) => ({
          subjectId: row.subjectId,
          teacherId: row.teacherId || undefined,
          weeklyHours: row.weeklyHours ?? undefined,
        })),
      );
      // The grade, assignment and exam forms read this list through a cache; a
      // curriculum edited here must show up there without a reload (P9-10).
      this.classSubjects.forget(item.id);
      this.curriculumSaved.set(true);
      await this.loadCounts();
    } catch (e: unknown) {
      this.curriculumError.set(e instanceof Error ? e.message : 'ذخیرهٔ درس‌های کلاس ناموفق بود');
    } finally {
      this.curriculumBusy.set(false);
    }
  }

  private async loadClasses() {
    this.loading.set(true);
    const { data } = await this.database.client
      .from('classes')
      .select('*, profiles!classes_teacher_id_fkey(full_name)')
      .order('name');
    const mapped = (data ?? []).map((c: Record<string, unknown>) => ({
      ...(c as unknown as Class),
      teacher_name: (c['profiles'] as { full_name: string } | null)?.full_name,
    }));
    if (this.canManage()) {
      this.classes.set(mapped);
    } else {
      const teaching = await this.academics.myCurriculum().catch(() => []);
      const subjects: Record<string, string[]> = {};
      for (const row of teaching) {
        (subjects[row.classId] ??= []).push(row.subjectName ?? '—');
      }
      this.mySubjects.set(subjects);
      this.classes.set(await this.teacherClasses.narrow(mapped, true));
    }
    this.loading.set(false);
  }

  private async loadTeachers() {
    const { data } = await this.database.client.from('profiles').select('*').eq('role', 'teacher').order('full_name');
    this.teachers.set((data ?? []) as Profile[]);
  }

  protected openModal() { this.editingId.set(null); this.form = { name: '', grade_level: '', academic_year: '', teacher_id: '' }; this.modalError.set(null); this.showModal.set(true); }
  protected editClass(c: ClassWithTeacher) { this.editingId.set(c.id); this.form = { name: c.name, grade_level: c.grade_level ?? '', academic_year: c.academic_year ?? '', teacher_id: c.teacher_id ?? '' }; this.modalError.set(null); this.showModal.set(true); }
  protected closeModal() { this.showModal.set(false); }

  protected async saveClass() {
    this.saving.set(true); this.modalError.set(null);
    try {
      const payload = { name: this.form.name, grade_level: this.form.grade_level, academic_year: this.form.academic_year, teacher_id: this.form.teacher_id || null };
      const id = this.editingId();
      if (id) {
        const { error } = await this.database.client.from('classes').update(payload).eq('id', id);
        if (error) throw error;
      } else {
        const { error } = await this.database.client.from('classes').insert(payload);
        if (error) throw error;
      }
      this.showModal.set(false);
      await this.loadClasses();
    } catch (e: unknown) {
      this.modalError.set(e instanceof Error ? e.message : 'خطا');
    } finally {
      this.saving.set(false);
    }
  }
}
