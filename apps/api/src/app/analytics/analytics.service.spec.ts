import { Test, TestingModule } from '@nestjs/testing';
import { AttendanceStatus, ExamAttemptStatus, Role } from '../../generated/prisma/enums';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { AnalyticsService } from './analytics.service';

const admin: AuthenticatedUser = { id: 'a1', role: Role.ADMIN, permissions: ['view_reports'] } as AuthenticatedUser;
const teacher: AuthenticatedUser = { id: 't1', role: Role.TEACHER, permissions: ['view_reports'] } as AuthenticatedUser;

describe('AnalyticsService', () => {
  let service: AnalyticsService;
  let prisma: Record<string, Record<string, jest.Mock>>;
  let notifications: { publish: jest.Mock; revoke: jest.Mock };

  const appRecords = (tables: Record<string, { sourceId: string; payload: Record<string, unknown> }[]>) =>
    jest.fn().mockImplementation(({ where }: { where: { sourceTable: string } }) =>
      Promise.resolve(tables[where.sourceTable] ?? []),
    );

  beforeEach(async () => {
    prisma = {
      appRecord: {
        findMany: appRecords({
          'public.classes': [{ sourceId: 'c1', payload: { name: 'اول الف', teacher_id: 't1' } }],
          'public.subjects': [
            { sourceId: 'sub1', payload: { name: 'ریاضی' } },
            { sourceId: 'sub2', payload: { name: 'ادبیات' } },
          ],
          'public.grades': [
            { sourceId: 'g1', payload: { student_id: 's1', subject_id: 'sub1', class_id: 'c1', score: 8 } },
            { sourceId: 'g2', payload: { student_id: 's2', subject_id: 'sub1', class_id: 'c1', score: 10 } },
            { sourceId: 'g3', payload: { student_id: 's1', subject_id: 'sub2', class_id: 'c1', score: 18 } },
            { sourceId: 'g4', payload: { student_id: 's2', subject_id: 'sub2', class_id: 'c1', score: 20 } },
          ],
          'public.assignments': [{ sourceId: 'a1', payload: { class_id: 'c1', subject_id: 'sub1', teacher_id: 't1' } }],
        }),
      },
      examAttempt: { findMany: jest.fn().mockResolvedValue([]) },
      assignmentSubmission: { findMany: jest.fn().mockResolvedValue([]) },
      attendanceSession: { findMany: jest.fn().mockResolvedValue([]) },
      attendanceRecord: { findMany: jest.fn().mockResolvedValue([]) },
      behaviorReport: { findMany: jest.fn().mockResolvedValue([]) },
      studentRiskScore: { findMany: jest.fn().mockResolvedValue([]), upsert: jest.fn(), update: jest.fn() },
      user: {
        findMany: jest.fn().mockImplementation(({ where }: { where: { role?: unknown } }) =>
          Promise.resolve(
            where?.role === Role.STUDENT
              ? [{ id: 's1', fullName: 'علی', classId: 'c1' }, { id: 's2', fullName: 'رضا', classId: 'c1' }]
              : [{ id: 't1', fullName: 'خانم احمدی' }],
          ),
        ),
      },
    };
    notifications = { publish: jest.fn(), revoke: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AnalyticsService,
        { provide: PrismaService, useValue: prisma },
        { provide: NotificationsService, useValue: notifications },
      ],
    }).compile();
    service = module.get(AnalyticsService);
  });

  it('ranks the hardest subject first, as a percentage of each mark’s own ceiling', async () => {
    const { subjects } = await service.subjectDifficulty();
    expect(subjects[0]).toMatchObject({ subjectName: 'ریاضی', averagePercent: 45, sampleSize: 2 });
    expect(subjects[1]).toMatchObject({ subjectName: 'ادبیات', averagePercent: 95 });
    // 8/20 is below half, 10/20 is exactly half — one of the two counts as failing.
    expect(subjects[0].failingShare).toBe(50);
  });

  it('ignores a class/subject pair with too few results to mean anything', async () => {
    const { needsReinforcement } = await service.subjectDifficulty();
    expect(needsReinforcement).toEqual([]);
  });

  it('puts exams on the same scale as term grades', async () => {
    prisma['examAttempt']['findMany'].mockResolvedValue([
      { studentId: 's1', score: 5, maxScore: 10, markedAt: new Date('2026-05-01'), submittedAt: null, status: ExamAttemptStatus.MARKED, exam: { classId: 'c1', subjectId: 'sub1', createdById: 't1', scheduledAt: null } },
    ]);
    const { subjects } = await service.comparison(admin);
    // Grades 8/20 and 10/20 with an exam 5/10 → (40 + 50 + 50) / 3.
    expect(subjects.find((row) => row.subjectId === 'sub1')).toMatchObject({ averagePercent: 46.7, sampleSize: 3 });
  });

  // `view_reports` is held by teachers, so the ranking of their colleagues must not
  // ride along in a report they can read.
  it('withholds the teacher ranking from anyone but management', async () => {
    const asAdmin = await service.comparison(admin);
    expect(asAdmin.teachers.length).toBeGreaterThan(0);
    const asTeacher = await service.comparison(teacher);
    expect(asTeacher.teachers).toEqual([]);
    expect(asTeacher.classes.length).toBeGreaterThan(0);
  });

  it('reports a teacher’s marking backlog rather than one blended score', async () => {
    prisma['examAttempt']['findMany'].mockResolvedValue([
      { studentId: 's1', score: 5, maxScore: 10, markedAt: null, submittedAt: new Date(), status: ExamAttemptStatus.SUBMITTED, exam: { classId: 'c1', subjectId: 'sub1', createdById: 't1', scheduledAt: null } },
    ]);
    prisma['attendanceSession']['findMany'].mockResolvedValue([
      { teacherId: 't1', records: [{ status: AttendanceStatus.PRESENT }, { status: AttendanceStatus.ABSENT }] },
    ]);
    const [teacher] = await service.teacherPerformance();
    expect(teacher).toMatchObject({
      teacherName: 'خانم احمدی',
      classes: ['اول الف'],
      rollCallSessions: 1,
      presenceRate: 50,
      unmarkedExamPapers: 1,
    });
  });

  it('scores a student with absences and missing work as high risk, and alerts once', async () => {
    prisma['attendanceRecord']['findMany'].mockResolvedValue([
      { studentId: 's1', status: AttendanceStatus.ABSENT, session: { date: new Date('2026-11-01') } },
      { studentId: 's1', status: AttendanceStatus.ABSENT, session: { date: new Date('2026-11-02') } },
      { studentId: 's1', status: AttendanceStatus.PRESENT, session: { date: new Date('2026-11-03') } },
    ]);
    // Only s1 has the absences; s2 is short on assignments alone, which is MEDIUM.
    const result = await service.computeRisk();
    expect(result.high).toBe(1);
    expect(result.alerted).toBe(1);
    expect(notifications.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'analytics.at-risk', dedupeKey: 'risk:s1:HIGH' }),
    );

    // Second run with the band already stored: no repeat alert.
    notifications.publish.mockClear();
    prisma['studentRiskScore']['findMany'].mockResolvedValue([
      { studentId: 's1', score: 90, band: 'HIGH' },
      { studentId: 's2', score: 90, band: 'HIGH' },
    ]);
    await service.computeRisk();
    expect(notifications.publish).not.toHaveBeenCalled();
  });

  it('queries school-entry dates and deduplicates daily records in risk factors', async () => {
    prisma['attendanceRecord']['findMany'].mockResolvedValue([
      { studentId: 's1', status: AttendanceStatus.ABSENT, session: { date: new Date('2026-11-01') } },
      { studentId: 's1', status: AttendanceStatus.ABSENT, session: { date: new Date('2026-11-01') } },
      { studentId: 's1', status: AttendanceStatus.PRESENT, session: { date: new Date('2026-11-02') } },
      { studentId: 's1', status: AttendanceStatus.PRESENT, session: { date: new Date('2026-11-02') } },
    ]);
    await service.computeRisk();
    expect(prisma['attendanceRecord']['findMany']).toHaveBeenCalledWith(expect.objectContaining({
      where: { session: { period: { kind: 'ENTRY' }, date: { gte: expect.any(Date) } } },
    }));
    const { create } = prisma['studentRiskScore']['upsert'].mock.calls[0][0];
    expect(create.factors).toMatchObject({ absenceRate: 50, monthlyAbsences: 1 });
  });

  it('withdraws the alert when a student stops being at risk', async () => {
    prisma['studentRiskScore']['findMany'].mockResolvedValue([{ studentId: 's1', score: 80, band: 'HIGH' }]);
    prisma['assignmentSubmission']['findMany'].mockResolvedValue([
      { studentId: 's1', assignmentId: 'a1', grade: null },
      { studentId: 's2', assignmentId: 'a1', grade: null },
    ]);
    await service.computeRisk();
    expect(notifications.revoke).toHaveBeenCalledWith('risk:s1:HIGH');
  });

  it('keeps the factors that produced a score, so a flag can be explained', async () => {
    prisma['attendanceRecord']['findMany'].mockResolvedValue([{ studentId: 's1', status: AttendanceStatus.ABSENT, session: { date: new Date('2026-11-01') } }]);
    await service.computeRisk();
    const { create } = prisma['studentRiskScore']['upsert'].mock.calls[0][0];
    expect(create.factors).toMatchObject({ absenceRate: 100, monthlyAbsences: 1, assignmentCompletion: 0 });
  });
});
