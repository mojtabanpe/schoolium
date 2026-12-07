import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import {
  AttendanceStatus,
  ExcuseStatus,
  ParentMeetingStatus,
  PeriodKind,
  Role,
} from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { AttachmentsService } from '../attachments/attachments.service';
import { JobsService } from '../jobs/jobs.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { morningRollUpCron } from './attendance.jobs';
import { AttendanceService, writableRecords } from './attendance.service';

describe('AttendanceService', () => {
  let service: AttendanceService;
  let prisma: Record<string, Record<string, jest.Mock>>;
  let notifications: { publish: jest.Mock; revoke: jest.Mock };
  let jobs: { reschedule: jest.Mock };

  beforeEach(async () => {
    prisma = {
      schoolPeriod: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue({ id: 'p1', name: 'زنگ اول' }),
      },
      attendanceSession: { findMany: jest.fn().mockResolvedValue([]) },
      appRecord: {
        count: jest.fn().mockResolvedValue(2),
        findMany: jest.fn().mockResolvedValue([]),
      },
      attendanceSetting: {
        upsert: jest
          .fn()
          .mockResolvedValue({
            monthlyAbsenceThreshold: 3,
            morningCutoffMinute: 450,
          }),
      },
      parentMeetingRequest: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      user: { findMany: jest.fn().mockResolvedValue([]) },
    };
    notifications = { publish: jest.fn(), revoke: jest.fn() };
    jobs = { reschedule: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AttendanceService,
        { provide: PrismaService, useValue: prisma },
        { provide: NotificationsService, useValue: notifications },
        {
          provide: AttachmentsService,
          useValue: {
            listMany: jest.fn(),
            replace: jest.fn(),
            removeAll: jest.fn(),
          },
        },
        {
          provide: ConfigService,
          useValue: { get: (_key: string, fallback: string) => fallback },
        },
        { provide: JobsService, useValue: jobs },
      ],
    }).compile();

    service = module.get<AttendanceService>(AttendanceService);
  });

  it("gives a student only their own row of each register, not their classmates'", async () => {
    const student = {
      id: 's1',
      role: Role.STUDENT,
      permissions: [],
    } as unknown as AuthenticatedUser;
    await service.sessions({}, student);
    const query = prisma['attendanceSession']['findMany'].mock.calls[0][0];
    expect(query.where.records).toEqual({ some: { studentId: 's1' } });
    expect(query.include.records.where).toEqual({ studentId: 's1' });
  });

  it('leaves the whole register to staff', async () => {
    const admin = {
      id: 'a1',
      role: Role.ADMIN,
      permissions: [],
    } as unknown as AuthenticatedUser;
    await service.sessions({}, admin);
    expect(
      prisma['attendanceSession']['findMany'].mock.calls[0][0].include.records
        .where,
    ).toBeUndefined();
  });

  it('queues absence SMS for both parents and revokes notifications after a correction', async () => {
    prisma['attendanceSession']['findUnique'] = jest.fn().mockResolvedValue({
      periodId: 'p1',
      period: { name: 'زنگ اول' },
    });
    prisma['attendanceRecord'] = {
      findMany: jest
        .fn()
        .mockResolvedValue([
          {
            id: 'r1',
            studentId: 's1',
            status: AttendanceStatus.ABSENT,
            student: { fullName: 'علی' },
          },
        ]),
    };
    prisma['appRecord']['findFirst'] = jest
      .fn()
      .mockResolvedValue({ payload: { name: 'کلاس اول' } });
    prisma['appRecord']['findMany'].mockResolvedValue([
      { payload: { student_id: 's1', parent_id: 'mother' } },
      { payload: { student_id: 's1', parent_id: 'father' } },
    ]);
    await service.syncParentNotifications(
      'session1',
      'c1',
      new Date('2026-09-23'),
    );
    expect(notifications.publish).toHaveBeenCalledTimes(2);
    expect(notifications.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'mother',
        channels: ['IN_APP', 'SMS'],
        dedupeKey: 'attendance:session1:p1:r1:mother',
        body: 'کلاس اول - زنگ اول - 2026-09-23',
      }),
    );
    prisma['attendanceRecord']['findMany'].mockResolvedValue([
      {
        id: 'r1',
        studentId: 's1',
        status: AttendanceStatus.PRESENT,
        student: { fullName: 'علی' },
      },
    ]);
    await service.syncParentNotifications(
      'session1',
      'c1',
      new Date('2026-09-23'),
    );
    expect(notifications.revoke).toHaveBeenCalledWith(
      'attendance:session1:p1:r1:mother',
    );
    expect(notifications.revoke).toHaveBeenCalledWith('attendance:r1:mother');
    expect(notifications.revoke).toHaveBeenCalledWith(
      'attendance:session1:p1:r1:father',
    );
    expect(notifications.revoke).toHaveBeenCalledWith('attendance:r1:father');
  });

  it('publishes distinct per-period dedupeKeys and SMS bodies when the same student is absent in multiple periods on one day', async () => {
    prisma['attendanceSession']['findUnique'] = jest
      .fn()
      .mockImplementation(({ where }: { where: { id: string } }) =>
        Promise.resolve(
          where.id === 'session-p1'
            ? { periodId: 'period-1', period: { name: 'زنگ اول' } }
            : { periodId: 'period-3', period: { name: 'زنگ سوم' } },
        ),
      );
    prisma['attendanceRecord'] = {
      findMany: jest
        .fn()
        .mockImplementation(({ where }: { where: { sessionId: string } }) =>
          Promise.resolve([
            {
              id: where.sessionId === 'session-p1' ? 'rec-p1' : 'rec-p3',
              studentId: 's1',
              status: AttendanceStatus.ABSENT,
              student: { fullName: 'علی' },
            },
          ]),
        ),
    };
    prisma['appRecord']['findFirst'] = jest
      .fn()
      .mockResolvedValue({ payload: { name: 'دهم ریاضی' } });
    prisma['appRecord']['findMany'].mockResolvedValue([
      { payload: { student_id: 's1', parent_id: 'mother' } },
    ]);

    await service.syncParentNotifications(
      'session-p1',
      'c1',
      new Date('2026-12-06'),
    );
    await service.syncParentNotifications(
      'session-p3',
      'c1',
      new Date('2026-12-06'),
    );

    expect(notifications.publish).toHaveBeenCalledTimes(2);
    const [first, second] = notifications.publish.mock.calls.map(
      (call) => call[0],
    );
    expect(first.dedupeKey).toBe(
      'attendance:session-p1:period-1:rec-p1:mother',
    );
    expect(second.dedupeKey).toBe(
      'attendance:session-p3:period-3:rec-p3:mother',
    );
    expect(first.dedupeKey).not.toBe(second.dedupeKey);
    expect(first.body).toBe('دهم ریاضی - زنگ اول - 2026-12-06');
    expect(second.body).toBe('دهم ریاضی - زنگ سوم - 2026-12-06');
    expect(first.body).not.toBe(second.body);
  });

  it('lists configured periods', async () => {
    await expect(service.periods()).resolves.toEqual([]);
  });

  it('turns the morning cutoff into a daily cron at that time', () => {
    expect(morningRollUpCron(450)).toBe('0 30 7 * * *');
    expect(morningRollUpCron(0)).toBe('0 0 0 * * *');
  });

  it('moves the morning job when the cutoff setting changes', async () => {
    prisma['attendanceSetting']['upsert'].mockResolvedValue({
      morningCutoffMinute: 485,
    });
    await service.updateSettings({
      monthlyAbsenceThreshold: 3,
      morningCutoffMinute: 485,
    });
    expect(jobs.reschedule).toHaveBeenCalledWith(
      'attendance.morning-roll-up',
      '0 5 8 * * *',
    );
  });

  it('notifies every parent of a first-period absentee once, on both channels', async () => {
    prisma['attendanceSession']['findMany'].mockResolvedValue([
      {
        records: [
          {
            id: 'r1',
            studentId: 's1',
            status: AttendanceStatus.ABSENT,
            student: { fullName: 'علی' },
          },
          {
            id: 'r2',
            studentId: 's2',
            status: AttendanceStatus.PRESENT,
            student: { fullName: 'رضا' },
          },
        ],
      },
    ]);
    prisma['appRecord']['findMany'].mockResolvedValue([
      { payload: { student_id: 's1', parent_id: 'mother' } },
      { payload: { student_id: 's1', parent_id: 'father' } },
      { payload: { student_id: 's2', parent_id: 'other' } },
    ]);
    const summary = await service.morningRollUp();
    expect(notifications.publish).toHaveBeenCalledTimes(2);
    expect(
      notifications.publish.mock.calls.map((call) => call[0].userId).sort(),
    ).toEqual(['father', 'mother']);
    expect(notifications.publish.mock.calls[0][0].channels).toHaveLength(2);
    expect(summary).toContain('1 غیبت/تأخیر');
  });

  it('says so rather than notifying anyone when no period is configured', async () => {
    prisma['schoolPeriod']['findFirst'].mockResolvedValue(null);
    await expect(service.morningRollUp()).resolves.toContain('هیچ زنگ فعالی');
    expect(notifications.publish).not.toHaveBeenCalled();
  });

  it('counts only distinct school-entry absence days, never lesson absences or lateness', async () => {
    const session = (
      date: string,
      kind: PeriodKind,
      status: AttendanceStatus,
      studentId = 's1',
    ) => ({
      classId: 'c1',
      periodId: kind,
      period: { name: kind, kind },
      date: new Date(date),
      records: [{ studentId, status, student: { fullName: studentId } }],
    });
    prisma['attendanceSetting']['upsert'].mockResolvedValue({
      monthlyAbsenceThreshold: 1,
    });
    prisma['attendanceSession']['findMany'].mockResolvedValue([
      session('2026-11-01', PeriodKind.ENTRY, AttendanceStatus.ABSENT),
      session('2026-11-01', PeriodKind.ENTRY, AttendanceStatus.ABSENT),
      session('2026-11-02', PeriodKind.ENTRY, AttendanceStatus.ABSENT),
      session('2026-11-03', PeriodKind.ENTRY, AttendanceStatus.PRESENT),
      session('2026-11-04', PeriodKind.ENTRY, AttendanceStatus.LATE),
      session('2026-11-05', PeriodKind.ENTRY, AttendanceStatus.EXCUSED),
      session('2026-11-03', PeriodKind.CLASS, AttendanceStatus.ABSENT),
      session('2026-11-04', PeriodKind.CLASS, AttendanceStatus.ABSENT, 's2'),
      session('2026-11-05', PeriodKind.CLASS, AttendanceStatus.ABSENT, 's2'),
      session('2026-11-01', PeriodKind.ENTRY, AttendanceStatus.ABSENT, 's3'),
    ]);
    const result = await service.analytics('2026-11');
    expect(result.atRisk).toEqual([
      { studentId: 's1', studentName: 's1', count: 2 },
    ]);
    expect(
      result.groups.reduce((total, group) => total + group.absent, 0),
    ).toBe(7);
    prisma['parentMeetingRequest']['findUnique'].mockResolvedValue(null);
    prisma['parentMeetingRequest']['create'].mockResolvedValue({ id: 'm1' });
    await service.generateParentMeetings('2026-11');
    expect(prisma['parentMeetingRequest']['create']).toHaveBeenCalledTimes(1);
    expect(prisma['parentMeetingRequest']['create']).toHaveBeenCalledWith({
      data: {
        studentId: 's1',
        parentId: null,
        monthKey: '2026-11',
        absenceCount: 2,
        threshold: 1,
      },
    });
  });

  it('tops up an open meeting request instead of opening a second one for the month', async () => {
    jest.spyOn(service, 'analytics').mockResolvedValue({
      groups: [],
      threshold: 3,
      monthKey: '2026-08',
      atRisk: [{ studentId: 's1', studentName: 'علی', count: 5 }],
    } as Awaited<ReturnType<AttendanceService['analytics']>>);
    prisma['parentMeetingRequest']['findUnique'].mockResolvedValue({
      id: 'm1',
      status: ParentMeetingStatus.REQUESTED,
    });
    await expect(service.generateParentMeetings()).resolves.toMatchObject({
      created: 0,
      updated: 1,
    });
    expect(prisma['parentMeetingRequest']['create']).not.toHaveBeenCalled();
    expect(prisma['parentMeetingRequest']['update']).toHaveBeenCalledWith({
      where: { id: 'm1' },
      data: { absenceCount: 5, threshold: 3 },
    });
  });

  it('leaves a held meeting alone when the scan runs again', async () => {
    jest.spyOn(service, 'analytics').mockResolvedValue({
      groups: [],
      threshold: 3,
      monthKey: '2026-08',
      atRisk: [{ studentId: 's1', studentName: 'علی', count: 5 }],
    } as Awaited<ReturnType<AttendanceService['analytics']>>);
    prisma['parentMeetingRequest']['findUnique'].mockResolvedValue({
      id: 'm1',
      status: ParentMeetingStatus.HELD,
    });
    await expect(service.generateParentMeetings()).resolves.toMatchObject({
      created: 0,
      updated: 0,
    });
    expect(prisma['parentMeetingRequest']['update']).not.toHaveBeenCalled();
  });

  it('lets a teacher read back one roll call, but not browse the record or the excuses', async () => {
    const teacher = { id: 't1', role: Role.TEACHER } as AuthenticatedUser;
    await expect(
      service.sessions({ classId: 'c1', date: '2026-09-23' }, teacher),
    ).resolves.toEqual([]);
    expect(prisma['attendanceSession']['findMany']).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ classId: 'c1', teacherId: 't1' }),
      }),
    );
    await expect(service.sessions({}, teacher)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.excuses(teacher)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  describe('school entry', () => {
    const entry = {
      name: 'ورود به مدرسه',
      sortOrder: 0,
      startMinute: 420,
      endMinute: 465,
      kind: PeriodKind.ENTRY,
    };
    const first = {
      name: 'زنگ اول',
      sortOrder: 1,
      startMinute: 450,
      endMinute: 495,
    };

    beforeEach(() => {
      prisma['$transaction'] = jest.fn().mockResolvedValue(undefined);
    });

    it('lets the entry window overlap the first lesson', async () => {
      await expect(
        service.replacePeriods({ periods: [entry, first] }),
      ).resolves.toBeDefined();
    });

    it('still refuses two lessons that overlap', async () => {
      const second = {
        name: 'زنگ دوم',
        sortOrder: 2,
        startMinute: 480,
        endMinute: 525,
      };
      await expect(
        service.replacePeriods({ periods: [entry, first, second] }),
      ).rejects.toThrow('زنگ‌های کلاس نباید هم‌پوشانی داشته باشند');
    });

    it('allows only one active entry window', async () => {
      await expect(
        service.replacePeriods({
          periods: [entry, { ...entry, sortOrder: 5 }],
        }),
      ).rejects.toThrow('فقط یک بازهٔ ورود');
    });

    it('sends the morning notice from the entry roll-call, not the first lesson', async () => {
      prisma['schoolPeriod']['findFirst'].mockImplementation(
        ({ where }: { where: { kind?: PeriodKind } }) =>
          Promise.resolve(
            where.kind === PeriodKind.ENTRY
              ? { id: 'entry', name: 'ورود به مدرسه' }
              : { id: 'p1', name: 'زنگ اول' },
          ),
      );
      await service.morningRollUp();
      expect(prisma['attendanceSession']['findMany']).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ periodId: 'entry' }),
        }),
      );
    });
  });
});

describe('writableRecords (P10-6)', () => {
  const teacher = { id: 't1', role: Role.TEACHER } as AuthenticatedUser;
  const admin = { id: 'a1', role: Role.ADMIN } as AuthenticatedUser;
  const excused = [{ studentId: 's1', status: AttendanceStatus.EXCUSED }];

  it('refuses a teacher who marks anyone excused', () => {
    expect(() =>
      writableRecords(
        [{ studentId: 's2', status: AttendanceStatus.EXCUSED }],
        [],
        teacher,
      ),
    ).toThrow(ForbiddenException);
  });

  it('skips a record the office already excused instead of overwriting it', () => {
    const records = [
      { studentId: 's1', status: AttendanceStatus.ABSENT },
      { studentId: 's2', status: AttendanceStatus.PRESENT },
    ];
    expect(writableRecords(records, excused, teacher)).toEqual([records[1]]);
  });

  it('lets an administrator excuse and un-excuse', () => {
    const records = [
      { studentId: 's1', status: AttendanceStatus.ABSENT },
      { studentId: 's2', status: AttendanceStatus.EXCUSED },
    ];
    expect(writableRecords(records, excused, admin)).toEqual(records);
  });
});

describe('deleting attendance excuses', () => {
  const admin = {
    id: 'admin',
    role: Role.ADMIN,
    permissions: ['manage_attendance'],
  } as AuthenticatedUser;
  let service: AttendanceService;
  const tx = {
    absenceExcuse: { findUnique: jest.fn(), delete: jest.fn() },
    attendanceRecord: { updateMany: jest.fn() },
  };
  const attachments = { removeAll: jest.fn() };
  const transaction = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    tx.absenceExcuse.findUnique.mockResolvedValue({
      id: 'e1',
      recordId: 'r1',
      status: ExcuseStatus.PENDING,
    });
    transaction.mockImplementation(async (callback) => callback(tx));
    service = new AttendanceService(
      { $transaction: transaction } as unknown as PrismaService,
      {} as NotificationsService,
      attachments as unknown as AttachmentsService,
      {} as ConfigService,
      {} as JobsService,
    );
  });

  it.each([Role.STAFF, Role.TEACHER, Role.PARENT, Role.STUDENT, Role.ADMIN])(
    'refuses %s without administrative attendance access',
    async (role) => {
      await expect(
        service.deleteExcuse('e1', {}, { ...admin, role, permissions: [] }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(transaction).not.toHaveBeenCalled();
      expect(attachments.removeAll).not.toHaveBeenCalled();
    },
  );

  it('allows the super administrator without an explicit permission', async () => {
    await expect(
      service.deleteExcuse(
        'e1',
        {},
        { ...admin, role: Role.SUPER_ADMIN, permissions: [] },
      ),
    ).resolves.toEqual({ id: 'e1' });
  });

  it.each([ExcuseStatus.PENDING, ExcuseStatus.REJECTED])(
    'deletes %s and its evidence without changing attendance',
    async (status) => {
      tx.absenceExcuse.findUnique.mockResolvedValue({
        id: 'e1',
        recordId: 'r1',
        status,
      });
      await expect(service.deleteExcuse('e1', {}, admin)).resolves.toEqual({
        id: 'e1',
      });
      expect(tx.absenceExcuse.delete).toHaveBeenCalledWith({
        where: { id: 'e1' },
      });
      expect(attachments.removeAll).toHaveBeenCalledWith(
        'ABSENCE_EXCUSE',
        'e1',
      );
      expect(tx.attendanceRecord.updateMany).not.toHaveBeenCalled();
    },
  );

  it.each([AttendanceStatus.ABSENT, AttendanceStatus.LATE] as const)(
    'restores an approved excuse to %s only if it is still excused',
    async (restoreStatus) => {
      tx.absenceExcuse.findUnique.mockResolvedValue({
        id: 'e1',
        recordId: 'r1',
        status: ExcuseStatus.APPROVED,
      });
      await service.deleteExcuse('e1', { restoreStatus }, admin);
      expect(tx.attendanceRecord.updateMany).toHaveBeenCalledWith({
        where: { id: 'r1', status: AttendanceStatus.EXCUSED },
        data: {
          status: restoreStatus,
          recordedById: 'admin',
          recordedAt: expect.any(Date),
        },
      });
      expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: 'Serializable',
      });
    },
  );

  it('requires a replacement status for an approved request before deleting anything', async () => {
    tx.absenceExcuse.findUnique.mockResolvedValue({
      id: 'e1',
      status: ExcuseStatus.APPROVED,
    });
    await expect(service.deleteExcuse('e1', {}, admin)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(tx.absenceExcuse.delete).not.toHaveBeenCalled();
    expect(attachments.removeAll).not.toHaveBeenCalled();
  });

  it('returns not found for a missing request', async () => {
    tx.absenceExcuse.findUnique.mockResolvedValue(null);
    await expect(
      service.deleteExcuse('missing', {}, admin),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(attachments.removeAll).not.toHaveBeenCalled();
  });

  it('does not remove evidence when the attendance transaction fails', async () => {
    transaction.mockRejectedValueOnce(new Error('transaction failed'));
    await expect(service.deleteExcuse('e1', {}, admin)).rejects.toThrow(
      'transaction failed',
    );
    expect(attachments.removeAll).not.toHaveBeenCalled();
  });
});

describe('AttendanceService.report', () => {
  const staff = {
    id: 'st1',
    role: Role.STAFF,
    permissions: [],
  } as AuthenticatedUser;
  const admin = {
    id: 'a1',
    role: Role.ADMIN,
    permissions: [],
  } as AuthenticatedUser;
  const superAdmin = {
    id: 'sa1',
    role: Role.SUPER_ADMIN,
    permissions: [],
  } as AuthenticatedUser;
  const teacher = {
    id: 't1',
    role: Role.TEACHER,
    permissions: [],
  } as AuthenticatedUser;
  const student = {
    id: 's1',
    role: Role.STUDENT,
    permissions: [],
  } as AuthenticatedUser;
  const parent = {
    id: 'p1',
    role: Role.PARENT,
    permissions: [],
  } as AuthenticatedUser;

  const sampleSessions = [
    {
      id: 'sess1',
      classId: 'c1',
      periodId: 'p1',
      date: new Date('2026-12-05T00:00:00.000Z'),
      period: { id: 'p1', name: 'زنگ اول', sortOrder: 1 },
      records: [
        {
          studentId: 's1',
          status: AttendanceStatus.ABSENT,
          student: { id: 's1', fullName: 'علی کریمی' },
        },
        {
          studentId: 's2',
          status: AttendanceStatus.PRESENT,
          student: { id: 's2', fullName: 'رضا محمدی' },
        },
      ],
    },
    {
      id: 'sess2',
      classId: 'c1',
      periodId: 'p2',
      date: new Date('2026-12-06T00:00:00.000Z'),
      period: { id: 'p2', name: 'زنگ دوم', sortOrder: 2 },
      records: [
        {
          studentId: 's1',
          status: AttendanceStatus.LATE,
          student: { id: 's1', fullName: 'علی کریمی' },
        },
        {
          studentId: 's2',
          status: AttendanceStatus.EXCUSED,
          student: { id: 's2', fullName: 'رضا محمدی' },
        },
      ],
    },
  ];

  let findManySessions: jest.Mock;
  let findManyClassSubject: jest.Mock;
  let service: AttendanceService;

  beforeEach(() => {
    findManySessions = jest.fn().mockResolvedValue(sampleSessions);
    findManyClassSubject = jest.fn().mockResolvedValue([{ classId: 'c1' }]);
    const prisma = {
      attendanceSession: { findMany: findManySessions },
      appRecord: {
        findMany: jest
          .fn()
          .mockImplementation(
            ({ where }: { where?: { sourceTable?: string } }) =>
              Promise.resolve(
                where?.sourceTable === 'public.classes'
                  ? [
                      { sourceId: 'c1', payload: { name: 'دهم ریاضی' } },
                      { sourceId: 'c2', payload: { name: 'یازدهم تجربی' } },
                    ]
                  : [],
              ),
          ),
      },
      classSubject: { findMany: findManyClassSubject },
      weeklyScheduleEntry: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;
    service = new AttendanceService(
      prisma,
      {} as NotificationsService,
      {} as AttachmentsService,
      { get: (_key: string, fallback?: string) => fallback } as ConfigService,
      {} as JobsService,
    );
  });

  it('denies students and parents, while allowing staff, admins and super-admins to see all classes', async () => {
    for (const denied of [student, parent]) {
      await expect(
        service.report({ from: '2026-12-05', to: '2026-12-07' }, denied),
      ).rejects.toBeInstanceOf(ForbiddenException);
    }

    for (const allowed of [staff, admin, superAdmin]) {
      const result = await service.report(
        { from: '2026-12-05', to: '2026-12-07' },
        allowed,
      );
      expect(result.totals).toEqual({
        sessions: 2,
        students: 2,
        present: 1,
        absent: 1,
        late: 1,
        excused: 1,
      });
      expect(result.byClassPeriod).toHaveLength(2);
      expect(result.byStudent[0]).toMatchObject({
        studentId: 's1',
        className: 'دهم ریاضی',
        absent: 1,
        late: 1,
        excused: 0,
      });
      expect(result.byStudent[0].periods).toEqual([
        {
          periodId: 'p1',
          periodName: 'زنگ اول',
          absent: 1,
          late: 0,
          excused: 0,
        },
        {
          periodId: 'p2',
          periodName: 'زنگ دوم',
          absent: 0,
          late: 1,
          excused: 0,
        },
      ]);
    }
  });

  it('scopes teachers to their assigned classes and rejects unassigned class filters', async () => {
    await service.report({ from: '2026-12-05', to: '2026-12-07' }, teacher);
    expect(findManySessions).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ classId: { in: ['c1'] } }),
      }),
    );

    await expect(
      service.report(
        { from: '2026-12-05', to: '2026-12-07', classId: 'c2' },
        teacher,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('filters by normalized Persian student search, status, and rejects reversed date ranges', async () => {
    const bySearch = await service.report(
      { from: '2026-12-05', to: '2026-12-07', search: 'علي كريمي' },
      staff,
    );
    expect(bySearch.byStudent.map((r) => r.studentId)).toEqual(['s1']);

    const byStatus = await service.report(
      {
        from: '2026-12-05',
        to: '2026-12-07',
        status: AttendanceStatus.EXCUSED,
      },
      staff,
    );
    expect(byStatus.byStudent.map((r) => r.studentId)).toEqual(['s2']);
    expect(byStatus.totals.excused).toBe(1);
    expect(byStatus.totals.absent).toBe(0);

    await expect(
      service.report({ from: '2026-12-07', to: '2026-12-05' }, staff),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
