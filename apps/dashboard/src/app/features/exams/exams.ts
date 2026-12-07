import { OwnerFiles } from '../../shared/components/owner-files/owner-files';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GamDateInput, JalaliDatePipe, schoolDateTimeToIso } from '@schoolium/date-input';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { HlmLabel } from '@schoolium/label';
import type { Class, Subject } from '@schoolium/models';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import { ClassSubjectsService } from '../../shared/class-subjects';
import {
  ExamsApi,
  type AttemptsView,
  type CalendarEntry,
  type Exam,
  type ExamAttempt,
  type ExamKind,
  type ExamPaper,
  type Question,
  type QuestionBank,
} from './exams-api';
import { GamNumberInput } from '@schoolium/numerals-ui';
import { PersianCountPipe, PersianNumberPipe } from '@schoolium/numerals-ui';

@Component({
  selector: 'gam-exams',
  imports: [OwnerFiles, FormsModule, JalaliDatePipe, HlmInput, HlmButton, HlmLabel, GamDateInput, GamNumberInput, PersianCountPipe, PersianNumberPipe],
  templateUrl: './exams.html',
})
export class Exams implements OnInit {
  private readonly api = inject(ExamsApi);
  private readonly database = inject(DatabaseService);
  private readonly classSubjects = inject(ClassSubjectsService);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);

  protected readonly classes = signal<Class[]>([]);
  /**
   * P9-10. An exam always had a `subjectId` in the API and no way to set it here, so
   * every paper this screen created was filed under no subject at all — which is why
   * the per-subject half of the report card had nothing from exams in it. The list is
   * the chosen class's curriculum.
   */
  protected readonly classSubjectOptions = signal<Subject[]>([]);
  protected readonly subjectsScoped = signal(false);
  protected readonly subjectsLoading = signal(false);
  protected readonly subjectsFallbackAll = signal(false);
  private subjectRequest = 0;
  protected readonly exams = signal<Exam[]>([]);
  protected readonly banks = signal<QuestionBank[]>([]);
  protected readonly questions = signal<Question[]>([]);
  protected readonly paper = signal<ExamPaper | null>(null);
  protected readonly attempts = signal<AttemptsView | null>(null);
  protected readonly calendar = signal<CalendarEntry[]>([]);
  protected readonly myAttempts = signal<ExamAttempt[]>([]);
  protected readonly sitting = signal<ExamPaper | null>(null);
  protected readonly openAttempt = signal<ExamAttempt | null>(null);

  protected readonly section = signal<'exams' | 'banks' | 'calendar' | 'mine'>('exams');
  protected selectedBankId = '';
  protected readonly selectedQuestions = signal<Question[]>([]);
  protected readonly editingQuestionId = signal<string | null>(null);
  protected examForm: {
    kind: ExamKind;
    title: string;
    classIds: string[];
    subjectId: string;
    scheduledAt: string;
    durationMinutes: number | null;
    totalPoints: number | null;
  } = blankExamForm();
  protected bankForm = { title: '', description: '' };
  protected questionForm = {
    kind: 'MULTIPLE_CHOICE' as Question['kind'],
    text: '',
    topic: '',
    defaultPoints: 1,
    correctOptionId: 'a',
    options: [
      { id: 'a', text: '' },
      { id: 'b', text: '' },
      { id: 'c', text: '' },
      { id: 'd', text: '' },
    ],
  };
  /** examQuestionId → answer, for the paper the student is sitting. */
  protected answers: Record<string, { selectedOptionId?: string; text?: string }> = {};
  /** answerId → the teacher's mark for a free response. */
  protected marks: Record<string, { score: string; comment: string }> = {};
  /** attemptId → the one mark and feedback of a paper set as a file. */
  protected wholeMarks: Record<string, { score: number | null; feedback: string }> = {};
  /** The attempt the student is sitting — their answer photos hang off it. */
  protected readonly sittingAttemptId = signal<string | null>(null);

  /** Mirrors the API: a paper with attempts is an admin's to delete. */
  protected canDelete(exam: Exam) {
    return !(exam._count?.attempts ?? 0) || this.auth.isAdmin() || this.auth.isSuperAdmin();
  }

  protected readonly canAuthor = computed(
    () => this.auth.isSuperAdmin() || this.auth.hasPermission('manage_exams'),
  );
  /**
   * Setting, publishing and deleting papers is the office's (admins and «کادر مدرسه»).
   * A teacher only sees the papers of their own subjects and marks the answer sheets.
   */
  protected readonly canSet = computed(
    () => this.auth.isSuperAdmin() || this.auth.isAdmin() || this.auth.isStaff(),
  );

  async ngOnInit() {
    try {
      if (this.canAuthor()) {
        await Promise.all([this.loadClasses(), this.loadExams(), this.canSet() ? this.loadBanks() : Promise.resolve()]);
      } else {
        this.section.set('mine');
        await this.loadMine();
      }
    } catch (error) {
      this.fail(error);
    } finally {
      this.loading.set(false);
    }
  }

  protected async show(section: 'exams' | 'banks' | 'calendar' | 'mine') {
    this.section.set(section);
    this.clearMessages();
    try {
      if (section === 'exams') await this.loadExams();
      if (section === 'banks') await this.loadBanks();
      if (section === 'calendar') this.calendar.set(await this.api.calendar());
      if (section === 'mine') await this.loadMine();
    } catch (error) {
      this.fail(error);
    }
  }

  /**
   * A joint exam is set for several classes at once. The subject list is every
   * subject taught in any of the picked classes, rebuilt as the picks change.
   */
  protected async toggleExamClass(classId: string, checked: boolean) {
    const request = ++this.subjectRequest;
    const ids = new Set(this.examForm.classIds);
    if (checked) ids.add(classId); else ids.delete(classId);
    this.examForm.classIds = this.classes().map((item) => item.id).filter((id) => ids.has(id));
    const picked = [...this.examForm.classIds];
    if (!picked.length) {
      this.examForm.subjectId = '';
      this.classSubjectOptions.set([]);
      this.subjectsScoped.set(false);
      this.subjectsFallbackAll.set(false);
      this.subjectsLoading.set(false);
      return;
    }
    this.classSubjectOptions.set([]);
    this.subjectsLoading.set(true);
    try {
      const catalogue = await this.loadSubjectCatalogue();
      const { subjects, scoped, hasScoped } = await this.classSubjects.scopedSubjectsForClasses(picked, catalogue);
      if (request !== this.subjectRequest) return;
      this.classSubjectOptions.set(subjects);
      this.subjectsScoped.set(scoped);
      this.subjectsFallbackAll.set(!hasScoped);
      if (this.examForm.subjectId && !subjects.some((item) => item.id === this.examForm.subjectId)) {
        this.examForm.subjectId = '';
      }
    } finally {
      if (request === this.subjectRequest) this.subjectsLoading.set(false);
    }
  }

  protected examClassNames(exam: Exam) {
    const ids = exam.classIds?.length ? exam.classIds : [exam.classId];
    return ids.map((id) => this.className(id)).join('، ');
  }

  /** Only fetched when a class is picked — most visits here never open the form. */
  private async loadSubjectCatalogue(): Promise<Subject[]> {
    if (this.subjectCatalogue) return this.subjectCatalogue;
    try {
      const { data, error } = await this.database.client.from('subjects').select('*').order('name');
      if (error || !Array.isArray(data)) return [];
      this.subjectCatalogue = data as Subject[];
      return this.subjectCatalogue;
    } catch {
      return [];
    }
  }
  private subjectCatalogue: Subject[] | null = null;

  private async loadClasses() {
    const { data, error } = await this.database.client.from('classes').select('*').order('name');
    if (error) throw new Error(error.message);
    // a teacher sets no papers here, so the list is only for naming a joint exam's classes
    this.classes.set((data ?? []) as Class[]);
  }
  private async loadExams() {
    this.exams.set(await this.api.exams());
  }
  private async loadBanks() {
    this.banks.set(await this.api.banks());
  }
  private async loadMine() {
    const [attempts, calendar] = await Promise.all([this.api.myAttempts(), this.api.calendar()]);
    this.myAttempts.set(attempts);
    this.calendar.set(calendar);
  }

  // ------------------------------------------------------------------ author

  protected async createExam() {
    if (this.saving()) return;
    if (!this.examForm.title.trim() || !this.examForm.classIds.length) { this.error.set('عنوان و دست‌کم یک کلاس را وارد کنید'); return; }
    this.saving.set(true);
    this.clearMessages();
    try {
      const exam = await this.api.createExam({
        questions: this.selectedQuestions().map((question) => ({ questionId: question.id })),
        kind: this.examForm.kind,
        title: this.examForm.title,
        classIds: this.examForm.classIds,
        subjectId: this.examForm.subjectId || undefined,
        scheduledAt: this.examForm.scheduledAt ? schoolDateTimeToIso(this.examForm.scheduledAt) : undefined,
        durationMinutes: this.examForm.durationMinutes ?? undefined,
        totalPoints: this.examForm.totalPoints ?? undefined,
      });
      this.examForm = blankExamForm();
      this.classSubjectOptions.set([]);
      this.subjectsScoped.set(false);
      await this.loadExams();
      this.selectedQuestions.set([]);
      await this.openPaper(exam.id);
      this.success.set(!this.paper()?.questions.length
        ? 'آزمون ذخیره شد. فایل سؤالات (PDF) را در بخش «فایل‌های پیوست» همین آزمون بارگذاری کنید و سپس آن را منتشر کنید.'
        : 'آزمون ذخیره شد. می‌توانید فایل پیوست کنید و سپس آن را منتشر کنید.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async openPaper(examId: string) {
    this.clearMessages();
    try {
      this.paper.set(await this.api.paper(examId));
      this.attempts.set(null);
      if (!this.banks().length) await this.loadBanks();
    } catch (error) {
      this.fail(error);
    }
  }

  /** Adds one bank question to the open paper, keeping the ones already on it. */
  protected async addToPaper(questionId: string) {
    const paper = this.paper();
    if (!paper) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      const questions = [
        ...paper.questions.map((row) => ({ questionId: row.question.id, points: Number(row.points) })),
        { questionId },
      ];
      this.paper.set(await this.api.setQuestions(paper.exam.id, questions));
      this.success.set('سؤال به آزمون اضافه شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async publish(examId: string) {
    this.clearMessages();
    try {
      await this.api.publish(examId);
      await this.loadExams();
      if (this.paper()?.exam.id === examId) await this.openPaper(examId);
      this.success.set('آزمون منتشر شد و به دانش‌آموزان اطلاع داده شد.');
    } catch (error) {
      this.fail(error);
    }
  }

  /**
   * A paper someone has sat takes its students' marks with it, so the API keeps that
   * to an admin; the question asked here says how many results go.
   */
  protected async deleteExam(exam: Exam) {
    if (this.saving()) return;
    const sat = exam._count?.attempts ?? 0;
    const message = sat
      ? `آزمون «${exam.title}» و پاسخ‌برگ و نمرهٔ ${sat.toLocaleString('fa-IR')} شرکت‌کننده‌اش برای همیشه حذف شود؟`
      : `آزمون «${exam.title}» حذف شود؟ سؤال‌های بانک سؤال سر جایشان می‌مانند.`;
    if (!confirm(message)) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.deleteExam(exam.id);
      if (this.paper()?.exam.id === exam.id) this.paper.set(null);
      if (this.attempts()?.exam.id === exam.id) this.attempts.set(null);
      await this.loadExams();
      this.success.set('آزمون حذف شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async openAttempts(examId: string) {
    this.clearMessages();
    try {
      const view = await this.api.attempts(examId);
      this.attempts.set(view);
      this.paper.set(null);
      this.marks = {};
      this.wholeMarks = {};
      for (const attempt of view.attempts) {
        this.wholeMarks[attempt.id] = { score: attempt.status === 'MARKED' ? Number(attempt.score) : null, feedback: attempt.feedback ?? '' };
        for (const answer of attempt.answers ?? []) {
          this.marks[answer.id] = { score: answer.score === null ? '' : String(answer.score), comment: answer.comment ?? '' };
        }
      }
    } catch (error) {
      this.fail(error);
    }
  }

  /** A paper set as a file has no answer rows — the answer is the photographed sheet. */
  protected filePaper(attempt: ExamAttempt) {
    return !(attempt.answers ?? []).length;
  }

  protected async saveMarks(attempt: ExamAttempt) {
    this.saving.set(true);
    this.clearMessages();
    try {
      if (this.filePaper(attempt)) {
        const mark = this.wholeMarks[attempt.id];
        if (mark?.score === null || mark?.score === undefined) throw new Error('نمرهٔ پاسخ‌برگ را وارد کنید');
        await this.api.markAttempt(attempt.id, { score: mark.score, feedback: mark.feedback || undefined });
        await this.openAttempts(attempt.examId);
        this.success.set('نمره ثبت شد.');
        return;
      }
      await this.api.markAttempt(attempt.id, {
        answers: (attempt.answers ?? [])
          // Multiple choice is already marked; only what a teacher typed is sent.
          .filter((answer) => answer.examQuestion.question.kind === 'FREE_RESPONSE' && this.marks[answer.id]?.score !== '')
          .map((answer) => ({
            answerId: answer.id,
            score: Number(this.marks[answer.id].score),
            comment: this.marks[answer.id].comment || undefined,
          })),
      });
      await this.openAttempts(attempt.examId);
      this.success.set('نمره‌ها ثبت شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async createBank() {
    if (!this.bankForm.title.trim()) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.createBank({ title: this.bankForm.title, description: this.bankForm.description || undefined });
      this.bankForm = { title: '', description: '' };
      await this.loadBanks();
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async openBank(bankId: string) {
    this.cancelEdit();
    this.selectedBankId = bankId;
    this.clearMessages();
    try {
      this.questions.set(await this.api.questions(bankId));
    } catch (error) {
      this.fail(error);
    }
  }

  protected async deleteBank(bankId: string) {
    const bank = this.banks().find((row) => row.id === bankId);
    if (!bank || this.saving()) return;
    if (!confirm(`بانک «${bank.title}» و همهٔ سؤال‌هایش حذف شود؟`)) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      const result = await this.api.deleteBank(bankId);
      this.selectedQuestions.update((rows) => rows.filter((row) => row.bankId !== bankId));
      if (this.selectedBankId === bankId) { this.selectedBankId = ''; this.questions.set([]); this.cancelEdit(); }
      await this.loadBanks();
      this.success.set(result.retired
        ? 'بانک حذف شد؛ سؤال‌هایی که در آزمون‌های منتشرشده آمده‌اند برای حفظ سابقهٔ آن آزمون‌ها نگه داشته شدند.'
        : 'بانک سؤال حذف شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async deleteQuestion(question: Question) {
    if (this.saving()) return;
    if (!confirm(`سؤال «${question.text.slice(0, 60)}» حذف شود؟`)) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.deleteQuestion(question.id);
      this.selectedQuestions.update((rows) => rows.filter((row) => row.id !== question.id));
      if (this.editingQuestionId() === question.id) this.cancelEdit();
      if (this.selectedBankId) await this.openBank(this.selectedBankId);
      await this.loadBanks();
      this.success.set('سؤال حذف شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected toggleQuestion(question: Question) {
    this.selectedQuestions.update((rows) => rows.some((row) => row.id === question.id)
      ? rows.filter((row) => row.id !== question.id) : [...rows, question]);
  }

  protected selected(question: Question) { return this.selectedQuestions().some((row) => row.id === question.id); }

  protected editQuestion(question: Question) {
    this.selectedBankId = question.bankId ?? this.selectedBankId;
    this.editingQuestionId.set(question.id);
    this.questionForm = {
      kind: question.kind, text: question.text, topic: question.topic ?? '',
      defaultPoints: Number(question.defaultPoints ?? 1), correctOptionId: question.correctOptionId ?? 'a',
      options: question.options?.map((option) => ({ ...option })) ?? ['a', 'b', 'c', 'd'].map((id) => ({ id, text: '' })),
    };
    this.section.set('banks');
  }

  protected cancelEdit() {
    this.editingQuestionId.set(null);
    this.questionForm = { kind: 'MULTIPLE_CHOICE', text: '', topic: '', defaultPoints: 1, correctOptionId: 'a',
      options: ['a', 'b', 'c', 'd'].map((id) => ({ id, text: '' })) };
  }

  protected async addQuestion() {
    if (!this.selectedBankId || !this.questionForm.text.trim()) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      const multipleChoice = this.questionForm.kind === 'MULTIPLE_CHOICE';
      const body = {
        kind: this.questionForm.kind,
        text: this.questionForm.text,
        topic: this.questionForm.topic || undefined,
        defaultPoints: Number(this.questionForm.defaultPoints),
        ...(multipleChoice
          ? {
              options: this.questionForm.options.filter((option) => option.text.trim()),
              correctOptionId: this.questionForm.correctOptionId,
            }
          : {}),
      };
      const editingId = this.editingQuestionId();
      const saved = editingId ? await this.api.updateQuestion(editingId, body) : await this.api.addQuestion(this.selectedBankId, body);
      this.selectedQuestions.update((rows) => editingId ? rows.map((row) => row.id === saved.id ? saved : row) : [...rows, saved]);
      this.editingQuestionId.set(null);
      this.questionForm = {
        ...this.questionForm,
        text: '',
        options: this.questionForm.options.map((option) => ({ ...option, text: '' })),
      };
      await this.openBank(this.selectedBankId);
      const open = this.paper();
      if (editingId && open?.questions.some((row) => row.question.id === editingId)) this.paper.set(await this.api.paper(open.exam.id));
      this.success.set(editingId ? 'ویرایش سؤال ذخیره شد.' : 'سؤال به بانک اضافه شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  // ----------------------------------------------------------------- sitting

  protected async sit(examId: string) {
    this.clearMessages();
    try {
      const attempt = await this.api.startAttempt(examId);
      const paper = await this.api.paper(examId);
      this.sittingAttemptId.set(attempt.id);
      this.sitting.set(paper);
      this.answers = {};
      for (const question of paper.questions) this.answers[question.id] = {};
    } catch (error) {
      this.fail(error);
    }
  }

  protected async submitSitting() {
    const paper = this.sitting();
    if (!paper) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.submitAttempt(
        paper.exam.id,
        paper.questions.map((question) => ({
          examQuestionId: question.id,
          selectedOptionId: this.answers[question.id]?.selectedOptionId,
          text: this.answers[question.id]?.text,
        })),
      );
      this.sitting.set(null);
      this.sittingAttemptId.set(null);
      await this.loadMine();
      this.success.set('پاسخ‌های شما ثبت شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async openResult(attemptId: string) {
    this.clearMessages();
    try {
      this.openAttempt.set(await this.api.attempt(attemptId));
    } catch (error) {
      this.fail(error);
    }
  }

  protected choose(examQuestionId: string, optionId: string) {
    this.answers[examQuestionId] = { ...this.answers[examQuestionId], selectedOptionId: optionId };
  }

  protected kindLabel(kind: ExamKind) {
    return { EXAM: 'آزمون', QUIZ: 'آزمونک', PRACTICE: 'تمرین' }[kind];
  }
  protected statusLabel(status: ExamAttempt['status']) {
    return { IN_PROGRESS: 'در حال پاسخ‌دهی', SUBMITTED: 'در انتظار تصحیح', MARKED: 'تصحیح شده' }[status];
  }
  protected className(id: string) {
    return this.classes().find((item) => item.id === id)?.name ?? '—';
  }

  private clearMessages() {
    this.error.set(null);
    this.success.set(null);
  }
  private fail(error: unknown) {
    this.error.set(error instanceof Error ? error.message : 'خطا');
  }
}

function blankExamForm() {
  return {
    kind: 'EXAM' as ExamKind,
    title: '',
    classIds: [] as string[],
    subjectId: '',
    scheduledAt: '',
    durationMinutes: 60 as number | null,
    // the school's scale; only read for a paper set as a file
    totalPoints: 20 as number | null,
  };
}
