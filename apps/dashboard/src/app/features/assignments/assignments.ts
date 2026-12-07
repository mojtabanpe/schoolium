import { OwnerFiles } from '../../shared/components/owner-files/owner-files';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GamDateInput, JalaliDatePipe } from '@schoolium/date-input';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import type { Assignment, Class, Subject } from '@schoolium/models';
import { AuthService } from '../../core/services/auth';
import {
  AssignmentsApi,
  type AssignmentReport,
  type MyAssignment,
  type Rubric,
  type SubmissionsView,
} from './assignments-api';
import { DatabaseService } from '../../core/services/database.service';
import { ClassSubjectsService } from '../../shared/class-subjects';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { GamNumberInput } from '@schoolium/numerals-ui';
import { PersianCountPipe, PersianNumberPipe, PersianPercentPipe } from '@schoolium/numerals-ui';
import { TeacherClassesService } from '../../shared/teacher-classes';

interface AssignmentRow extends Assignment {
  class_name?: string;
  subject_name?: string;
  teacher_name?: string;
}

@Component({
  selector: 'gam-assignments',
  imports: [OwnerFiles, FormsModule, JalaliDatePipe, HlmInput, HlmButton, HlmLabel, SkeletonRows, GamDateInput, GamNumberInput, PersianCountPipe, PersianNumberPipe, PersianPercentPipe],
  templateUrl: './assignments.html',
})
export class Assignments implements OnInit {
  private readonly database = inject(DatabaseService);
  private readonly api = inject(AssignmentsApi);
  private readonly classSubjects = inject(ClassSubjectsService);
  protected readonly auth = inject(AuthService);
  private readonly teacherClasses = inject(TeacherClassesService);

  protected readonly loading = signal(true);
  protected readonly assignments = signal<AssignmentRow[]>([]);
  protected readonly filterClassId = signal('');
  protected readonly filterTeacherId = signal('');
  protected readonly filteredAssignments = computed(() => this.assignments().filter((row) =>
    (!this.filterClassId() || row.class_id === this.filterClassId()) &&
    (!this.filterTeacherId() || row.teacher_id === this.filterTeacherId()),
  ));
  protected readonly assignmentTeachers = computed(() => {
    const teachers = new Map<string, string>();
    for (const row of this.assignments()) {
      if (row.teacher_id) teachers.set(row.teacher_id, row.teacher_name || 'نام معلم ثبت نشده');
    }
    return [...teachers].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'fa'));
  });
  protected readonly classes = signal<Class[]>([]);
  protected readonly subjects = signal<Subject[]>([]);
  /** P9-10. The subjects of the class picked in the modal; see `ClassSubjectsService`. */
  protected readonly classSubjectOptions = signal<Subject[]>([]);
  protected readonly subjectsScoped = signal(false);
  /** P13-5. False when a picked class's curriculum names none of this teacher's subjects. */
  protected readonly subjectsMine = signal(false);
  /** P13-4. False when the picked classes share no subject and the union is offered. */
  protected readonly subjectsShared = signal(true);
  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  /**
   * P13-4. One task, several classes: the same homework is set to 10-A and 10-B in one
   * go. Each class still gets its own `assignments` row — submissions, marking and the
   * delivery report are all keyed on one class — so this form writes as many rows as
   * there are ticked classes. Editing stays one class, because the row being edited is
   * one class's.
   */
  protected mForm = { title: '', description: '', class_ids: [] as string[], subject_id: '', due_date: '' };

  protected readonly view = signal<'list' | 'marking' | 'mine' | 'rubrics' | 'report'>('list');
  protected readonly marking = signal<SubmissionsView | null>(null);
  protected readonly mine = signal<MyAssignment[]>([]);
  protected readonly rubrics = signal<Rubric[]>([]);
  protected readonly report = signal<AssignmentReport | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);
  protected markingAssignmentId = '';
  protected gradeDraft: Record<string, { score: string; feedback: string; criteria: Record<string, string> }> = {};
  protected submitDraft = { assignmentId: '', text: '', files: [] as File[] };
  protected rubricForm = {
    title: '',
    description: '',
    criteria: [{ title: '', maxScore: 5, sortOrder: 0 }],
  };

  protected readonly canEdit = computed(() => this.auth.isSuperAdmin() || this.auth.isAdmin() || this.auth.isTeacher());
  /** P13-6. Retiring a rubric is the office's, as `@Roles(ADMIN)` on the route says. */
  protected readonly canDeleteRubric = computed(() => this.auth.isSuperAdmin() || this.auth.isAdmin());
  /** The rubric the confirm sheet is about; the project forbids the browser's confirm(). */
  protected readonly deletingRubric = signal<Rubric | null>(null);

  async ngOnInit() {
    // Students and parents cannot read the `assignments` table through the data
    // gateway at all (see `data.service.ts`); their list comes from `/assignments/mine`.
    if (!this.canEdit()) {
      this.view.set('mine');
      await this.loadMine();
      this.loading.set(false);
      return;
    }
    await Promise.all([this.loadClasses(), this.loadSubjects(), this.load()]);
  }

  private async loadClasses() {
    const { data } = await this.database.client.from('classes').select('*').order('name');
    this.classes.set(await this.teacherClasses.narrow((data ?? []) as Class[], this.auth.isTeacher()));
  }

  private async loadSubjects() {
    const { data } = await this.database.client.from('subjects').select('*').order('name');
    this.subjects.set((data ?? []) as Subject[]);
  }

  private async load() {
    this.loading.set(true);
    let q = this.database.client
      .from('assignments')
      .select('*, classes!assignments_class_id_fkey(name), subjects!assignments_subject_id_fkey(name), profiles!assignments_teacher_id_fkey(full_name)');

    if (this.auth.isTeacher()) {
      q = q.eq('teacher_id', this.auth._profile()?.id ?? '');
    }

    const { data } = await q.order('due_date', { ascending: false });
    const mapped = (data ?? []).map((a: Record<string, unknown>) => ({
      ...(a as unknown as Assignment),
      class_name: (a['classes'] as { name: string } | null)?.name,
      subject_name: (a['subjects'] as { name: string } | null)?.name,
      teacher_name: (a['profiles'] as { full_name: string } | null)?.full_name,
    }));
    this.assignments.set(mapped);
    this.loading.set(false);
  }

  protected async show(view: 'list' | 'marking' | 'mine' | 'rubrics' | 'report') {
    this.view.set(view);
    this.clearMessages();
    try {
      if (view === 'mine') await this.loadMine();
      if (view === 'rubrics') this.rubrics.set(await this.api.rubrics());
      if (view === 'report') this.report.set(await this.api.report());
    } catch (error) {
      this.fail(error);
    }
  }

  protected async loadMine() {
    this.mine.set(await this.api.mine());
  }

  protected async openMarking(assignmentId: string) {
    this.markingAssignmentId = assignmentId;
    this.view.set('marking');
    this.clearMessages();
    try {
      const view = await this.api.submissions(assignmentId);
      this.marking.set(view);
      this.gradeDraft = {};
      for (const submission of view.submissions) {
        this.gradeDraft[submission.id] = {
          score: submission.grade ? String(submission.grade.score) : '',
          feedback: submission.grade?.feedback ?? '',
          criteria: Object.fromEntries(
            (submission.grade?.criteria ?? []).map((row) => [row.criterionId, String(row.score)]),
          ),
        };
      }
      if (!this.rubrics().length) this.rubrics.set(await this.api.rubrics());
    } catch (error) {
      this.fail(error);
    }
  }

  protected async saveGrade(submissionId: string) {
    const draft = this.gradeDraft[submissionId];
    const rubric = this.marking()?.rubric;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.grade(submissionId, {
        feedback: draft.feedback || undefined,
        ...(rubric
          ? {
              criteria: rubric.criteria.map((criterion) => ({
                criterionId: criterion.id,
                score: Number(draft.criteria[criterion.id] ?? 0),
              })),
            }
          : { score: Number(draft.score) }),
      });
      this.success.set('نمره ثبت شد.');
      await this.openMarking(this.markingAssignmentId);
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async attachRubric(rubricId: string) {
    if (!rubricId) return;
    this.clearMessages();
    try {
      await this.api.attachRubric(this.markingAssignmentId, rubricId);
      await this.openMarking(this.markingAssignmentId);
      this.success.set('کارنامه ارزیابی به تکلیف وصل شد.');
    } catch (error) {
      this.fail(error);
    }
  }

  /** A criterion typed by mistake comes off the form before it is ever saved. */
  protected removeCriterion(index: number) {
    if (this.rubricForm.criteria.length === 1) return;
    this.rubricForm.criteria = this.rubricForm.criteria
      .filter((_, position) => position !== index)
      .map((item, position) => ({ ...item, sortOrder: position }));
  }

  /**
   * P13-6. A rubric that was only ever a trial had no way off the screen. It is
   * retired rather than erased — a mark given under it still names its criteria — so
   * it leaves every list, including the picker on a marking sheet.
   */
  protected async deleteRubric() {
    const rubric = this.deletingRubric();
    if (!rubric) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.deleteRubric(rubric.id);
      this.deletingRubric.set(null);
      this.rubrics.set(await this.api.rubrics());
      this.success.set('کارنامه ارزیابی حذف شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected addCriterion() {
    this.rubricForm.criteria = [
      ...this.rubricForm.criteria,
      { title: '', maxScore: 5, sortOrder: this.rubricForm.criteria.length },
    ];
  }

  protected async saveRubric() {
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.createRubric({
        title: this.rubricForm.title,
        description: this.rubricForm.description || undefined,
        criteria: this.rubricForm.criteria.map((item, index) => ({
          title: item.title,
          maxScore: Number(item.maxScore),
          sortOrder: index,
        })),
      });
      this.rubricForm = { title: '', description: '', criteria: [{ title: '', maxScore: 5, sortOrder: 0 }] };
      this.rubrics.set(await this.api.rubrics());
      this.success.set('کارنامه ارزیابی ساخته شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected openSubmit(assignmentId: string) {
    this.submitDraft = { assignmentId, text: '', files: [] };
  }
  protected chooseSubmitFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const picked = Array.from(input.files ?? []);
    if (picked.length) {
      this.submitDraft.files = [...this.submitDraft.files, ...picked];
    }
    input.value = '';
  }
  protected removeSubmitFile(index: number) {
    this.submitDraft.files = this.submitDraft.files.filter((_, i) => i !== index);
  }
  protected async submitAnswer() {
    const draft = this.submitDraft;
    if (!draft.assignmentId) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      const attachments = [];
      for (const file of draft.files) {
        const path = `${this.auth._profile()?.id}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const result = await this.database.client.storage
          .from('assignment-submissions')
          .upload(path, file);
        if (result.error) throw new Error(result.error.message);
        attachments.push({
          url: this.database.client.storage
            .from('assignment-submissions')
            .getPublicUrl(path).data.publicUrl,
          fileName: file.name,
          mimeType: file.type || undefined,
          sizeBytes: file.size,
        });
      }
      await this.api.submit(draft.assignmentId, { text: draft.text, attachments });
      this.submitDraft = { assignmentId: '', text: '', files: [] };
      this.success.set('پاسخ شما ثبت شد.');
      await this.loadMine();
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  private clearMessages() {
    this.error.set(null);
    this.success.set(null);
  }
  private fail(error: unknown) {
    this.error.set(error instanceof Error ? error.message : 'خطا');
  }

  protected openModal() {
    this.editingId.set(null);
    this.mForm = { title: '', description: '', class_ids: [], subject_id: '', due_date: '' };
    this.classSubjectOptions.set(this.subjects());
    this.subjectsScoped.set(false);
    this.subjectsMine.set(false);
    this.subjectsShared.set(true);
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected async editAssignment(a: AssignmentRow) {
    this.editingId.set(a.id);
    this.mForm = { title: a.title, description: a.description ?? '', class_ids: [a.class_id], subject_id: a.subject_id, due_date: a.due_date ?? '' };
    this.modalError.set(null);
    this.showModal.set(true);
    await this.refreshSubjects({ keepSubject: true });
  }

  protected isClassPicked(classId: string) {
    return this.mForm.class_ids.includes(classId);
  }

  /** Ticking a class on an edit replaces the one being edited; on a new task it adds. */
  protected async toggleClass(classId: string) {
    if (this.editingId()) {
      this.mForm.class_ids = [classId];
    } else {
      this.mForm.class_ids = this.isClassPicked(classId)
        ? this.mForm.class_ids.filter((id) => id !== classId)
        : [...this.mForm.class_ids, classId];
    }
    await this.refreshSubjects();
  }

  /**
   * The classes are picked inside this modal, so the subject list follows them there.
   * A teacher is offered the subjects they are down to teach in those classes rather
   * than the classes' whole curriculum (P13-5) — the office keeps the full list,
   * because it files tasks on everyone's behalf. An already-chosen subject the new
   * list no longer offers is cleared rather than left showing, except when the modal
   * is opening on an existing assignment, whose subject is a record, not a choice.
   */
  protected async refreshSubjects(options: { keepSubject?: boolean } = {}) {
    const classIds = [...this.mForm.class_ids];
    if (!classIds.length) {
      this.classSubjectOptions.set(this.subjects());
      this.subjectsScoped.set(false);
      this.subjectsMine.set(false);
      this.subjectsShared.set(true);
      return;
    }
    const { subjects, scoped, mine, shared } = await this.classSubjects.subjectsForClasses(
      classIds,
      this.subjects(),
      { teacherId: this.auth.isTeacher() ? (this.auth._profile()?.id ?? null) : null },
    );
    // The ticked classes may have changed while the curricula loaded.
    if (this.mForm.class_ids.join() !== classIds.join()) return;
    this.classSubjectOptions.set(subjects);
    this.subjectsScoped.set(scoped);
    this.subjectsMine.set(mine);
    this.subjectsShared.set(shared);
    if (
      !options.keepSubject &&
      scoped &&
      this.mForm.subject_id &&
      !subjects.some((item) => item.id === this.mForm.subject_id)
    ) {
      this.mForm.subject_id = '';
    }
  }

  protected closeModal() { this.showModal.set(false); }

  protected async deleteAssignment(id: string) {
    await this.database.client.from('assignments').delete().eq('id', id);
    await this.load();
  }

  protected async save() {
    this.saving.set(true); this.modalError.set(null);
    try {
      if (!this.mForm.title.trim()) throw new Error('عنوان الزامی است');
      if (!this.mForm.class_ids.length) throw new Error('دست‌کم یک کلاس را انتخاب کنید');
      const base = {
        title: this.mForm.title,
        description: this.mForm.description,
        subject_id: this.mForm.subject_id,
        due_date: this.mForm.due_date || null,
      };
      const id = this.editingId();
      if (id) {
        const { error } = await this.database.client
          .from('assignments')
          .update({ ...base, class_id: this.mForm.class_ids[0] })
          .eq('id', id);
        if (error) throw error;
      } else {
        // One row per class, written one at a time so a class the gateway refuses
        // names itself in the error rather than failing the whole batch silently.
        for (const classId of this.mForm.class_ids) {
          const { error } = await this.database.client
            .from('assignments')
            .insert({ ...base, class_id: classId, teacher_id: this.auth._profile()?.id ?? null });
          if (error) throw error;
        }
      }
      this.showModal.set(false);
      await this.load();
    } catch (e: unknown) {
      this.modalError.set(e instanceof Error ? e.message : 'خطا');
    } finally {
      this.saving.set(false);
    }
  }
}
