import { ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AttendanceStatus, Role } from '../../generated/prisma/enums';
import { AttachmentsService } from '../attachments/attachments.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { STUDENT_FILE_PERMISSION, StudentFileService } from './student-file.service';

const registrar: AuthenticatedUser = { id: 'r1', role: Role.ADMIN, permissions: [STUDENT_FILE_PERMISSION] } as AuthenticatedUser;
const teacher: AuthenticatedUser = { id: 't1', role: Role.TEACHER, permissions: [] } as AuthenticatedUser;
const parent: AuthenticatedUser = { id: 'p1', role: Role.PARENT, permissions: [] } as AuthenticatedUser;
const student: AuthenticatedUser = { id: 's1', role: Role.STUDENT, permissions: [] } as AuthenticatedUser;

describe('StudentFileService', () => {
  let service: StudentFileService;
  let prisma: Record<string, Record<string, jest.Mock>>;

  beforeEach(async () => {
    prisma = {
      user: { findFirst: jest.fn().mockResolvedValue({ id: 's1', fullName: 'علی' }) },
      studentProfile: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn() },
      enrollmentEvent: { findMany: jest.fn().mockResolvedValue([]), create: jest.fn() },
      attendanceRecord: { findMany: jest.fn().mockResolvedValue([{ status: AttendanceStatus.PRESENT }, { status: AttendanceStatus.ABSENT }]) },
      examAttempt: { findMany: jest.fn().mockResolvedValue([{ score: 15, maxScore: 20, exam: { title: 'x' } }]) },
      assignmentSubmission: { findMany: jest.fn().mockResolvedValue([{ isLate: true, grade: { score: 8, maxScore: 10 } }]) },
      behaviorReport: { findMany: jest.fn().mockResolvedValue([]) },
      studentRiskScore: { findUnique: jest.fn().mockResolvedValue(null) },
      invoice: { findMany: jest.fn().mockResolvedValue([{ amount: 1000, payments: [{ amount: 400 }] }]) },
      consentForm: { findMany: jest.fn().mockResolvedValue([]) },
      activityEnrollment: { findMany: jest.fn().mockResolvedValue([]) },
      appRecord: { findMany: jest.fn().mockResolvedValue([{ payload: { parent_id: 'p1', student_id: 's1' } }]) },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StudentFileService,
        { provide: PrismaService, useValue: prisma },
        { provide: AttachmentsService, useValue: { list: jest.fn().mockResolvedValue([]) } },
      ],
    }).compile();
    service = module.get(StudentFileService);
  });

  it('never assembles counselling into the file, however senior the reader', async () => {
    const file = await service.file('s1', registrar);
    expect(file).not.toHaveProperty('counseling');
    expect(Object.keys(prisma)).toContain('user');
    expect(prisma['appRecord']['findMany'].mock.calls.every((call) => call[0].where.sourceTable !== 'public.counseling')).toBe(true);
  });

  it('keeps teachers out of the health and identity record', async () => {
    await expect(service.file('s1', teacher)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.file('s1', student)).resolves.toBeDefined();
    await expect(service.file('s1', parent)).resolves.toBeDefined();
    await expect(service.file('sX', parent)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('shows a family only the behaviour reports that were shared with them', async () => {
    await service.file('s1', parent);
    expect(prisma['behaviorReport']['findMany'].mock.calls[0][0].where).toMatchObject({ sharedAt: { not: null } });
    await service.file('s1', registrar);
    expect(prisma['behaviorReport']['findMany'].mock.calls[1][0].where).not.toHaveProperty('sharedAt');
  });

  it('summarises the modules that own the data rather than copying it', async () => {
    const file = await service.file('s1', registrar);
    expect(file.attendance).toMatchObject({ total: 2, present: 1, absent: 1 });
    expect(file.academic).toMatchObject({ examAveragePercent: 75, assignmentAveragePercent: 80, assignmentsLate: 1 });
    expect(file.finance).toMatchObject({ billed: 1000, paid: 400, outstanding: 600 });
  });

  it('lets a parent add a document but not a teacher', async () => {
    await expect(service.documentAccess('s1', parent)).resolves.toEqual({ read: true, write: true });
    await expect(service.documentAccess('s1', teacher)).resolves.toEqual({ read: false, write: false });
    await expect(service.documentAccess('s1', student)).resolves.toEqual({ read: true, write: false });
  });
});
