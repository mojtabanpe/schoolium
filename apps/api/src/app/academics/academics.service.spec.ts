import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ExamAttemptStatus, Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { AcademicsService } from './academics.service';

const student: AuthenticatedUser = { id: 's1', role: Role.STUDENT } as AuthenticatedUser;
const parent: AuthenticatedUser = { id: 'p1', role: Role.PARENT } as AuthenticatedUser;
const admin: AuthenticatedUser = { id: 'a1', role: Role.ADMIN } as AuthenticatedUser;

describe('AcademicsService', () => {
  let service: AcademicsService;
  let prisma: Record<string, Record<string, jest.Mock>>;

  beforeEach(async () => {
    prisma = {
      weeklyScheduleEntry: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn(),
        create: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      classSubject: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn(),
        create: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      // Every requested period is active unless a test says otherwise.
      schoolPeriod: {
        findMany: jest.fn().mockImplementation(({ where }: { where: { id: { in: string[] } } }) =>
          Promise.resolve(where.id.in.map((id) => ({ id }))),
        ),
      },
      examAttempt: { findMany: jest.fn().mockResolvedValue([]) },
      assignmentSubmission: { findMany: jest.fn().mockResolvedValue([]) },
      exam: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 's1', fullName: 'علی' }),
        findMany: jest.fn().mockImplementation(({ where }: { where: { id: { in: string[] } } }) =>
          // Every student in these tests sits in class c1.
          Promise.resolve(where.id.in.map((id) => ({ id, classId: 'c1' }))),
        ),
      },
      appRecord: {
        findMany: jest.fn().mockImplementation(({ where }: { where: { sourceTable: string | { in: string[] } } }) =>
          Promise.resolve(
            typeof where.sourceTable !== 'string'
              ? []
              : where.sourceTable === 'public.subjects'
              ? [{ sourceId: 'sub1', payload: { name: 'ریاضی' } }, { sourceId: 'sub2', payload: { name: 'تاریخ' } }]
              : where.sourceTable === 'public.parent_students'
              ? [{ payload: { parent_id: 'p1', student_id: 's1' } }]
              : where.sourceTable === 'public.grades'
                  ? [{ payload: { student_id: 's1', subject_id: 'sub1', class_id: 'c1', term: 'term1', score: 18, academic_year: '1404' } }]
                  : [{ sourceId: 'a1', payload: { class_id: 'c1', title: 'ریاضی', due_date: '2020-01-01' } }],
          ),
        ),
      },
      $transaction: jest.fn(),
    };
    prisma['$transaction'].mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
    const module: TestingModule = await Test.createTestingModule({
      providers: [AcademicsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get(AcademicsService);
  });

  it('keeps the repository to administrators for uploads and class families for downloads', async () => {
    prisma['appRecord']['findMany'].mockImplementation(({ where }: { where: { sourceTable: string } }) => Promise.resolve(
      where.sourceTable === 'public.classes' ? [{ sourceId: 'c1', payload: { teacher_id: 't1', name: 'کلاس' } }] :
      [],
    ));
    await expect(service.repositoryAccess('c1', { ...student, id: 'a1', role: Role.ADMIN })).resolves.toEqual({ read: true, write: true });
    // not even the class's own teacher
    await expect(service.repositoryAccess('c1', { ...student, id: 't1', role: Role.TEACHER })).resolves.toEqual({ read: false, write: false });
    await expect(service.repositoryAccess('c1', student)).resolves.toEqual({ read: true, write: false });
    await expect(service.repositoryAccess('other', student)).resolves.toEqual({ read: false, write: false });
  });

  it('gives a teacher their classes even though the repository is closed to them', async () => {
    prisma['appRecord']['findMany'].mockImplementation(({ where }: { where: { sourceTable: string } }) => Promise.resolve(
      where.sourceTable === 'public.classes'
        ? [{ sourceId: 'c1', payload: { name: 'دهم' } }, { sourceId: 'c2', payload: { name: 'یازدهم' } }]
        : [],
    ));
    prisma['weeklyScheduleEntry']['findMany'].mockResolvedValue([{ classId: 'c2' }]);
    const teacher = { ...student, id: 't9', role: Role.TEACHER };
    await expect(service.teachingClasses(teacher)).resolves.toEqual([{ id: 'c2', name: 'یازدهم' }]);
    await expect(service.repositoryClasses(teacher)).resolves.toEqual([]);
  });

  it('names the subject and the class on a teacher\'s own week', async () => {
    prisma['weeklyScheduleEntry']['findMany'].mockResolvedValue([
      { id: 'e1', classId: 'c1', weekday: 6, subjectId: 'sub1', teacherId: 't1', period: { name: 'زنگ اول' } },
    ]);
    prisma['appRecord']['findMany'].mockImplementation(({ where }: { where: { sourceTable: string } }) => Promise.resolve(
      where.sourceTable === 'public.classes' ? [{ sourceId: 'c1', payload: { name: 'دهم تجربی' } }]
        : [{ sourceId: 'sub1', payload: { name: 'ریاضی' } }],
    ));
    await expect(service.teacherSchedule('t1')).resolves.toEqual([
      expect.objectContaining({ id: 'e1', subjectName: 'ریاضی', className: 'دهم تجربی' }),
    ]);
    expect(prisma['weeklyScheduleEntry']['findMany']).toHaveBeenCalledWith(expect.objectContaining({ where: { teacherId: 't1' } }));
  });

  it('refuses two subjects in the same slot of one class', async () => {
    await expect(
      service.replaceSchedule('c1', { entries: [
        { weekday: 1, periodId: 'per1' },
        { weekday: 1, periodId: 'per1' },
      ] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a teacher already booked in another class at that hour', async () => {
    prisma['weeklyScheduleEntry']['findMany'].mockResolvedValue([
      { teacher: { fullName: 'خانم احمدی' }, period: { name: 'زنگ دوم' } },
    ]);
    await expect(
      service.replaceSchedule('c1', { entries: [{ weekday: 1, periodId: 'per1', teacherId: 't1' }] }),
    ).rejects.toThrow('خانم احمدی');
  });

  it('replaces the whole timetable of one class and nothing else', async () => {
    prisma['weeklyScheduleEntry']['findMany'].mockResolvedValue([]);
    await service.replaceSchedule('c1', { entries: [{ weekday: 1, periodId: 'per1', teacherId: 't1' }] });
    expect(prisma['weeklyScheduleEntry']['deleteMany']).toHaveBeenCalledWith({ where: { classId: 'c1' } });
    expect(prisma['weeklyScheduleEntry']['create']).toHaveBeenCalledTimes(1);
  });

  // ── P9-9 curriculum ─────────────────────────────────────────────────────────

  it('stores the subject name beside its id, so a rename cannot blank the list', async () => {
    await service.replaceCurriculum('c1', { subjects: [{ subjectId: 'sub1', teacherId: 't1' }] });
    expect(prisma['classSubject']['deleteMany']).toHaveBeenCalledWith({ where: { classId: 'c1' } });
    expect(prisma['classSubject']['create'].mock.calls[0][0].data).toMatchObject({
      classId: 'c1',
      subjectId: 'sub1',
      subjectName: 'ریاضی',
      teacherId: 't1',
    });
  });

  it('refuses the same subject twice on one class', async () => {
    await expect(
      service.replaceCurriculum('c1', { subjects: [{ subjectId: 'sub1' }, { subjectId: 'sub1' }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a subject that does not exist', async () => {
    await expect(
      service.replaceCurriculum('c1', { subjects: [{ subjectId: 'ghost' }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  // Putting a student's id in the teacher field would hand them a teacher's view of
  // the class through every screen that reads this table.
  it('refuses a teacher who is not staff', async () => {
    prisma['user']['findMany'].mockResolvedValue([]);
    await expect(
      service.replaceCurriculum('c1', { subjects: [{ subjectId: 'sub1', teacherId: 's1' }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('fills a timetable teacher from the curriculum when the cell names none', async () => {
    prisma['classSubject']['findMany'].mockResolvedValue([
      { subjectId: 'sub1', teacherId: 't9' },
    ]);
    await service.replaceSchedule('c1', {
      entries: [{ weekday: 1, periodId: 'per1', subjectId: 'sub1' }],
    });
    expect(prisma['weeklyScheduleEntry']['create'].mock.calls[0][0].data).toMatchObject({
      subjectId: 'sub1',
      teacherId: 't9',
    });
  });

  it('keeps a teacher named on the cell over the one from the curriculum', async () => {
    prisma['classSubject']['findMany'].mockResolvedValue([
      { subjectId: 'sub1', teacherId: 't9' },
    ]);
    await service.replaceSchedule('c1', {
      entries: [{ weekday: 1, periodId: 'per1', subjectId: 'sub1', teacherId: 't1' }],
    });
    expect(prisma['weeklyScheduleEntry']['create'].mock.calls[0][0].data.teacherId).toBe('t1');
  });

  it('shows a student only the curriculum of their own class', async () => {
    await service.curriculum(undefined, student);
    expect(prisma['classSubject']['findMany'].mock.calls[0][0].where).toEqual({
      classId: { in: ['c1'] },
    });
    await expect(service.curriculum('c9', student)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('returns only the requested class curriculum for staff', async () => {
    await service.curriculum('c2', admin);
    expect(prisma['classSubject']['findMany'].mock.calls[0][0].where).toEqual({
      classId: { in: ['c2'] },
    });
  });

  it('lets staff list curricula without a class filter', async () => {
    await service.curriculum(undefined, admin);
    expect(prisma['classSubject']['findMany'].mock.calls[0][0].where).toEqual({});
  });

  it('refuses a period that is not active', async () => {
    prisma['schoolPeriod']['findMany'].mockResolvedValue([]);
    await expect(service.replaceSchedule('c1', { entries: [{ weekday: 1, periodId: 'perX' }] })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lets a parent read their child’s report card but not another student’s', async () => {
    await expect(service.reportCard('s1', parent)).resolves.toBeDefined();
    await expect(service.reportCard('sX', parent)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.reportCard('sX', student)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.reportCard('sX', admin)).resolves.toBeDefined();
  });

  it('averages exams as percentages, since the two marking scales differ', async () => {
    prisma['examAttempt']['findMany'].mockResolvedValue([
      { score: 15, maxScore: 20, markedAt: new Date('2026-05-10'), submittedAt: null, exam: { title: 'میان‌ترم', subjectId: 'sub1', scheduledAt: null } },
      { score: 3, maxScore: 10, markedAt: new Date('2026-05-20'), submittedAt: null, exam: { title: 'آزمونک', subjectId: 'sub1', scheduledAt: null } },
    ]);
    const card = await service.reportCard('s1', admin);
    expect(card.exams).toEqual({ marked: 2, averagePercent: 52.5 });
    expect(card.subjects[0]).toMatchObject({ subjectId: 'sub1', termAverage: 18, examAveragePercent: 52.5 });
  });

  it('buckets progress by month and keeps each result as its own point', async () => {
    prisma['examAttempt']['findMany'].mockResolvedValue([
      { score: 10, maxScore: 20, markedAt: new Date('2026-05-10'), submittedAt: null, exam: { title: 'الف', subjectId: null, scheduledAt: null } },
      { score: 20, maxScore: 20, markedAt: new Date('2026-05-20'), submittedAt: null, exam: { title: 'ب', subjectId: null, scheduledAt: null } },
    ]);
    prisma['assignmentSubmission']['findMany'].mockResolvedValue([
      { submittedAt: new Date('2026-06-01'), isLate: false, grade: { score: 8, maxScore: 10, gradedAt: new Date('2026-06-02') } },
    ]);
    const { points, months } = await service.progress('s1', admin);
    expect(points).toHaveLength(3);
    expect(months).toEqual([
      { month: '2026-05', count: 2, averagePercent: 75 },
      { month: '2026-06', count: 1, averagePercent: 80 },
    ]);
  });

  it('leaves an ungraded submission out of the progress series', async () => {
    prisma['assignmentSubmission']['findMany'].mockResolvedValue([{ submittedAt: new Date('2026-06-01'), grade: null }]);
    await expect(service.progress('s1', admin)).resolves.toMatchObject({ points: [], months: [] });
  });

  it('lists only work that is still ahead, and marks what the child has not done', async () => {
    const dueDate = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    prisma['appRecord']['findMany'].mockImplementation(({ where }: { where: { sourceTable: string } }) =>
      Promise.resolve(
        where.sourceTable === 'public.parent_students'
            ? [{ payload: { parent_id: 'p1', student_id: 's1' } }]
            : [
                { sourceId: 'a1', payload: { class_id: 'c1', title: 'در مهلت', due_date: dueDate } },
                { sourceId: 'a2', payload: { class_id: 'c1', title: 'گذشته', due_date: '2020-01-01' } },
              ],
      ),
    );
    prisma['assignmentSubmission']['findMany'].mockResolvedValue([]);
    const upcoming = await service.upcoming(student);
    expect(upcoming.assignments.map((row) => row.title)).toEqual(['در مهلت']);
    expect(upcoming.assignments[0].pendingFor).toEqual(['s1']);
  });

  it('only offers a student published exams of their own classes', async () => {
    await service.upcoming(student);
    expect(prisma['exam']['findMany'].mock.calls[0][0].where).toMatchObject({ isPublished: true, classId: { in: ['c1'] } });
  });

  it('does not narrow the exam list for staff', async () => {
    await service.upcoming(admin);
    expect(prisma['exam']['findMany'].mock.calls[0][0].where).not.toHaveProperty('isPublished');
  });

  it('counts only marked attempts towards a report card', async () => {
    await service.reportCard('s1', admin);
    expect(prisma['examAttempt']['findMany'].mock.calls[0][0].where).toMatchObject({ status: ExamAttemptStatus.MARKED });
  });

  describe('what a family can read for itself', () => {
    it('gives a student their own grades, with the subject name resolved', async () => {
      const grades = await service.myGrades(student);
      expect(grades).toHaveLength(1);
      expect(grades[0]).toMatchObject({ student_id: 's1', subject_id: 'sub1', subject_name: 'ریاضی', score: 18, term: 'term1' });
    });

    it('gives a parent their children’s grades and nobody else’s', async () => {
      expect((await service.myGrades(parent)).map((g) => g.student_id)).toEqual(['s1']);
      expect(await service.myGrades({ ...parent, id: 'p-unlinked' })).toEqual([]);
    });

    it('gives staff nothing through the family endpoint', async () => {
      expect(await service.myGrades(admin)).toEqual([]);
    });

    it('names each subject on the report card, which a family cannot look up', async () => {
      const card = await service.reportCard('s1', student);
      expect(card.subjects[0]).toMatchObject({ subjectId: 'sub1', subjectName: 'ریاضی' });
    });

    it('names the subject of each timetable slot', async () => {
      prisma['weeklyScheduleEntry']['findMany'].mockResolvedValue([
        { id: 'e1', classId: 'c1', weekday: 6, periodId: 'p1', subjectId: 'sub2', period: { id: 'p1' } },
      ]);
      const [entry] = await service.schedule(undefined, admin);
      expect(entry).toMatchObject({ subjectId: 'sub2', subjectName: 'تاریخ' });
    });
  });

  it('keeps the school entry window off the weekly timetable', async () => {
    prisma['schoolPeriod']['findMany'].mockResolvedValue([{ id: 'entry', kind: 'ENTRY' }]);
    await expect(
      service.replaceSchedule('c1', { entries: [{ weekday: 6, periodId: 'entry', subjectId: 'sub1' }] }),
    ).rejects.toThrow('ورود به مدرسه');
  });
});
