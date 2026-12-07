import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { GradeKind, Role } from '../../generated/prisma/enums';
import { AttachmentsService } from '../attachments/attachments.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { AssignmentsService } from './assignments.service';

const student: AuthenticatedUser = {
  id: 's1',
  role: Role.STUDENT,
} as AuthenticatedUser;
const teacher: AuthenticatedUser = {
  id: 't1',
  role: Role.TEACHER,
} as AuthenticatedUser;
const otherTeacher: AuthenticatedUser = {
  id: 't2',
  role: Role.TEACHER,
} as AuthenticatedUser;

/** `app_records` rows: the assignment, its class roster and the parent links. */
const appRecords = (dueDate: string | null) => ({
  findFirst: jest
    .fn()
    .mockResolvedValue({
      payload: {
        class_id: 'c1',
        teacher_id: 't1',
        title: 'ریاضی',
        due_date: dueDate,
      },
    }),
  findMany: jest
    .fn()
    .mockImplementation(({ where }: { where: { sourceTable: string } }) =>
      Promise.resolve(
        where.sourceTable === 'public.parent_students'
          ? [{ payload: { student_id: 's1', parent_id: 'p1' } }]
          : [
              {
                sourceId: 'a1',
                payload: {
                  class_id: 'c1',
                  teacher_id: 't1',
                  title: 'ریاضی',
                  due_date: dueDate,
                },
              },
            ],
      ),
    ),
});

describe('AssignmentsService', () => {
  let service: AssignmentsService;
  let prisma: Record<string, Record<string, jest.Mock>>;
  let notifications: { publish: jest.Mock; revoke: jest.Mock };

  const build = async (dueDate: string | null = null) => {
    prisma = {
      appRecord: appRecords(dueDate),
      assignmentSubmission: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest
          .fn()
          .mockResolvedValue({
            id: 'sub1',
            assignmentId: 'a1',
            studentId: 's1',
          }),
      },
      assignmentRubric: { findUnique: jest.fn().mockResolvedValue(null) },
      submissionGrade: { upsert: jest.fn().mockResolvedValue({ id: 'g1' }) },
      submissionCriterionScore: { deleteMany: jest.fn(), create: jest.fn() },
      user: {
        findMany: jest.fn().mockResolvedValue([
          { id: 's1', fullName: 'علی', classId: 'c1' },
          { id: 's2', fullName: 'رضا', classId: 'c1' },
        ]),
      },
      $transaction: jest.fn(),
    };
    prisma['$transaction'].mockImplementation((fn: (tx: unknown) => unknown) =>
      fn(prisma),
    );
    notifications = { publish: jest.fn(), revoke: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AssignmentsService,
        { provide: PrismaService, useValue: prisma },
        { provide: NotificationsService, useValue: notifications },
        {
          provide: AttachmentsService,
          useValue: {
            replace: jest.fn().mockResolvedValue([]),
            listMany: jest.fn().mockResolvedValue(new Map()),
          },
        },
      ],
    }).compile();
    service = module.get(AssignmentsService);
  };

  beforeEach(() => build());

  it('lets the assigned teacher upload files and limits family downloads to their own class', async () => {
    await expect(service.fileAccess('a1', teacher)).resolves.toEqual({
      read: true,
      write: true,
    });
    await expect(service.fileAccess('a1', otherTeacher)).resolves.toEqual({
      read: false,
      write: false,
    });
    await expect(service.fileAccess('a1', student)).resolves.toEqual({
      read: true,
      write: false,
    });
    await expect(
      service.fileAccess('a1', { ...student, id: 'outside' }),
    ).resolves.toEqual({ read: false, write: false });
    await expect(
      service.fileAccess('a1', { ...student, id: 'p1', role: Role.PARENT }),
    ).resolves.toEqual({ read: true, write: false });
  });

  it('marks a submission late only once the whole due day has passed', async () => {
    await build('2020-01-01');
    await service.submit('a1', { text: 'پاسخ' }, student);
    expect(
      prisma['assignmentSubmission']['upsert'].mock.calls[0][0].create.isLate,
    ).toBe(true);

    await build(new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
    await service.submit('a1', { text: 'پاسخ' }, student);
    expect(
      prisma['assignmentSubmission']['upsert'].mock.calls[0][0].create.isLate,
    ).toBe(false);
  });

  it('keeps the recorded lateness when a student edits an existing answer', async () => {
    await build('2020-01-01');
    await service.submit('a1', { text: 'پاسخ' }, student);
    expect(
      prisma['assignmentSubmission']['upsert'].mock.calls[0][0].update,
    ).not.toHaveProperty('isLate');
  });

  it('withdraws the overdue reminder from the student and their parents on submit', async () => {
    await service.submit('a1', { text: 'پاسخ' }, student);
    expect(notifications.revoke.mock.calls.map((call) => call[0])).toEqual([
      'assignment:overdue:a1:s1',
      'assignment:overdue:a1:p1',
    ]);
  });

  it('refuses an empty answer and a student outside the class', async () => {
    await expect(service.submit('a1', {}, student)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.submit('a1', { text: 'x' }, {
        id: 'sX',
        role: Role.STUDENT,
      } as AuthenticatedUser),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses to re-open an answer that has already been graded', async () => {
    prisma['assignmentSubmission']['findUnique'].mockResolvedValue({
      id: 'sub1',
      grade: { id: 'g1' },
    });
    await expect(
      service.submit('a1', { text: 'x' }, student),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lets only the assignment’s own teacher mark it', async () => {
    prisma['assignmentSubmission']['findUnique'].mockResolvedValue({
      id: 'sub1',
      assignmentId: 'a1',
      studentId: 's1',
      student: { fullName: 'علی' },
    });
    await expect(
      service.grade('sub1', { score: 18 }, otherTeacher),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.grade('sub1', { score: 18 }, teacher),
    ).resolves.toEqual({ id: 'g1' });
  });

  it('rejects a simple score above its own ceiling', async () => {
    prisma['assignmentSubmission']['findUnique'].mockResolvedValue({
      id: 'sub1',
      assignmentId: 'a1',
      studentId: 's1',
      student: { fullName: 'علی' },
    });
    await expect(
      service.grade('sub1', { score: 25 }, teacher),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('derives a rubric total from its criteria instead of trusting the caller', async () => {
    prisma['assignmentSubmission']['findUnique'].mockResolvedValue({
      id: 'sub1',
      assignmentId: 'a1',
      studentId: 's1',
      student: { fullName: 'علی' },
    });
    prisma['assignmentRubric']['findUnique'].mockResolvedValue({
      rubric: {
        id: 'r1',
        criteria: [
          { id: 'c1', maxScore: 10 },
          { id: 'c2', maxScore: 10 },
        ],
      },
    });
    await service.grade(
      'sub1',
      {
        score: 999,
        criteria: [
          { criterionId: 'c1', score: 8 },
          { criterionId: 'c2', score: 6 },
        ],
      },
      teacher,
    );
    const { create } = prisma['submissionGrade']['upsert'].mock.calls[0][0];
    expect(create).toMatchObject({
      kind: GradeKind.RUBRIC,
      score: 14,
      maxScore: 20,
    });
  });

  it('refuses a criterion that belongs to another rubric', async () => {
    prisma['assignmentSubmission']['findUnique'].mockResolvedValue({
      id: 'sub1',
      assignmentId: 'a1',
      studentId: 's1',
      student: { fullName: 'علی' },
    });
    prisma['assignmentRubric']['findUnique'].mockResolvedValue({
      rubric: { id: 'r1', criteria: [{ id: 'c1', maxScore: 10 }] },
    });
    await expect(
      service.grade(
        'sub1',
        { criteria: [{ criterionId: 'cX', score: 1 }] },
        teacher,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('gives a student their class assignments with their own answer attached', async () => {
    await build('2020-01-01');
    prisma['user']['findMany'].mockResolvedValue([
      { id: 's1', fullName: 'علی', classId: 'c1' },
    ]);
    prisma['assignmentSubmission']['findMany'].mockResolvedValue([]);
    const rows = await service.myAssignments(student);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ submission: null, overdue: true });
    expect(rows[0].assignment.title).toBe('ریاضی');
  });

  it('reports who has not handed in, per assignment and per student', async () => {
    await build('2020-01-01');
    prisma['assignmentSubmission']['findMany'].mockResolvedValue([
      {
        assignmentId: 'a1',
        studentId: 's1',
        isLate: true,
        grade: { score: 15, maxScore: 20 },
        student: { id: 's1', fullName: 'علی' },
      },
    ]);
    const report = await service.report({}, teacher);
    expect(report.assignments[0]).toMatchObject({
      expected: 2,
      submitted: 1,
      late: 1,
      graded: 1,
      missing: 1,
      averagePercent: 75,
    });
    expect(report.students.find((row) => row.studentId === 's2')).toMatchObject(
      { expected: 1, submitted: 0, averagePercent: null },
    );
  });

  it('reminds only students who have not answered an overdue assignment', async () => {
    await build(
      new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10),
    );
    prisma['assignmentSubmission']['findMany'].mockResolvedValue([
      { assignmentId: 'a1', studentId: 's1' },
    ]);
    const summary = await service.remindOverdue();
    expect(
      notifications.publish.mock.calls.map((call) => call[0].userId),
    ).toEqual(['s2']);
    expect(summary).toContain('1 یادآوری');
  });

  it('ignores an assignment that is overdue by more than the reminder window', async () => {
    await build('2020-01-01');
    expect(await service.remindOverdue(14)).toBe(
      'تکلیف عقب‌افتاده‌ای وجود ندارد',
    );
    expect(notifications.publish).not.toHaveBeenCalled();
  });
});
