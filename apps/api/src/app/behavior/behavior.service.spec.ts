import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { BehaviorReportKind, Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { BehaviorService } from './behavior.service';

const teacher: AuthenticatedUser = { id: 't1', role: Role.TEACHER, permissions: [] } as AuthenticatedUser;
const registrar: AuthenticatedUser = { id: 'r1', role: Role.ADMIN, permissions: ['manage_students'] } as AuthenticatedUser;
const otherTeacher: AuthenticatedUser = { id: 't2', role: Role.TEACHER, permissions: [] } as AuthenticatedUser;
const parent: AuthenticatedUser = { id: 'p1', role: Role.PARENT, permissions: [] } as AuthenticatedUser;

describe('BehaviorService', () => {
  let service: BehaviorService;
  let prisma: Record<string, Record<string, jest.Mock>>;
  let notifications: { publish: jest.Mock };

  const draft = { id: 'b1', studentId: 's1', reportedById: 't1', kind: BehaviorReportKind.DISCIPLINARY, title: 'دیر آمدن', body: 'م', severity: 1, sharedAt: null, acknowledgedAt: null, acknowledgedById: null };

  beforeEach(async () => {
    prisma = {
      behaviorReport: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(draft),
        create: jest.fn().mockResolvedValue(draft),
        update: jest.fn().mockResolvedValue({ ...draft, sharedAt: new Date() }),
        delete: jest.fn(),
      },
      user: { findUnique: jest.fn().mockResolvedValue({ fullName: 'علی' }) },
      appRecord: { findMany: jest.fn().mockResolvedValue([{ payload: { parent_id: 'p1', student_id: 's1' } }]) },
    };
    notifications = { publish: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BehaviorService,
        { provide: PrismaService, useValue: prisma },
        { provide: NotificationsService, useValue: notifications },
      ],
    }).compile();
    service = module.get(BehaviorService);
  });

  it('hides unshared drafts from the family in the query, not the UI', async () => {
    await service.list({}, parent);
    expect(prisma['behaviorReport']['findMany'].mock.calls[0][0].where).toMatchObject({
      sharedAt: { not: null },
      studentId: { in: ['s1'] },
    });
    await service.list({}, registrar);
    expect(prisma['behaviorReport']['findMany'].mock.calls[1][0].where).not.toHaveProperty('sharedAt');
  });

  // Being staff is not a reason to read a wellbeing note about someone else's
  // student; every teacher used to see all of them.
  it('shows a teacher only the reports they filed themselves', async () => {
    await service.list({}, teacher);
    expect(prisma['behaviorReport']['findMany'].mock.calls[0][0].where).toEqual({ reportedById: 't1' });
  });

  // `create` validates before it touches Prisma, so it throws synchronously.
  it('refuses a report dated in the future', () => {
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    expect(() =>
      service.create({ studentId: 's1', kind: BehaviorReportKind.ACADEMIC, title: 'x', body: 'y', occurredOn: tomorrow }, teacher),
    ).toThrow(BadRequestException);
  });

  it('notifies the family only when the report is shared', async () => {
    await service.create({ studentId: 's1', kind: BehaviorReportKind.DISCIPLINARY, title: 'x', body: 'y', occurredOn: '2026-08-01' }, teacher);
    expect(notifications.publish).not.toHaveBeenCalled();
    await service.share('b1', teacher);
    expect(notifications.publish.mock.calls.map((call) => call[0].userId).sort()).toEqual(['p1', 's1']);
  });

  it('freezes a shared report against editing and deletion', async () => {
    prisma['behaviorReport']['findUnique'].mockResolvedValue({ ...draft, sharedAt: new Date() });
    await expect(service.update('b1', { title: 'x' }, teacher)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.remove('b1', teacher)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('keeps a teacher out of another teacher’s report', async () => {
    await expect(service.update('b1', { title: 'x' }, otherTeacher)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('records the first acknowledgement and keeps it', async () => {
    const already = new Date('2026-08-01');
    prisma['behaviorReport']['findUnique'].mockResolvedValue({ ...draft, sharedAt: new Date(), acknowledgedAt: already, acknowledgedById: 'p1' });
    await service.acknowledge('b1', parent);
    expect(prisma['behaviorReport']['update'].mock.calls[0][0].data).toEqual({ acknowledgedAt: already, acknowledgedById: 'p1' });
  });

  it('refuses acknowledgement from an unrelated family', async () => {
    prisma['behaviorReport']['findUnique'].mockResolvedValue({ ...draft, studentId: 'sX', sharedAt: new Date() });
    await expect(service.acknowledge('b1', parent)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
