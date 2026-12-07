import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ExamAttemptStatus, QuestionKind, Role } from '../../generated/prisma/enums';
import { AttachmentsService } from '../attachments/attachments.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { ExamsService } from './exams.service';

const student: AuthenticatedUser = { id: 's1', role: Role.STUDENT } as AuthenticatedUser;
const teacher: AuthenticatedUser = { id: 't1', role: Role.TEACHER } as AuthenticatedUser;
const otherTeacher: AuthenticatedUser = { id: 't2', role: Role.TEACHER } as AuthenticatedUser;
/** «کادر مدرسه» — who sets, publishes and deletes papers. */
const office: AuthenticatedUser = { id: 'st1', role: Role.STAFF } as AuthenticatedUser;

const mcq = (id: string, points: number) => ({
  id,
  points,
  sortOrder: 0,
  question: { id: `q-${id}`, kind: QuestionKind.MULTIPLE_CHOICE, correctOptionId: 'b' },
});
const free = (id: string, points: number) => ({
  id,
  points,
  sortOrder: 1,
  question: { id: `q-${id}`, kind: QuestionKind.FREE_RESPONSE, correctOptionId: null },
});

describe('ExamsService', () => {
  let service: ExamsService;
  let prisma: Record<string, Record<string, jest.Mock>>;
  let notifications: { publish: jest.Mock; revoke: jest.Mock };
  let attachments: { list: jest.Mock; listMany: jest.Mock; removeAll: jest.Mock };

  beforeEach(async () => {
    prisma = {
      exam: { create: jest.fn().mockResolvedValue({ id: 'e1' }), findUnique: jest.fn().mockResolvedValue({ id: 'e1', classId: 'c1', createdById: 't1', isPublished: true, title: 'میان‌ترم' }), update: jest.fn(), delete: jest.fn() },
      examQuestion: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(1), deleteMany: jest.fn(), create: jest.fn() },
      examAttempt: {
        // Rich enough for the re-reads `submitAttempt` does after writing: the
        // result announcement and the attempt it returns both query again.
        findUnique: jest.fn().mockResolvedValue({
          id: 'at1', examId: 'e1', studentId: 's1', status: ExamAttemptStatus.IN_PROGRESS,
          score: 2, maxScore: 5, answers: [],
          exam: { id: 'e1', classId: 'c1', createdById: 't1', isPublished: true, title: 'میان‌ترم' },
          student: { id: 's1', fullName: 'علی' },
        }),
        create: jest.fn(),
        update: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
      },
      examAnswer: { upsert: jest.fn(), update: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      question: { findUnique: jest.fn().mockResolvedValue({ id: 'q1', createdById: 't1', defaultPoints: 2 }), update: jest.fn(), findMany: jest.fn().mockResolvedValue([]), create: jest.fn() },
      questionBank: { findFirst: jest.fn().mockResolvedValue({ id: 'b1' }), create: jest.fn() },
      appRecord: { findMany: jest.fn().mockResolvedValue([]) },
      classSubject: { findMany: jest.fn().mockResolvedValue([]) },
      user: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(),
    };
    prisma['$transaction'].mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
    notifications = { publish: jest.fn(), revoke: jest.fn() };
    attachments = { list: jest.fn().mockResolvedValue([]), listMany: jest.fn().mockResolvedValue(new Map()), removeAll: jest.fn().mockResolvedValue(0) };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ExamsService,
        { provide: PrismaService, useValue: prisma },
        { provide: NotificationsService, useValue: notifications },
        { provide: AttachmentsService, useValue: attachments },
      ],
    }).compile();
    service = module.get(ExamsService);
  });

  it('creates a paper with its selected questions in a single nested write', async () => {
    prisma['question']['findMany'].mockResolvedValue([{ id: 'q1', defaultPoints: 4 }, { id: 'q2', defaultPoints: 2 }]);
    await service.createExam({ title: 'آزمون', classId: 'c1', questions: [{ questionId: 'q1' }, { questionId: 'q2', points: 3 }] }, office);
    expect(prisma['exam']['create']).toHaveBeenCalledWith({ data: expect.objectContaining({
      isPublished: false, questions: { create: [{ questionId: 'q1', sortOrder: 0, points: 4 }, { questionId: 'q2', sortOrder: 1, points: 3 }] },
    }) });
  });

  it('does not create an exam if one of the selected questions is missing', async () => {
    await expect(service.createExam({ title: 'آزمون', classId: 'c1', questions: [{ questionId: 'missing' }] }, office)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma['exam']['create']).not.toHaveBeenCalled();
  });

  it('edits owned unused questions, preserving published and attempted exams', async () => {
    const body = { kind: QuestionKind.FREE_RESPONSE, text: 'سؤال جدید', defaultPoints: 3 };
    await expect(service.updateQuestion('q1', body, otherTeacher)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.updateQuestion('q1', body, teacher)).rejects.toBeInstanceOf(BadRequestException);
    prisma['examQuestion']['count'].mockResolvedValue(0);
    await service.updateQuestion('q1', body, teacher);
    expect(prisma['question']['update']).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ text: body.text, defaultPoints: 3, correctOptionId: null }) }));
  });

  it('protects unpublished and future exam files from students and locks published files for authors', async () => {
    prisma['user']['findMany'].mockResolvedValue([{ id: 's1', classId: 'c1' }]);
    prisma['exam']['findUnique'].mockResolvedValue({ id: 'e1', classId: 'c1', createdById: 't1', isPublished: false });
    await expect(service.fileAccess('e1', student)).resolves.toEqual({ read: false, write: false });
    await expect(service.fileAccess('e1', office)).resolves.toEqual({ read: true, write: true });
    prisma['exam']['findUnique'].mockResolvedValue({ id: 'e1', classId: 'c1', createdById: 't1', isPublished: true, kind: 'EXAM', scheduledAt: new Date(Date.now() + 60000) });
    await expect(service.fileAccess('e1', student)).resolves.toEqual({ read: false, write: false });
    await expect(service.fileAccess('e1', teacher)).resolves.toEqual({ read: true, write: false });
  });

  it('never hands a student the answer key with the paper', async () => {
    prisma['examQuestion']['findMany'].mockResolvedValue([]);
    prisma['user']['findMany'].mockResolvedValue([{ id: 's1', classId: 'c1' }]);
    await service.paper('e1', student);
    const include = prisma['examQuestion']['findMany'].mock.calls[0][0].include;
    expect(include.question).toEqual({ select: expect.not.objectContaining({ correctOptionId: expect.anything() }) });
    expect(include.question.select).not.toHaveProperty('answerNote');
  });

  it('hides an unpublished paper from students but not from its author', async () => {
    prisma['exam']['findUnique'].mockResolvedValue({ id: 'e1', classId: 'c1', createdById: 't1', isPublished: false });
    await expect(service.paper('e1', student)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.paper('e1', teacher)).resolves.toBeDefined();
  });

  it('marks multiple choice on submission and leaves free responses for the teacher', async () => {
    prisma['examQuestion']['findMany'].mockResolvedValue([mcq('eq1', 2), free('eq2', 3)]);
    await service.submitAttempt('e1', { answers: [{ examQuestionId: 'eq1', selectedOptionId: 'b' }, { examQuestionId: 'eq2', text: 'پاسخ' }] }, student);
    const written = prisma['examAnswer']['upsert'].mock.calls.map((call) => call[0].create);
    expect(written[0]).toMatchObject({ score: 2, isCorrect: true });
    expect(written[1]).toMatchObject({ score: null, isCorrect: null });
    expect(prisma['examAttempt']['update'].mock.calls[0][0].data).toMatchObject({
      status: ExamAttemptStatus.SUBMITTED,
      score: 2,
      maxScore: 5,
    });
  });

  it('scores a wrong choice as zero and finishes a wholly automatic paper', async () => {
    prisma['examQuestion']['findMany'].mockResolvedValue([mcq('eq1', 2)]);
    await service.submitAttempt('e1', { answers: [{ examQuestionId: 'eq1', selectedOptionId: 'a' }] }, student);
    expect(prisma['examAnswer']['upsert'].mock.calls[0][0].create).toMatchObject({ score: 0, isCorrect: false });
    expect(prisma['examAttempt']['update'].mock.calls[0][0].data).toMatchObject({ status: ExamAttemptStatus.MARKED, score: 0 });
  });

  it('refuses a second submission and an answer from another paper', async () => {
    prisma['examQuestion']['findMany'].mockResolvedValue([mcq('eq1', 2)]);
    await expect(service.submitAttempt('e1', { answers: [{ examQuestionId: 'eqX' }] }, student)).rejects.toBeInstanceOf(BadRequestException);
    prisma['examAttempt']['findUnique'].mockResolvedValue({ id: 'at1', status: ExamAttemptStatus.SUBMITTED });
    await expect(service.submitAttempt('e1', { answers: [] }, student)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('re-derives the total when marking instead of adding to the automatic score', async () => {
    prisma['examAttempt']['findUnique'].mockResolvedValue({
      id: 'at1', examId: 'e1', studentId: 's1', status: ExamAttemptStatus.SUBMITTED, feedback: null,
      exam: { id: 'e1', createdById: 't1', classId: 'c1', title: 'میان‌ترم' },
      answers: [{ id: 'a1', examQuestion: { points: 3 } }],
    });
    prisma['examAnswer']['findMany'].mockResolvedValue([{ score: 2 }, { score: 3 }]);
    await service.markAttempt('at1', { answers: [{ answerId: 'a1', score: 3 }] }, teacher);
    expect(prisma['examAttempt']['update'].mock.calls[0][0].data).toMatchObject({ score: 5, status: ExamAttemptStatus.MARKED });
  });

  it('refuses a mark above the question’s own points, and a teacher who does not own the paper', async () => {
    prisma['examAttempt']['findUnique'].mockResolvedValue({
      id: 'at1', examId: 'e1', status: ExamAttemptStatus.SUBMITTED,
      exam: { id: 'e1', createdById: 't1' },
      answers: [{ id: 'a1', examQuestion: { points: 3 } }],
    });
    await expect(service.markAttempt('at1', { answers: [{ answerId: 'a1', score: 4 }] }, teacher)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.markAttempt('at1', { answers: [] }, otherTeacher)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses to rewrite the questions of a paper someone has already sat', async () => {
    prisma['examAttempt']['count'].mockResolvedValue(1);
    await expect(service.setQuestions('e1', { questions: [{ questionId: 'q1' }] }, office)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('freezes the points a question had when it was put on the paper', async () => {
    prisma['question']['findMany'].mockResolvedValue([{ id: 'q1', defaultPoints: 4 }]);
    prisma['examQuestion']['findMany'].mockResolvedValue([]);
    await service.setQuestions('e1', { questions: [{ questionId: 'q1' }] }, office);
    expect(prisma['examQuestion']['create'].mock.calls[0][0].data).toMatchObject({ points: 4, sortOrder: 0 });
  });

  it('rejects a multiple-choice question whose correct option is not one of its options', async () => {
    await expect(
      service.addQuestion('b1', { kind: QuestionKind.MULTIPLE_CHOICE, text: 'س', options: [{ id: 'a', text: '۱' }, { id: 'b', text: '۲' }], correctOptionId: 'z' }, teacher),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses to publish a paper with neither questions nor a file', async () => {
    prisma['examQuestion']['count'].mockResolvedValue(0);
    await expect(service.publish('e1', office)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma['exam']['update']).not.toHaveBeenCalled();
  });

  it('publishes a paper set only as a PDF', async () => {
    prisma['examQuestion']['count'].mockResolvedValue(0);
    attachments.list.mockResolvedValue([{ id: 'f1', fileName: 'سؤالات.pdf' }]);
    await service.publish('e1', office);
    expect(attachments.list).toHaveBeenCalledWith('EXAM', 'e1');
    expect(prisma['exam']['update']).toHaveBeenCalledWith({ where: { id: 'e1' }, data: { isPublished: true } });
  });

  describe('a paper set as a file', () => {
    const fileAttempt = (status: ExamAttemptStatus, extra: Record<string, unknown> = {}) => ({
      id: 'at1', examId: 'e1', studentId: 's1', status, feedback: null, score: null, maxScore: 15, answers: [],
      exam: { id: 'e1', classId: 'c1', createdById: 't1', isPublished: true, title: 'میان‌ترم', totalPoints: 15 },
      student: { id: 's1', fullName: 'علی' },
      ...extra,
    });

    it('will not take a hand-in without a photographed answer sheet', async () => {
      prisma['examAttempt']['findUnique'].mockResolvedValue(fileAttempt(ExamAttemptStatus.IN_PROGRESS));
      await expect(service.submitAttempt('e1', { answers: [] }, student)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma['examAttempt']['update']).not.toHaveBeenCalled();
    });

    it('waits for the teacher, out of the exam’s own full mark', async () => {
      prisma['examAttempt']['findUnique'].mockResolvedValue(fileAttempt(ExamAttemptStatus.IN_PROGRESS));
      attachments.list.mockImplementation((type: string) => Promise.resolve(type === 'EXAM_ANSWER' ? [{ id: 'img1' }] : []));
      await service.submitAttempt('e1', { answers: [] }, student);
      expect(prisma['examAttempt']['update'].mock.calls[0][0].data).toMatchObject({ status: ExamAttemptStatus.SUBMITTED, score: 0, maxScore: 15 });
      expect(notifications.publish).not.toHaveBeenCalled();
    });

    it('is marked as one score, no higher than the full mark', async () => {
      prisma['examAttempt']['findUnique'].mockResolvedValue(fileAttempt(ExamAttemptStatus.SUBMITTED));
      await expect(service.markAttempt('at1', {}, teacher)).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.markAttempt('at1', { score: 16 }, teacher)).rejects.toBeInstanceOf(BadRequestException);
      await service.markAttempt('at1', { score: 12.5, feedback: 'خوب' }, teacher);
      expect(prisma['examAttempt']['update'].mock.calls[0][0].data).toMatchObject({ score: 12.5, feedback: 'خوب', status: ExamAttemptStatus.MARKED });
      expect(notifications.publish).toHaveBeenCalledWith(expect.objectContaining({ userId: 's1', type: 'exam.result' }));
    });

    it('lets only the student add photos, and only until they hand in', async () => {
      prisma['examAttempt']['findUnique'].mockResolvedValue(fileAttempt(ExamAttemptStatus.IN_PROGRESS));
      await expect(service.answerFileAccess('at1', student)).resolves.toEqual({ read: true, write: true });
      await expect(service.answerFileAccess('at1', teacher)).resolves.toEqual({ read: true, write: false });
      await expect(service.answerFileAccess('at1', otherTeacher)).resolves.toEqual({ read: false, write: false });
      prisma['examAttempt']['findUnique'].mockResolvedValue(fileAttempt(ExamAttemptStatus.SUBMITTED));
      await expect(service.answerFileAccess('at1', student)).resolves.toEqual({ read: true, write: false });
    });
  });

  it('refuses a single whole-paper score on a paper that has questions', async () => {
    prisma['examAttempt']['findUnique'].mockResolvedValue({
      id: 'at1', examId: 'e1', status: ExamAttemptStatus.SUBMITTED,
      exam: { id: 'e1', createdById: 't1' },
      answers: [{ id: 'a1', examQuestion: { points: 3 } }],
    });
    await expect(service.markAttempt('at1', { score: 3 }, teacher)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('tells the class when a paper is published', async () => {
    prisma['user']['findMany'].mockResolvedValue([{ id: 's1', classId: 'c1' }]);
    prisma['user']['findMany'].mockResolvedValue([{ id: 's1', fullName: 'علی' }]);
    prisma['exam']['findUnique'].mockResolvedValue({ id: 'e1', classId: 'c1', createdById: 't1', kind: 'EXAM', title: 'میان‌ترم', scheduledAt: null });
    await service.publish('e1', office);
    expect(notifications.publish).toHaveBeenCalledWith(expect.objectContaining({ userId: 's1', type: 'exam.published' }));
  });
  describe('deleting a paper', () => {
    const admin: AuthenticatedUser = { id: 'a1', role: Role.ADMIN } as AuthenticatedUser;

    it('lets the office delete a paper nobody has sat, files included', async () => {
      await expect(service.deleteExam('e1', office)).resolves.toEqual({ id: 'e1', attempts: 0 });
      expect(prisma['exam']['delete']).toHaveBeenCalledWith({ where: { id: 'e1' } });
      expect(attachments.removeAll).toHaveBeenCalledWith('EXAM', 'e1');
    });

    it('refuses another teacher', async () => {
      await expect(service.deleteExam('e1', otherTeacher)).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma['exam']['delete']).not.toHaveBeenCalled();
    });

    it('keeps a sat paper from its teacher but lets an admin delete it with its answer files', async () => {
      prisma['examAttempt']['findMany'].mockResolvedValue([{ id: 'at1' }]);
      await expect(service.deleteExam('e1', teacher)).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma['exam']['delete']).not.toHaveBeenCalled();
      await expect(service.deleteExam('e1', admin)).resolves.toEqual({ id: 'e1', attempts: 1 });
      expect(attachments.removeAll).toHaveBeenCalledWith('EXAM_ANSWER', 'at1');
      expect(attachments.removeAll).toHaveBeenCalledWith('MARKED_PAPER', 'at1');
    });
  });

  describe('the office sets papers, the subject teacher marks them', () => {
    const officeExam = { id: 'e1', classId: 'c1', classIds: ['c1', 'c2'], subjectId: 'math', createdById: 'st1', isPublished: true, title: 'مشترک' };

    it('refuses a teacher who tries to set a paper', async () => {
      await expect(service.createExam({ title: 'آزمون', classIds: ['c1'] }, teacher)).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma['exam']['create']).not.toHaveBeenCalled();
    });

    it('sets one joint paper for several classes', async () => {
      await service.createExam({ title: 'مشترک', classIds: ['c1', 'c2'] }, office);
      expect(prisma['exam']['create']).toHaveBeenCalledWith({ data: expect.objectContaining({ classId: 'c1', classIds: ['c1', 'c2'] }) });
    });

    it('lets the teacher of the subject in one of its classes open the answer sheets, and no one else', async () => {
      prisma['exam']['findUnique'].mockResolvedValue(officeExam);
      prisma['classSubject']['findMany'].mockImplementation(({ where }: { where: { teacherId: string } }) =>
        Promise.resolve(where.teacherId === 't1' ? [{ classId: 'c2', subjectId: 'math' }] : [{ classId: 'c2', subjectId: 'art' }]));
      prisma['user']['findMany'].mockResolvedValue([{ id: 's1', fullName: 'علی' }, { id: 's2', fullName: 'رضا' }]);
      const view = await service.attempts('e1', teacher);
      expect(view.absent).toHaveLength(2);
      expect(prisma['user']['findMany']).toHaveBeenCalledWith(expect.objectContaining({ where: { classId: { in: ['c1', 'c2'] }, role: Role.STUDENT } }));
      await expect(service.attempts('e1', otherTeacher)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.publish('e1', teacher)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('lets the office read every answer sheet', async () => {
      prisma['exam']['findUnique'].mockResolvedValue(officeExam);
      await expect(service.attempts('e1', office)).resolves.toBeDefined();
    });
  });
});
