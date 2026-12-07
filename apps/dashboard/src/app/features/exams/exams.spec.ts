import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import { AcademicsApi, type ClassSubject } from '../academics/academics-api';
import { Exams } from './exams';
import { ExamsApi, type Question } from './exams-api';

describe('exam authoring', () => {
  const question: Question = {
    id: 'q1',
    bankId: 'b1',
    kind: 'FREE_RESPONSE',
    text: 'سؤال',
    topic: null,
    options: null,
    defaultPoints: 2,
  };
  let component: Exams;
  let api: {
    createExam: ReturnType<typeof vi.fn>;
    exams: ReturnType<typeof vi.fn>;
    paper: ReturnType<typeof vi.fn>;
    banks: ReturnType<typeof vi.fn>;
    questions: ReturnType<typeof vi.fn>;
    updateQuestion: ReturnType<typeof vi.fn>;
    markAttempt: ReturnType<typeof vi.fn>;
    attempts: ReturnType<typeof vi.fn>;
    deleteExam: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    api = {
      createExam: vi.fn().mockResolvedValue({ id: 'e1' }),
      exams: vi.fn().mockResolvedValue([]),
      paper: vi
        .fn()
        .mockResolvedValue({ exam: { id: 'e1' }, questions: [{ question }] }),
      banks: vi.fn().mockResolvedValue([]),
      questions: vi.fn().mockResolvedValue([question]),
      updateQuestion: vi
        .fn()
        .mockResolvedValue({ ...question, text: 'ویرایش' }),
      markAttempt: vi.fn().mockResolvedValue({}),
      attempts: vi.fn().mockResolvedValue({ exam: { id: 'e1' }, attempts: [], absent: [] }),
      deleteExam: vi.fn().mockResolvedValue({ id: 'e1', attempts: 0 }),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: ExamsApi, useValue: api },
        { provide: DatabaseService, useValue: {} },
        {
          provide: AuthService,
          useValue: { isSuperAdmin: () => false, isAdmin: () => false, isStaff: () => true, hasPermission: () => true },
        },
      ],
    });
    component = TestBed.runInInjectionContext(() => new Exams());
  });

  it('sends selected questions with creation and opens the saved exam', async () => {
    component['examForm'] = {
      title: 'آزمون',
      classIds: ['c1', 'c2'],
      subjectId: '',
      kind: 'EXAM',
      durationMinutes: 60,
      scheduledAt: '',
      totalPoints: 20,
    };
    component['toggleQuestion'](question);
    await component['createExam']();
    expect(api.createExam).toHaveBeenCalledWith(
      expect.objectContaining({ questions: [{ questionId: 'q1' }], classIds: ['c1', 'c2'] }),
    );
    expect(component['paper']()?.exam.id).toBe('e1');
    expect(component['selectedQuestions']()).toEqual([]);
  });

  it('preserves the draft and selected questions when saving fails', async () => {
    component['examForm'].title = 'آزمون';
    component['examForm'].classIds = ['c1'];
    component['toggleQuestion'](question);
    api.createExam.mockRejectedValue(new Error('خطا'));
    await component['createExam']();
    expect(component['selectedQuestions']()).toEqual([question]);
    expect(component['examForm'].title).toBe('آزمون');
    expect(component['saving']()).toBe(false);
  });

  it('creates a paper with no questions at all, to be set as a PDF', async () => {
    api.paper.mockResolvedValue({ exam: { id: 'e1' }, questions: [] });
    component['examForm'].title = 'میان‌ترم';
    component['examForm'].classIds = ['c1'];
    component['examForm'].totalPoints = 15;
    await component['createExam']();
    expect(api.createExam).toHaveBeenCalledWith(expect.objectContaining({ questions: [], totalPoints: 15 }));
    expect(component['success']()).toContain('PDF');
  });

  it('marks a file paper as one score out of its full mark', async () => {
    const attempt = { id: 'at1', examId: 'e1', studentId: 's1', status: 'SUBMITTED' as const, submittedAt: null, score: 0, maxScore: 20, feedback: null, answers: [] };
    api.attempts.mockResolvedValue({ exam: { id: 'e1' }, attempts: [attempt], absent: [] });
    await component['openAttempts']('e1');
    expect(component['filePaper'](attempt)).toBe(true);
    // nothing typed yet: refused here rather than sent as a zero
    await component['saveMarks'](attempt);
    expect(api.markAttempt).not.toHaveBeenCalled();
    component['wholeMarks']['at1'] = { score: 17.5, feedback: 'آفرین' };
    await component['saveMarks'](attempt);
    expect(api.markAttempt).toHaveBeenCalledWith('at1', { score: 17.5, feedback: 'آفرین' });
  });

  it('loads the existing question and saves through the edit endpoint', async () => {
    component['editQuestion'](question);
    component['questionForm'].text = 'ویرایش';
    await component['addQuestion']();
    expect(api.updateQuestion).toHaveBeenCalledWith(
      'q1',
      expect.objectContaining({ text: 'ویرایش', defaultPoints: 2 }),
    );
    expect(component['editingQuestionId']()).toBeNull();
  });

  it('deletes a paper once confirmed and closes it if it was open', async () => {
    const exam = { id: 'e1', kind: 'EXAM' as const, title: 'میان‌ترم', classId: 'c1', subjectId: null, scheduledAt: null, durationMinutes: null, isPublished: false, _count: { questions: 0, attempts: 0 } };
    await component['openPaper']('e1');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    await component['deleteExam'](exam);
    expect(api.deleteExam).not.toHaveBeenCalled();
    confirm.mockReturnValueOnce(true);
    await component['deleteExam'](exam);
    expect(api.deleteExam).toHaveBeenCalledWith('e1');
    expect(component['paper']()).toBeNull();
    confirm.mockRestore();
  });

  it('offers a teacher no delete on a paper someone has sat', () => {
    const exam = { id: 'e1', kind: 'EXAM' as const, title: 'میان‌ترم', classId: 'c1', subjectId: null, scheduledAt: null, durationMinutes: null, isPublished: true };
    expect(component['canDelete']({ ...exam, _count: { questions: 1, attempts: 0 } })).toBe(true);
    expect(component['canDelete']({ ...exam, _count: { questions: 1, attempts: 3 } })).toBe(false);
  });
});

describe('exam class subject picker', () => {
  const catalogue = [
    { id: 'math', name: 'ریاضی', code: '101' },
    { id: 'phys', name: 'فیزیک', code: '102' },
    { id: 'hist', name: 'تاریخ', code: '201' },
  ];
  const cs = (classId: string, subjectId: string, subjectName: string): ClassSubject => ({
    id: `${classId}-${subjectId}`,
    classId,
    subjectId,
    subjectName,
    teacherId: null,
    weeklyHours: null,
    note: null,
    teacher: null,
  });

  let component: Exams;
  let curriculum: ReturnType<typeof vi.fn>;
  let subjectsQuery: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    curriculum = vi.fn().mockImplementation(async (classId: string) => {
      if (classId === 'c1') return [cs('c1', 'math', 'ریاضی')];
      if (classId === 'c2') return [cs('c2', 'hist', 'تاریخ')];
      return [];
    });
    subjectsQuery = vi.fn().mockResolvedValue({ data: catalogue, error: null });

    TestBed.configureTestingModule({
      providers: [
        { provide: ExamsApi, useValue: {} },
        { provide: AcademicsApi, useValue: { curriculum } },
        {
          provide: DatabaseService,
          useValue: {
            client: {
              from: () => ({ select: () => ({ order: subjectsQuery }) }),
            },
          },
        },
        {
          provide: AuthService,
          useValue: { isSuperAdmin: () => true, isAdmin: () => false, isStaff: () => false, hasPermission: () => true },
        },
      ],
    });
    component = TestBed.runInInjectionContext(() => new Exams());
    component['classes'].set([
      { id: 'c1', name: 'دهم ریاضی', grade_level: '10', academic_year: null, teacher_id: null },
      { id: 'c2', name: 'دهم انسانی', grade_level: '10', academic_year: null, teacher_id: null },
      { id: 'c3', name: 'بدون برنامه', grade_level: '10', academic_year: null, teacher_id: null },
    ]);
  });

  it('shows only the selected class subjects and does not flood with full catalogue when mixed with an unscoped class', async () => {
    await component['toggleExamClass']('c1', true);
    expect(component['subjectsScoped']()).toBe(true);
    expect(component['classSubjectOptions']().map((s) => s.id)).toEqual(['math']);

    await component['toggleExamClass']('c3', true);
    expect(component['subjectsScoped']()).toBe(false);
    expect(component['subjectsFallbackAll']()).toBe(false);
    expect(component['classSubjectOptions']().map((s) => s.id)).toEqual(['math']);
  });

  it('ignores stale out-of-order responses when toggling classes quickly', async () => {
    let finishC1!: (rows: ClassSubject[]) => void;
    curriculum.mockImplementation((classId: string) =>
      classId === 'c1'
        ? new Promise<ClassSubject[]>((resolve) => { finishC1 = resolve; })
        : Promise.resolve([cs('c2', 'hist', 'تاریخ')]),
    );

    const pendingC1 = component['toggleExamClass']('c1', true);
    await component['toggleExamClass']('c1', false);
    await component['toggleExamClass']('c2', true);
    finishC1([cs('c1', 'math', 'ریاضی')]);
    await pendingC1;

    expect(component['classSubjectOptions']().map((s) => s.id)).toEqual(['hist']);
  });

  it('still shows curriculum subjects when the subjects catalogue query fails', async () => {
    subjectsQuery.mockResolvedValueOnce({ data: null, error: { message: 'network' } });
    await component['toggleExamClass']('c1', true);
    expect(component['subjectsScoped']()).toBe(true);
    expect(component['classSubjectOptions']()).toEqual([{ id: 'math', name: 'ریاضی', code: null }]);
  });
});
