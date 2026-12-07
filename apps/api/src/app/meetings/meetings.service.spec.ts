import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AttendanceStatus, PeriodKind, Role } from '../../generated/prisma/enums';
import { AttendanceService } from '../attendance/attendance.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { DataService } from '../data/data.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { MeetingsService } from './meetings.service';

describe('virtual meeting attendance', () => {
  const teacher = { id: 't1', role: Role.TEACHER } as AuthenticatedUser;
  const meeting = {
    id: 'm1',
    teacher_id: 't1',
    class_id: 'c1',
    period_id: 'p1',
    starts_at: '2026-09-23T08:00:00Z',
    ends_at: '2026-09-23T09:00:00Z',
  };
  let service: MeetingsService;
  let tx: {
    attendanceSession: { upsert: jest.Mock; findMany: jest.Mock };
    attendanceRecord: { upsert: jest.Mock; findMany: jest.Mock };
  };
  let notify: jest.Mock;
  let data: { findOne: jest.Mock; findMany: jest.Mock; insertOne: jest.Mock };
  let schoolPeriod: { findFirst: jest.Mock; findMany: jest.Mock };
  let classSubject: { findMany: jest.Mock };

  beforeEach(() => {
    tx = {
      attendanceSession: {
        upsert: jest.fn().mockImplementation(({ create }) => Promise.resolve({ id: create.classId === 'c1' ? 'a1' : `a-${create.classId}` })),
        findMany: jest.fn().mockResolvedValue([]),
      },
      attendanceRecord: { upsert: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
    };
    notify = jest.fn();
    schoolPeriod = {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([{ id: 'p2', name: 'زنگ دوم' }]),
    };
    classSubject = { findMany: jest.fn().mockResolvedValue([]) };
    data = {
      findOne: jest.fn().mockResolvedValue(meeting),
      insertOne: jest.fn().mockResolvedValue({ id: 'stay' }),
      findMany: jest
        .fn()
        .mockImplementation((table: string) =>
          Promise.resolve(
            table === 'profiles'
              ? [{ id: 's1', class_id: 'c1' }, { id: 's2', class_id: 'c1' }]
              : [],
          ),
        ),
    };
    service = new MeetingsService(
      data as unknown as DataService,
      { get: (key: string) => key === 'ROOMKIT_API_KEY' ? 'test-key' : undefined } as ConfigService,
      {
        ...tx,
        schoolPeriod,
        classSubject,
        appRecord: { findMany: jest.fn().mockResolvedValue([]) },
        weeklyScheduleEntry: { findMany: jest.fn().mockResolvedValue([]) },
        $transaction: (fn: (transaction: typeof tx) => unknown) => fn(tx),
        user: {
          findMany: jest.fn().mockResolvedValue([
            { id: 's1', fullName: 'علی' },
            { id: 's2', fullName: 'رضا' },
          ]),
        },
      } as unknown as PrismaService,
      {} as StorageService,
      { syncParentNotifications: notify } as unknown as AttendanceService,
    );
  });

  it('refuses students, parents and other teachers on both read and write, while allowing staff and admins', async () => {
    for (const actor of [
      { id: 's1', role: Role.STUDENT },
      { id: 'p1', role: Role.PARENT },
      { id: 't2', role: Role.TEACHER },
    ]) {
      await expect(
        service.attendancePreview('room', actor as AuthenticatedUser),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.syncAttendance('room', actor as AuthenticatedUser),
      ).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(tx.attendanceSession.upsert).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();

    for (const actor of [
      { id: 'st1', role: Role.STAFF },
      { id: 'a1', role: Role.ADMIN },
      { id: 'sa1', role: Role.SUPER_ADMIN },
    ]) {
      await expect(
        service.attendancePreview('room', actor as AuthenticatedUser),
      ).resolves.toHaveProperty('students');
      await expect(
        service.syncAttendance('room', actor as AuthenticatedUser, [
          { studentId: 's1', status: AttendanceStatus.PRESENT },
          { studentId: 's2', status: AttendanceStatus.ABSENT },
        ]),
      ).resolves.toMatchObject({ students: 2, present: 1 });
    }
    expect(tx.attendanceRecord.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ note: 'ثبت توسط کادر از کلاس آنلاین' }),
      }),
    );
  });

  it('records teacher corrections before queuing parent notifications', async () => {
    const records = [
      { studentId: 's1', status: AttendanceStatus.PRESENT },
      { studentId: 's2', status: AttendanceStatus.ABSENT },
    ];
    await expect(
      service.syncAttendance('room', teacher, records),
    ).resolves.toMatchObject({ students: 2, present: 1 });
    expect(
      tx.attendanceRecord.upsert.mock.calls.map(
        (call) => call[0].create.status,
      ),
    ).toEqual(['PRESENT', 'ABSENT']);
    expect(notify).toHaveBeenCalledWith(
      'a1',
      'c1',
      new Date('2026-09-23T00:00:00Z'),
    );
    expect(notify.mock.invocationCallOrder[0]).toBeGreaterThan(
      tx.attendanceRecord.upsert.mock.invocationCallOrder[1],
    );
  });

  it('offers attendance on joining a lesson without a preset period to its teacher, staff and admins only', async () => {
    data.findOne.mockResolvedValue({
      ...meeting, slug: 'room', is_active: true, passcode: '1234', period_id: null, starts_at: null,
    });
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ token: 'token' }), { status: 200 }),
    );
    try {
      for (const [id, role, roomRole, attendance] of [
        ['t1', Role.TEACHER, 'host', true],
        ['st1', Role.STAFF, 'presenter', true],
        ['a1', Role.ADMIN, 'host', true],
        ['sa1', Role.SUPER_ADMIN, 'host', true],
        ['t2', Role.TEACHER, 'presenter', false],
        ['s1', Role.STUDENT, 'attendee', false],
      ] as const) {
        await expect(service.join({ slug: 'room' }, { id, role, fullName: id } as AuthenticatedUser, 'ip'))
          .resolves.toMatchObject({ role: roomRole, attendance });
      }
      await expect(service.join({ slug: 'room', displayName: 'مهمان', passcode: '1234' }, null, 'ip'))
        .resolves.toMatchObject({ role: 'guest', attendance: false });
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('shows the roster before selection, loads saved statuses for the selected period, and registers there', async () => {
    data.findOne.mockResolvedValue({ ...meeting, period_id: null });
    const initial = await service.attendancePreview('room', teacher);
    expect(initial.students.map((student) => student.id)).toEqual(['s1', 's2']);
    expect(initial.periods).toEqual([{ id: 'p2', name: 'زنگ دوم' }]);
    expect(tx.attendanceSession.findMany).not.toHaveBeenCalled();

    await expect(service.syncAttendance('room', teacher, undefined)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.syncAttendance('room', teacher, undefined, 'inactive')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.attendanceSession.upsert).not.toHaveBeenCalled();

    schoolPeriod.findFirst.mockResolvedValue({ id: 'p2' });
    tx.attendanceSession.findMany.mockResolvedValue([{
      records: [{ studentId: 's1', status: AttendanceStatus.EXCUSED }],
    }]);
    const selected = await service.attendancePreview('room', teacher, 'p2');
    expect(schoolPeriod.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'p2', isActive: true, kind: PeriodKind.CLASS },
    }));
    expect(tx.attendanceSession.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { classId: { in: ['c1'] }, periodId: 'p2', date: new Date('2026-09-23') },
    }));
    expect(selected.students[0].status).toBe(AttendanceStatus.EXCUSED);
    tx.attendanceRecord.findMany.mockResolvedValue([{ studentId: 's1', status: AttendanceStatus.EXCUSED }]);
    await service.syncAttendance('room', teacher, [
      { studentId: 's1', status: AttendanceStatus.EXCUSED },
      { studentId: 's2', status: AttendanceStatus.PRESENT },
    ], 'p2');
    expect(tx.attendanceSession.upsert.mock.calls[0][0].create.periodId).toBe('p2');
    expect(tx.attendanceRecord.upsert.mock.calls.map(([record]) => record.create.studentId)).toEqual(['s2']);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('keeps the configured period when a different period is submitted', async () => {
    const preview = await service.attendancePreview('room', teacher, 'p2');
    expect(preview.periods).toBeNull();
    await service.syncAttendance('room', teacher, undefined, 'p2');
    expect(schoolPeriod.findFirst).not.toHaveBeenCalled();
    expect(tx.attendanceSession.upsert.mock.calls[0][0].create.periodId).toBe('p1');
  });

  it('requires an unassigned host to teach every class in the meeting', async () => {
    data.findOne.mockResolvedValue({ ...meeting, teacher_id: null, class_ids: ['c1', 'c2'] });
    classSubject.findMany.mockResolvedValue([{ classId: 'c1' }]);
    await expect(service.attendancePreview('room', teacher)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.syncAttendance('room', teacher)).rejects.toBeInstanceOf(ForbiddenException);
    classSubject.findMany.mockResolvedValue([{ classId: 'c1' }, { classId: 'c2' }]);
    await expect(service.attendancePreview('room', teacher)).resolves.toHaveProperty('students');
  });

  it('rejects incomplete, duplicate and foreign rosters before writing', async () => {
    for (const ids of [['s1'], ['s1', 's1'], ['s1', 'foreign']]) {
      await expect(
        service.syncAttendance(
          'room',
          teacher,
          ids.map((studentId) => ({
            studentId,
            status: AttendanceStatus.ABSENT,
          })),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(tx.attendanceSession.upsert).not.toHaveBeenCalled();
  });

  it('refuses to let a teacher excuse an absence (P10-6)', async () => {
    await expect(
      service.syncAttendance('room', teacher, [
        { studentId: 's1', status: AttendanceStatus.EXCUSED },
        { studentId: 's2', status: AttendanceStatus.PRESENT },
      ]),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.attendanceRecord.upsert).not.toHaveBeenCalled();
  });

  it('leaves an absence the office excused as it is', async () => {
    tx.attendanceRecord.findMany.mockResolvedValue([
      { studentId: 's1', status: AttendanceStatus.EXCUSED },
    ]);
    await service.syncAttendance('room', teacher, [
      { studentId: 's1', status: AttendanceStatus.EXCUSED },
      { studentId: 's2', status: AttendanceStatus.ABSENT },
    ]);
    expect(
      tx.attendanceRecord.upsert.mock.calls.map((call) => call[0].create.studentId),
    ).toEqual(['s2']);
  });

  it('keeps a previously excused absence in the preview', async () => {
    tx.attendanceSession.findMany.mockResolvedValue([{
      records: [{ studentId: 's1', status: AttendanceStatus.EXCUSED }],
    }]);
    const preview = await service.attendancePreview('room', teacher);
    expect(preview.students[0].status).toBe(AttendanceStatus.EXCUSED);
  });

  it('marks students currently online mid-lesson as present (or late if joined >10m after start)', async () => {
    const now = Date.now();
    const startsAt = new Date(now - 20 * 60_000).toISOString();
    data.findOne.mockResolvedValue({ ...meeting, starts_at: startsAt, ends_at: new Date(now + 25 * 60_000).toISOString() });
    data.findMany.mockImplementation((table: string) => {
      if (table === 'profiles') return Promise.resolve([{ id: 's1', class_id: 'c1' }, { id: 's2', class_id: 'c1' }]);
      if (table === 'meeting_sessions') {
        return Promise.resolve([
          { user_id: 's1', joined_at: new Date(now - 18 * 60_000).toISOString(), left_at: null },
          { user_id: 's2', joined_at: new Date(now - 5 * 60_000).toISOString(), left_at: null },
        ]);
      }
      return Promise.resolve([]);
    });
    const preview = await service.attendancePreview('room', teacher);
    expect(preview.students).toEqual([
      expect.objectContaining({ id: 's1', online: true, status: AttendanceStatus.PRESENT }),
      expect.objectContaining({ id: 's2', online: true, status: AttendanceStatus.LATE }),
    ]);
  });

  describe('a lesson held for several classes', () => {
    beforeEach(() => {
      data.findOne.mockResolvedValue({ ...meeting, class_ids: ['c1', 'c2'] });
      data.findMany.mockImplementation((table: string) =>
        Promise.resolve(table === 'profiles' ? [{ id: 's1', class_id: 'c1' }, { id: 's2', class_id: 'c2' }] : []),
      );
    });

    it('takes the roll of every class in it', async () => {
      await service.attendancePreview('room', teacher);
      expect(data.findMany).toHaveBeenCalledWith('profiles', expect.arrayContaining([
        { column: 'class_id', operator: 'in', value: ['c1', 'c2'] },
      ]));
      expect(tx.attendanceSession.findMany.mock.calls[0][0].where).toMatchObject({ classId: { in: ['c1', 'c2'] } });
    });

    it('writes each student into their own class\'s register and tells each class\'s parents', async () => {
      await service.syncAttendance('room', teacher, [
        { studentId: 's1', status: AttendanceStatus.PRESENT },
        { studentId: 's2', status: AttendanceStatus.ABSENT },
      ]);
      expect(tx.attendanceSession.upsert.mock.calls.map((call) => call[0].create.classId)).toEqual(['c1', 'c2']);
      expect(tx.attendanceRecord.upsert.mock.calls.map((call) => [call[0].where.sessionId_studentId.sessionId, call[0].create.studentId]))
        .toEqual([['a1', 's1'], ['a-c2', 's2']]);
      expect(notify.mock.calls.map((call) => [call[0], call[1]])).toEqual([['a1', 'c1'], ['a-c2', 'c2']]);
    });
  });
});

describe('MeetingsService.myClassSessions', () => {
  const hour = 60 * 60 * 1000;
  const at = (offset: number) => new Date(Date.now() + offset).toISOString();
  const meetings = [
    { id: 'live', slug: 'live', title: 'ریاضی', is_active: true, class_id: 'c1', subject_id: 'sub1', teacher_id: 't1', starts_at: at(-0.5 * hour), ends_at: at(0.5 * hour), early_join_minutes: 10 },
    { id: 'soon', slug: 'soon', title: 'فیزیک', is_active: true, class_id: 'c1', teacher_id: 't1', starts_at: at(5 * 60_000), ends_at: at(hour), early_join_minutes: 10 },
    { id: 'later', slug: 'later', title: 'شیمی', is_active: true, class_id: 'c1', teacher_id: 't2', starts_at: at(24 * hour), ends_at: null, early_join_minutes: 10 },
    { id: 'over', slug: 'over', title: 'تمام‌شده', is_active: true, class_id: 'c1', teacher_id: 't1', starts_at: at(-3 * hour), ends_at: at(-hour) },
    { id: 'off', slug: 'off', title: 'غیرفعال', is_active: false, class_id: 'c1', teacher_id: 't1', starts_at: at(hour) },
    { id: 'other', slug: 'other', title: 'کلاس دیگر', is_active: true, class_id: 'c2', teacher_id: 't2', starts_at: at(hour) },
    { id: 'merged', slug: 'merged', title: 'جلسهٔ مدیر', is_active: true, class_id: 'c2', class_ids: ['c2', 'c1'], teacher_id: 't3', starts_at: at(2 * hour) },
    { id: 'parents', slug: 'parents', title: 'اولیا و مربیان', is_active: true, audience: 'parents', class_id: 'c1', class_ids: ['c1'], teacher_id: null, starts_at: at(4 * hour), early_join_minutes: 10 },
    { id: 'staff', slug: 'staff', title: 'شورای دبیران', is_active: true, audience: 'staff', staff_ids: ['t1', 't2'], class_id: null, class_ids: [], teacher_id: null, starts_at: at(3 * hour), early_join_minutes: 10 },
  ];
  let service: MeetingsService;

  beforeEach(() => {
    const tables: Record<string, unknown[]> = {
      meetings,
      classes: [{ id: 'c1', name: 'دهم ریاضی' }, { id: 'c2', name: 'دهم تجربی' }],
      subjects: [{ id: 'sub1', name: 'ریاضی ۱' }],
      profiles: [{ id: 's1', class_id: 'c1' }],
      parent_students: [{ parent_id: 'p1', student_id: 's1' }],
    };
    const data = { findMany: jest.fn().mockImplementation((table: string) => Promise.resolve(tables[table] ?? [])) };
    service = new MeetingsService(
      data as unknown as DataService,
      {} as ConfigService,
      {} as unknown as PrismaService,
      {} as StorageService,
      {} as unknown as AttendanceService,
    );
  });

  it('gives a student the live and upcoming sessions of their own class, in order', async () => {
    const rows = await service.myClassSessions({ id: 's1', role: Role.STUDENT } as AuthenticatedUser);
    expect(rows.map((row) => row.id)).toEqual(['live', 'soon', 'merged', 'later']);
    expect(rows[0]).toMatchObject({ live: true, canJoin: true, className: 'دهم ریاضی', subjectName: 'ریاضی ۱' });
    // held for two classes: a student of the second one is in it too, and sees both names
    expect(rows[2]).toMatchObject({ className: 'دهم تجربی، دهم ریاضی' });
    // Five minutes out is inside the ten-minute early-join window; a day out is not.
    expect(rows[1]).toMatchObject({ live: false, canJoin: true });
    expect(rows[3]).toMatchObject({ live: false, canJoin: false });
  });

  it('gives a teacher only the sessions they teach, and lets them open the room early', async () => {
    const rows = await service.myClassSessions({ id: 't2', role: Role.TEACHER } as AuthenticatedUser);
    expect(rows.map((row) => row.id)).toEqual(['other', 'staff', 'parents', 'later']);
    expect(rows.filter((row) => row.audience === 'classes').every((row) => row.canJoin)).toBe(true);
  });

  it('gives school staff all online class sessions, plus parents\' and invited staff meetings', async () => {
    const rows = await service.myClassSessions({ id: 'staff1', role: Role.STAFF } as AuthenticatedUser);
    expect(rows.map((row) => row.id)).toEqual(['live', 'soon', 'other', 'merged', 'parents', 'later']);
    expect(rows.filter((row) => row.audience === 'classes').every((row) => row.canJoin)).toBe(true);
  });

  it('gives the invited teachers a staff meeting, opening at the early-join window like anyone sitting in', async () => {
    const rows = await service.myClassSessions({ id: 't1', role: Role.TEACHER } as AuthenticatedUser);
    expect(rows.find((row) => row.id === 'staff')).toMatchObject({ audience: 'staff', className: null, canJoin: false });
    const uninvited = await service.myClassSessions({ id: 't3', role: Role.TEACHER } as AuthenticatedUser);
    expect(uninvited.map((row) => row.id)).toEqual(['merged', 'parents']);
  });

  it('gives a parent the parents\' meetings of their child\'s class, not the lessons, and an admin none', async () => {
    const parent = await service.myClassSessions({ id: 'p1', role: Role.PARENT } as AuthenticatedUser);
    expect(parent.map((row) => row.id)).toEqual(['parents']);
    expect(parent[0]).toMatchObject({ audience: 'parents', className: 'دهم ریاضی', canJoin: false });
    await expect(service.myClassSessions({ id: 'a1', role: Role.ADMIN } as AuthenticatedUser)).resolves.toEqual([]);
  });
});


describe('MeetingsService.join — a staff meeting', () => {
  const meeting = { id: 'm1', slug: 'staff', is_active: true, audience: 'staff', staff_ids: ['t1'], class_ids: [], teacher_id: 't9', student_can_publish: true };
  let fetchMock: jest.SpyInstance;
  let service: MeetingsService;

  beforeEach(() => {
    const data = {
      findOne: jest.fn().mockResolvedValue(meeting),
      findMany: jest.fn().mockResolvedValue([]),
      insertOne: jest.fn().mockResolvedValue({ id: 'new' }),
    };
    service = new MeetingsService(
      data as unknown as DataService,
      { get: (key: string) => (key === 'ROOMKIT_API_KEY' ? 'test-key' : undefined) } as unknown as ConfigService,
      {} as PrismaService,
      {} as StorageService,
      {} as AttendanceService,
    );
    fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ token: 't', identity: 'x' }), { status: 200 })));
  });

  afterEach(() => fetchMock.mockRestore());

  it('seats a teacher, hosts the principal and the named teacher, and has no register', async () => {
    await expect(service.join({ slug: 'staff' }, { id: 't1', role: Role.TEACHER, fullName: 'الف' } as AuthenticatedUser, 'ip'))
      .resolves.toMatchObject({ role: 'attendee', canPublish: true, attendance: false });
    await expect(service.join({ slug: 'staff' }, { id: 't9', role: Role.TEACHER, fullName: 'ب' } as AuthenticatedUser, 'ip'))
      .resolves.toMatchObject({ role: 'host' });
    await expect(service.join({ slug: 'staff' }, { id: 'a1', role: Role.ADMIN, fullName: 'مدیر' } as AuthenticatedUser, 'ip'))
      .resolves.toMatchObject({ role: 'host' });
  });

  it('turns away students, parents and the teachers who were not invited', async () => {
    for (const role of [Role.STUDENT, Role.PARENT, Role.TEACHER]) {
      await expect(service.join({ slug: 'staff' }, { id: 'x1', role, fullName: 'ج' } as AuthenticatedUser, 'ip'))
        .rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('will not save one with nobody invited', async () => {
    const body = { action: 'create', slug: 'staff', title: 'شورا', passcode: '1234', audience: 'staff', staffIds: [] };
    await expect(service.admin(body, { id: 'a1', role: Role.ADMIN } as AuthenticatedUser)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('MeetingsService.join — a parents\' meeting', () => {
  const meeting = { id: 'm1', slug: 'olia', is_active: true, audience: 'parents', class_id: 'c1', class_ids: ['c1'], teacher_id: 't9' };
  let fetchMock: jest.SpyInstance;
  let service: MeetingsService;

  beforeEach(() => {
    const tables: Record<string, unknown[]> = {
      profiles: [{ id: 's1', class_id: 'c1' }],
      parent_students: [{ parent_id: 'p1', student_id: 's1' }, { parent_id: 'p2', student_id: 's2' }],
    };
    const data = {
      findOne: jest.fn().mockResolvedValue(meeting),
      findMany: jest.fn().mockImplementation((table: string, filters: { value: unknown }[]) => Promise.resolve(
        table === 'parent_students' ? tables[table].filter((row) => (row as { parent_id: string }).parent_id === filters[0].value) : tables[table] ?? [])),
      insertOne: jest.fn().mockResolvedValue({ id: 'new' }),
    };
    service = new MeetingsService(
      data as unknown as DataService,
      { get: (key: string) => (key === 'ROOMKIT_API_KEY' ? 'test-key' : undefined) } as unknown as ConfigService,
      {} as PrismaService,
      {} as StorageService,
      {} as AttendanceService,
    );
    fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ token: 't', identity: 'x' }), { status: 200 })));
  });

  afterEach(() => fetchMock.mockRestore());

  it('lets in the class\'s parents and any teacher, with no register', async () => {
    await expect(service.join({ slug: 'olia' }, { id: 'p1', role: Role.PARENT, fullName: 'ولی' } as AuthenticatedUser, 'ip'))
      .resolves.toMatchObject({ role: 'attendee', attendance: false });
    await expect(service.join({ slug: 'olia' }, { id: 't1', role: Role.TEACHER, fullName: 'معلم' } as AuthenticatedUser, 'ip'))
      .resolves.toMatchObject({ role: 'presenter' });
    await expect(service.join({ slug: 'olia' }, { id: 't9', role: Role.TEACHER, fullName: 'میزبان' } as AuthenticatedUser, 'ip'))
      .resolves.toMatchObject({ role: 'host' });
  });

  it('turns away the students, and the parents of other classes', async () => {
    await expect(service.join({ slug: 'olia' }, { id: 's1', role: Role.STUDENT, fullName: 'دانش‌آموز' } as AuthenticatedUser, 'ip'))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.join({ slug: 'olia' }, { id: 'p2', role: Role.PARENT, fullName: 'ولی دیگر' } as AuthenticatedUser, 'ip'))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('MeetingsService.hosts', () => {
  const meeting = { id: 'm1', slug: 'riazi' };
  const joined = new Date().toISOString();
  const sessions = [
    { id: 's-student', meeting_id: 'm1', identity: 'u-student', role: 'attendee', joined_at: joined, left_at: null },
    { id: 's-teacher', meeting_id: 'm1', identity: 'u-teacher', role: 'host', joined_at: joined, left_at: null },
    { id: 's-teacher-again', meeting_id: 'm1', identity: 'u-teacher', role: 'host', joined_at: joined, left_at: joined },
    { id: 's-other', meeting_id: 'm1', identity: 'u-colleague', role: 'presenter', joined_at: joined, left_at: null },
    { id: 's-guest', meeting_id: 'm1', identity: 'guest-1', role: 'guest', joined_at: joined, left_at: null },
  ];
  let service: MeetingsService;

  beforeEach(() => {
    const byId = (rows: { id: string }[], filters: { value: unknown }[]) =>
      rows.find((row) => row.id === filters[0].value || (row as { slug?: string }).slug === filters[0].value) ?? null;
    const data = {
      findOne: jest.fn().mockImplementation((table: string, filters: { value: unknown }[]) =>
        Promise.resolve(byId(table === 'meetings' ? [meeting] : sessions, filters)),
      ),
      findMany: jest.fn().mockResolvedValue(sessions),
    };
    service = new MeetingsService(
      data as unknown as DataService,
      {} as ConfigService,
      {} as unknown as PrismaService,
      {} as StorageService,
      {} as unknown as AttendanceService,
    );
  });

  it('names the teachers once each, and never a student or a guest', async () => {
    await expect(service.hosts('riazi', 's-student')).resolves.toEqual(['u-teacher', 'u-colleague']);
  });

  it('excludes school staff observers from lead host tiles', async () => {
    sessions.push({ id: 's-staff', meeting_id: 'm1', identity: 'u-staff', role: 'presenter', observer: true, joined_at: new Date().toISOString(), left_at: null } as never);
    try {
      await expect(service.hosts('riazi', 's-student')).resolves.toEqual(['u-teacher', 'u-colleague']);
    } finally {
      sessions.pop();
    }
  });

  it('answers only someone who is in the meeting', async () => {
    await expect(service.hosts('riazi', '')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.hosts('riazi', 's-teacher-again')).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('MeetingsService.moderate (P10-1, P10-2)', () => {
  const host = { id: 't1', role: Role.TEACHER } as AuthenticatedUser;
  let meeting: Record<string, unknown>;
  let updateOne: jest.Mock;
  let fetchMock: jest.SpyInstance;
  let service: MeetingsService;

  const calls = () =>
    fetchMock.mock.calls.map(([url, init]) => ({
      path: new URL(String(url)).pathname,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    }));

  beforeEach(() => {
    meeting = { id: 'm1', slug: 'room', class_id: 'c1', teacher_id: 't1', speaker_identities: [], camera_identities: ['u-s1'] };
    updateOne = jest.fn().mockResolvedValue({});
    const data = { findOne: jest.fn().mockImplementation(() => Promise.resolve(meeting)), findMany: jest.fn().mockResolvedValue([]), updateOne };
    const config = { get: (key: string) => (key === 'ROOMKIT_API_KEY' ? 'test-key' : undefined) };
    service = new MeetingsService(
      data as unknown as DataService,
      config as unknown as ConfigService,
      {} as PrismaService,
      {} as StorageService,
      {} as AttendanceService,
    );
    fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ identity: 'u-s1' }), { status: 200 }));
  });

  afterEach(() => fetchMock.mockRestore());

  it('opens the mic on the live connection, keeping a camera already granted', async () => {
    await expect(service.moderate('room', 'u-s1', 'speak', host)).resolves.toMatchObject({ reconnect: false });
    expect(updateOne).toHaveBeenCalledWith('meetings', 'm1', { speaker_identities: ['u-s1'], camera_identities: ['u-s1'] });
    expect(calls()).toEqual([
      {
        path: '/api/v1/rooms/room/participants/u-s1/permissions',
        body: { canPublish: true, sources: ['microphone', 'camera'] },
      },
    ]);
  });

  it('takes everything away on silence', async () => {
    meeting['speaker_identities'] = ['u-s1'];
    await service.moderate('room', 'u-s1', 'silence', host);
    expect(updateOne).toHaveBeenCalledWith('meetings', 'm1', { speaker_identities: [], camera_identities: [] });
    expect(calls()[0].body).toEqual({ canPublish: false });
  });

  it('falls back to a rejoin when RoomKit cannot apply it live', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 404 }));
    await expect(service.moderate('room', 'u-s1', 'speak', host)).resolves.toMatchObject({ reconnect: true });
    // the grant is still stored, so the next token carries it
    expect(updateOne).toHaveBeenCalledWith('meetings', 'm1', expect.objectContaining({ speaker_identities: ['u-s1'] }));
  });

  it('lets only the meeting\'s own teacher decide', async () => {
    await expect(
      service.moderate('room', 'u-s1', 'speak', { id: 's9', role: Role.STUDENT } as AuthenticatedUser),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('MeetingsService — a grant lasts one sitting', () => {
  const student = { id: 's1', role: Role.STUDENT, fullName: 'علی' } as AuthenticatedUser;
  let meeting: Record<string, unknown>;
  let sessions: Record<string, unknown>[];
  let updateOne: jest.Mock;
  let fetchMock: jest.SpyInstance;
  let service: MeetingsService;

  const tokenRequest = () => JSON.parse(String(fetchMock.mock.calls[0][1].body));

  beforeEach(() => {
    meeting = {
      id: 'm1', slug: 'room', is_active: true, student_can_publish: false,
      speaker_identities: ['u-s1'], camera_identities: ['u-s1', 'u-s2'],
    };
    sessions = [];
    updateOne = jest.fn().mockResolvedValue({});
    const data = {
      findOne: jest.fn().mockImplementation((table: string, filters: { value: unknown }[]) =>
        Promise.resolve(table === 'meeting_sessions' ? sessions.find((s) => s.id === filters[0].value) ?? null : meeting)),
      findMany: jest.fn().mockImplementation(() => Promise.resolve(sessions)),
      insertOne: jest.fn().mockResolvedValue({ id: 'new' }),
      updateOne,
    };
    service = new MeetingsService(
      data as unknown as DataService,
      { get: (key: string) => (key === 'ROOMKIT_API_KEY' ? 'test-key' : undefined) } as unknown as ConfigService,
      {} as PrismaService,
      {} as StorageService,
      {} as AttendanceService,
    );
    fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ token: 't', identity: 'u-s1' }), { status: 200 }));
  });

  afterEach(() => fetchMock.mockRestore());

  it('drops a grant from an earlier lesson, so the student joins as a listener', async () => {
    sessions = [{ id: 'old', identity: 'u-s1', joined_at: '2026-01-01T08:00:00Z', left_at: '2026-01-01T09:00:00Z' }];
    await expect(service.join({ slug: 'room' }, student, 'ip')).resolves.toMatchObject({ canPublish: false });
    expect(tokenRequest()).toMatchObject({ canPublish: false });
    expect(updateOne).toHaveBeenCalledWith('meetings', 'm1', { speaker_identities: [], camera_identities: ['u-s2'] });
  });

  it('keeps it across the rejoin a grant forces', async () => {
    sessions = [{ id: 'old', identity: 'u-s1', joined_at: new Date(Date.now() - 60_000).toISOString(), left_at: new Date().toISOString() }];
    await expect(service.join({ slug: 'room' }, student, 'ip')).resolves.toMatchObject({ canPublish: true });
    expect(tokenRequest()).toMatchObject({ canPublish: true, sources: ['microphone', 'camera'] });
    expect(updateOne).not.toHaveBeenCalledWith('meetings', expect.anything(), expect.anything());
  });

  it('tells the room what the teacher allowed, so it does not rely on LiveKit alone', async () => {
    sessions = [{ id: 'x', meeting_id: 'm1', identity: 'u-s2', role: 'attendee', joined_at: '2026-01-01T08:00:00Z', left_at: null }];
    await expect(service.myGrant('room', 'x')).resolves.toEqual({ sources: ['camera'] });
    sessions = [{ id: 'x', meeting_id: 'm1', identity: 'u-s9', role: 'attendee' }];
    await expect(service.myGrant('room', 'x')).resolves.toEqual({ sources: [] });
    sessions = [{ id: 'x', meeting_id: 'other', identity: 'u-s2', role: 'attendee' }];
    await expect(service.myGrant('room', 'x')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('hands it back on a deliberate leave', async () => {
    sessions = [{ id: 'x', meeting_id: 'm1', identity: 'u-s1', role: 'attendee', user_id: 's1', joined_at: new Date().toISOString(), left_at: null }];
    await service.endSession('x', student, true);
    expect(updateOne).toHaveBeenCalledWith('meetings', 'm1', { speaker_identities: [], camera_identities: ['u-s2'] });
  });

  it('lists banned participants by display name and lets the host unban them', async () => {
    const teacher = { id: 't1', role: Role.TEACHER } as AuthenticatedUser;
    meeting.banned_identities = ['u-s1', 'u-s2'];
    sessions = [
      { id: 'x1', meeting_id: 'm1', identity: 'u-s1', display_name: 'علی رضایی' },
      { id: 'x2', meeting_id: 'm1', identity: 'u-s2', display_name: 'رضا کریمی' },
    ];
    await expect(service.banned('room', teacher)).resolves.toEqual([
      { identity: 'u-s1', displayName: 'علی رضایی' },
      { identity: 'u-s2', displayName: 'رضا کریمی' },
    ]);
    await expect(service.unban('room', 'u-s1', teacher)).resolves.toEqual({
      ok: true,
      bannedIdentities: ['u-s2'],
    });
    expect(updateOne).toHaveBeenCalledWith('meetings', 'm1', { banned_identities: ['u-s2'] });
    await expect(service.unban('room', 'u-s2', student)).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('MeetingsService — RoomKit answers that are not outages', () => {
  const meeting = { id: 'm1', slug: 'math', passcode: '1234', max_participants: 20, is_active: true, audience: 'staff', staff_ids: ['t1'], class_ids: [], teacher_id: 't9', student_can_publish: true };
  let fetchMock: jest.SpyInstance;
  let service: MeetingsService;
  let data: { findOne: jest.Mock; findMany: jest.Mock; insertOne: jest.Mock; updateOne: jest.Mock };

  beforeEach(() => {
    data = {
      findOne: jest.fn().mockResolvedValue(meeting),
      findMany: jest.fn().mockResolvedValue([]),
      insertOne: jest.fn().mockResolvedValue({ id: 'new' }),
      updateOne: jest.fn().mockResolvedValue({ id: 'm1' }),
    };
    service = new MeetingsService(
      data as unknown as DataService,
      { get: (key: string) => (key === 'ROOMKIT_API_KEY' ? 'test-key' : undefined) } as unknown as ConfigService,
      {} as PrismaService,
      {} as StorageService,
      {} as AttendanceService,
    );
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => fetchMock.mockRestore());

  it('tells the person joining that the room is full, with RoomKit\'s message, instead of a 502', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'ظرفیت این اتاق تکمیل است.' }), { status: 409 }));
    const join = service.join({ slug: 'math' }, { id: 't1', role: Role.TEACHER, fullName: 'الف' } as AuthenticatedUser, 'ip');
    await expect(join).rejects.toMatchObject({ status: 409, message: 'ظرفیت این اتاق تکمیل است.' });
  });

  it('still reports a real RoomKit failure as a bad gateway', async () => {
    fetchMock.mockResolvedValue(new Response('oops', { status: 500 }));
    const join = service.join({ slug: 'math' }, { id: 't1', role: Role.TEACHER, fullName: 'الف' } as AuthenticatedUser, 'ip');
    await expect(join).rejects.toMatchObject({ status: 502 });
  });

  const update = { action: 'update', id: 'm1', slug: 'math', title: 'ریاضی', passcode: '1234', maxParticipants: 100, audience: 'staff', staffIds: ['t1'] };

  it('raises the cap of a live class in place, without deleting the room', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response('{}', { status: 200 })));
    await service.admin(update, { id: 'a1', role: Role.ADMIN } as AuthenticatedUser);
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['PATCH']);
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/api\/v1\/rooms\/math$/);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toMatchObject({ maxParticipants: 100, passcode: '1234' });
    expect(data.updateOne).toHaveBeenCalled();
  });

  it('re-creates the room only when the slug itself changes', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response('{}', { status: 200 })));
    await service.admin({ ...update, slug: 'math-2' }, { id: 'a1', role: Role.ADMIN } as AuthenticatedUser);
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['DELETE', 'POST']);
  });
});

describe('MeetingsService — read-only post-class report', () => {
  const teacher = { id: 't1', role: Role.TEACHER, fullName: 'استاد محمودآبادی' } as AuthenticatedUser;
  const otherTeacher = { id: 't2', role: Role.TEACHER, fullName: 'استاد دیگر' } as AuthenticatedUser;
  const staff = { id: 'st1', role: Role.STAFF, fullName: 'معاون آموزشی' } as AuthenticatedUser;
  const admin = { id: 'a1', role: Role.ADMIN, fullName: 'مدیر مدرسه' } as AuthenticatedUser;
  const superAdmin = { id: 'sa1', role: Role.SUPER_ADMIN, fullName: 'مدیرکل' } as AuthenticatedUser;
  const student = { id: 's1', role: Role.STUDENT, fullName: 'علی رضایی' } as AuthenticatedUser;
  const parent = { id: 'p1', role: Role.PARENT, fullName: 'ولی علی' } as AuthenticatedUser;

  const baseMeeting = {
    id: 'm1',
    slug: 'physics-10',
    title: 'فیزیک دهم',
    audience: 'classes',
    class_id: 'c1',
    class_ids: ['c1'],
    subject_id: 'sub1',
    teacher_id: 't1',
    starts_at: '2026-09-23T08:00:00.000Z',
    ends_at: '2026-09-23T08:45:00.000Z',
  };

  let meetings: Record<string, unknown>[];
  let sessions: Record<string, unknown>[];
  let data: {
    findOne: jest.Mock;
    findMany: jest.Mock;
    insertOne: jest.Mock;
    updateOne: jest.Mock;
    deleteOne: jest.Mock;
  };
  let attendanceUpsert: jest.Mock;
  let notify: jest.Mock;
  let service: MeetingsService;

  beforeEach(() => {
    meetings = [baseMeeting];
    sessions = [];
    attendanceUpsert = jest.fn();
    notify = jest.fn();
    data = {
      findOne: jest.fn().mockImplementation((table: string, filters: { column: string; value: unknown }[]) => {
        if (table === 'meetings') {
          const slug = filters.find((f) => f.column === 'slug')?.value;
          return Promise.resolve(meetings.find((m) => m.slug === slug) ?? null);
        }
        return Promise.resolve(null);
      }),
      findMany: jest.fn().mockImplementation((table: string, filters: { column: string; value: unknown }[] = []) => {
        if (table === 'meetings') return Promise.resolve(meetings);
        if (table === 'meeting_sessions') {
          const mid = filters.find((f) => f.column === 'meeting_id')?.value;
          return Promise.resolve(mid ? sessions.filter((s) => s.meeting_id === mid) : sessions);
        }
        if (table === 'classes') return Promise.resolve([{ id: 'c1', name: 'دهم ریاضی' }]);
        if (table === 'subjects') return Promise.resolve([{ id: 'sub1', name: 'فیزیک' }]);
        if (table === 'profiles') {
          return Promise.resolve([
            { id: 's1', class_id: 'c1', role: 'student' },
            { id: 's2', class_id: 'c1', role: 'student' },
            { id: 's3', class_id: 'c1', role: 'student' },
          ]);
        }
        return Promise.resolve([]);
      }),
      insertOne: jest.fn(),
      updateOne: jest.fn(),
      deleteOne: jest.fn(),
    };

    const userDirectory = [
      { id: 't1', fullName: 'استاد محمودآبادی', role: Role.TEACHER },
      { id: 't2', fullName: 'استاد دیگر', role: Role.TEACHER },
      { id: 'a1', fullName: 'مدیر مدرسه', role: Role.ADMIN },
      { id: 's1', fullName: 'علی رضایی', role: Role.STUDENT },
      { id: 's2', fullName: 'رضا کریمی', role: Role.STUDENT },
      { id: 's3', fullName: 'سارا محمدی', role: Role.STUDENT },
    ];

    service = new MeetingsService(
      data as unknown as DataService,
      { get: () => 'test-key' } as unknown as ConfigService,
      {
        attendanceSession: { upsert: attendanceUpsert },
        attendanceRecord: { upsert: attendanceUpsert },
        user: {
          findMany: jest.fn().mockImplementation(({ where }: { where?: { id?: { in?: string[] } } }) => {
            const ids = where?.id?.in;
            return Promise.resolve(ids ? userDirectory.filter((u) => ids.includes(u.id)) : userDirectory);
          }),
        },
      } as unknown as PrismaService,
      {} as StorageService,
      { syncParentNotifications: notify } as unknown as AttendanceService,
    );
  });

  it('denies students and parents on both single report and report list, while allowing staff and admins', async () => {
    for (const denied of [student, parent]) {
      await expect(service.classReport('physics-10', denied)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.classReports(denied)).rejects.toBeInstanceOf(ForbiddenException);
    }

    for (const allowed of [teacher, staff, admin, superAdmin]) {
      await expect(service.classReport('physics-10', allowed)).resolves.toMatchObject({
        slug: 'physics-10',
        ended: false,
      });
      await expect(service.classReports(allowed)).resolves.toEqual([]);
    }
  });

  it('does NOT end a class at ends_at or by timeout while the teacher has not left', async () => {
    // Even though ends_at was hours/days ago, teacher left_at is null -> still NOT ended.
    sessions = [
      {
        id: 'ts1',
        meeting_id: 'm1',
        user_id: 't1',
        role: 'host',
        observer: false,
        display_name: 'استاد محمودآبادی',
        joined_at: '2026-09-23T08:00:00.000Z',
        left_at: null,
      },
      {
        id: 'ss1',
        meeting_id: 'm1',
        user_id: 's1',
        role: 'attendee',
        observer: false,
        display_name: 'علی رضایی',
        joined_at: '2026-09-23T08:05:00.000Z',
        left_at: '2026-09-23T08:45:00.000Z',
      },
    ];

    const report = await service.classReport('physics-10', admin);
    expect(report).toMatchObject({
      ended: false,
      endedAt: null,
      durationMinutes: null,
      students: [],
    });
    await expect(service.classReports(admin)).resolves.toEqual([]);
  });

  it('uses the teacher leave timestamp as session end, computes merged student minutes, excludes non-students and absent students, and has zero side effects', async () => {
    // Teacher stays past ends_at (08:45) and leaves at 08:50 -> endedAt is 08:50.
    sessions = [
      // Previous week's sitting (should NOT be summed into this sitting)
      {
        id: 'old-t',
        meeting_id: 'm1',
        user_id: 't1',
        role: 'host',
        observer: false,
        display_name: 'استاد محمودآبادی',
        joined_at: '2026-09-16T08:00:00.000Z',
        left_at: '2026-09-16T08:45:00.000Z',
      },
      {
        id: 'old-s1',
        meeting_id: 'm1',
        user_id: 's1',
        role: 'attendee',
        observer: false,
        display_name: 'علی رضایی',
        joined_at: '2026-09-16T08:00:00.000Z',
        left_at: '2026-09-16T08:45:00.000Z',
      },
      // Current sitting: teacher 08:00 -> 08:50 (50 min)
      {
        id: 'ts1',
        meeting_id: 'm1',
        user_id: 't1',
        role: 'host',
        observer: false,
        display_name: 'استاد محمودآبادی',
        joined_at: '2026-09-23T08:00:00.000Z',
        left_at: '2026-09-23T08:50:00.000Z',
      },
      // Admin observer (must be excluded from student list)
      {
        id: 'obs1',
        meeting_id: 'm1',
        user_id: 'a1',
        role: 'host',
        observer: true,
        display_name: 'مدیر مدرسه',
        joined_at: '2026-09-23T08:05:00.000Z',
        left_at: '2026-09-23T08:30:00.000Z',
      },
      // Guest (must be excluded)
      {
        id: 'g1',
        meeting_id: 'm1',
        user_id: null,
        role: 'guest',
        observer: false,
        display_name: 'مهمان',
        joined_at: '2026-09-23T08:05:00.000Z',
        left_at: '2026-09-23T08:40:00.000Z',
      },
      // Student 1: joined 08:10, never clicked leave (left_at null) -> capped at teacher leave 08:50 = 40 min
      {
        id: 'ss1',
        meeting_id: 'm1',
        user_id: 's1',
        role: 'attendee',
        observer: false,
        display_name: 'علی رضایی',
        joined_at: '2026-09-23T08:10:00.000Z',
        left_at: null,
      },
      // Student 2: two stays (08:00-08:20 and overlapping 08:15-08:30, plus 08:40-08:55 capped to 08:50) -> 30 + 10 = 40 min
      {
        id: 'ss2a',
        meeting_id: 'm1',
        user_id: 's2',
        role: 'attendee',
        observer: false,
        display_name: 'رضا کریمی',
        joined_at: '2026-09-23T08:00:00.000Z',
        left_at: '2026-09-23T08:20:00.000Z',
      },
      {
        id: 'ss2b',
        meeting_id: 'm1',
        user_id: 's2',
        role: 'attendee',
        observer: false,
        display_name: 'رضا کریمی',
        joined_at: '2026-09-23T08:15:00.000Z',
        left_at: '2026-09-23T08:30:00.000Z',
      },
      {
        id: 'ss2c',
        meeting_id: 'm1',
        user_id: 's2',
        role: 'attendee',
        observer: false,
        display_name: 'رضا کریمی',
        joined_at: '2026-09-23T08:40:00.000Z',
        left_at: '2026-09-23T08:55:00.000Z',
      },
      // Student 3 never joined -> absent, must not appear
    ];

    const report = await service.classReport('physics-10', teacher);
    expect(report).toMatchObject({
      meetingId: 'm1',
      slug: 'physics-10',
      title: 'فیزیک دهم',
      className: 'دهم ریاضی',
      subjectName: 'فیزیک',
      teacherId: 't1',
      teacherName: 'استاد محمودآبادی',
      ended: true,
      startedAt: '2026-09-23T08:00:00.000Z',
      endedAt: '2026-09-23T08:50:00.000Z',
      durationMinutes: 50,
    });
    expect(report.students).toHaveLength(2);
    expect(report.students.find((s) => s.studentId === 's1')).toMatchObject({
      fullName: 'علی رضایی',
      minutes: 40,
      lastLeftAt: '2026-09-23T08:50:00.000Z',
      sessionsCount: 1,
    });
    expect(report.students.find((s) => s.studentId === 's2')).toMatchObject({
      fullName: 'رضا کریمی',
      minutes: 40,
      lastLeftAt: '2026-09-23T08:50:00.000Z',
      sessionsCount: 3,
    });

    // Strictly read-only: no writes, no attendance changes, no parent SMS notifications
    expect(attendanceUpsert).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(data.insertOne).not.toHaveBeenCalled();
    expect(data.updateOne).not.toHaveBeenCalled();
    expect(data.deleteOne).not.toHaveBeenCalled();
  });

  it('scopes classReports list to the teacher’s own ended classes while admins/staff see all', async () => {
    meetings = [
      baseMeeting,
      { ...baseMeeting, id: 'm2', slug: 'math-10', title: 'ریاضی دهم', teacher_id: 't2' },
    ];
    sessions = [
      { id: 't1s', meeting_id: 'm1', user_id: 't1', role: 'host', observer: false, joined_at: '2026-09-23T08:00:00.000Z', left_at: '2026-09-23T08:40:00.000Z' },
      { id: 't2s', meeting_id: 'm2', user_id: 't2', role: 'host', observer: false, joined_at: '2026-09-23T09:00:00.000Z', left_at: '2026-09-23T09:45:00.000Z' },
    ];

    const forT1 = await service.classReports(teacher);
    expect(forT1.map((r) => r.slug)).toEqual(['physics-10']);

    const forT2 = await service.classReports(otherTeacher);
    expect(forT2.map((r) => r.slug)).toEqual(['math-10']);

    const forAdmin = await service.classReports(admin);
    expect(forAdmin.map((r) => r.slug)).toEqual(['math-10', 'physics-10']);
  });

  it('ignores multi-day stale student rows (null or late-closed left_at) even on the teacher’s first sitting and caps presence to the class span', async () => {
    meetings = [{
      ...baseMeeting,
      starts_at: '2026-12-06T08:00:00.000Z',
      ends_at: '2026-12-06T10:15:00.000Z',
      early_join_minutes: 10,
    }];
    sessions = [
      // Teacher's only recorded sitting: 08:00 -> 10:15 (135 min)
      {
        id: 'ts-today',
        meeting_id: 'm1',
        user_id: 't1',
        role: 'host',
        observer: false,
        display_name: 'استاد محمودآبادی',
        joined_at: '2026-12-06T08:00:00.000Z',
        left_at: '2026-12-06T10:15:00.000Z',
      },
      // Student 1: abandoned open row from 3 days ago (~4,380 min if unclamped) + real stay today (130 min)
      {
        id: 's1-stale-3d',
        meeting_id: 'm1',
        user_id: 's1',
        role: 'attendee',
        observer: false,
        display_name: 'علی رضایی',
        joined_at: '2026-12-03T09:00:00.000Z',
        left_at: null,
      },
      {
        id: 's1-today',
        meeting_id: 'm1',
        user_id: 's1',
        role: 'attendee',
        observer: false,
        display_name: 'علی رضایی',
        joined_at: '2026-12-06T08:05:00.000Z',
        left_at: '2026-12-06T10:15:00.000Z',
      },
      // Student 2: abandoned row from yesterday stamped today by room_finished (~1,515 min) — did NOT attend today
      {
        id: 's2-stale-1d',
        meeting_id: 'm1',
        user_id: 's2',
        role: 'attendee',
        observer: false,
        display_name: 'رضا کریمی',
        joined_at: '2026-12-05T09:00:00.000Z',
        left_at: '2026-12-06T10:15:00.000Z',
      },
      // Student 3: joined 10 min early (07:50) and stayed until 10:15 -> counted as 135 min (class span), not 145
      {
        id: 's3-early',
        meeting_id: 'm1',
        user_id: 's3',
        role: 'attendee',
        observer: false,
        display_name: 'سارا محمدی',
        joined_at: '2026-12-06T07:50:00.000Z',
        left_at: '2026-12-06T10:15:00.000Z',
      },
    ];

    const report = await service.classReport('physics-10', admin);
    expect(report.ended).toBe(true);
    expect(report.durationMinutes).toBe(135);
    expect(report.students.map((s) => ({ id: s.studentId, minutes: s.minutes }))).toEqual([
      { id: 's3', minutes: 135 },
      { id: 's1', minutes: 130 },
    ]);
  });

  it('merges overlapping stays and ignores prior-day stale rows in attendancePreview', async () => {
    const previewMeeting = {
      id: 'm1',
      slug: 'physics-10',
      audience: 'classes',
      class_id: 'c1',
      class_ids: ['c1'],
      teacher_id: 't1',
      period_id: 'p1',
      starts_at: '2026-12-06T08:00:00.000Z',
      ends_at: '2026-12-06T09:00:00.000Z',
      early_join_minutes: 10,
    };
    meetings = [previewMeeting];
    sessions = [
      // Prior-day stale row closed today (would add ~4,320 min if not scoped)
      { id: 'old', meeting_id: 'm1', user_id: 's1', role: 'attendee', joined_at: '2026-12-03T08:00:00.000Z', left_at: '2026-12-06T09:00:00.000Z' },
      // Two overlapping tabs today: 08:00-08:40 and 08:10-08:50 -> merged = 50 min (not 80)
      { id: 'tab1', meeting_id: 'm1', user_id: 's1', role: 'attendee', joined_at: '2026-12-06T08:00:00.000Z', left_at: '2026-12-06T08:40:00.000Z' },
      { id: 'tab2', meeting_id: 'm1', user_id: 's1', role: 'attendee', joined_at: '2026-12-06T08:10:00.000Z', left_at: '2026-12-06T08:50:00.000Z' },
    ];
    // Add attendanceSession.findMany mock needed by attendancePreview
    const prismaMock = (service as unknown as { prisma: Record<string, Record<string, jest.Mock>> }).prisma;
    prismaMock['attendanceSession']['findMany'] = jest.fn().mockResolvedValue([]);

    const preview = await service.attendancePreview('physics-10', teacher);
    expect(preview.students.find((s) => s.id === 's1')?.minutes).toBe(50);
  });

  it('does not drop live students in attendancePreview when room opens before starts_at or on a reused non-weekly meeting', async () => {
    const now = Date.now();
    const prismaMock = (service as unknown as { prisma: Record<string, Record<string, jest.Mock>> }).prisma;
    prismaMock['attendanceSession']['findMany'] = jest.fn().mockResolvedValue([]);

    // Case 1: Room opened early — starts_at is 2 hours in the future, student joined 20 min ago.
    meetings = [{
      ...baseMeeting,
      period_id: 'p1',
      starts_at: new Date(now + 2 * 60 * 60_000).toISOString(),
      ends_at: new Date(now + 3 * 60 * 60_000).toISOString(),
      early_join_minutes: 10,
      weekly: true,
    }];
    sessions = [
      { id: 'early-live', meeting_id: 'm1', user_id: 's1', role: 'attendee', joined_at: new Date(now - 20 * 60_000).toISOString(), left_at: null },
    ];
    const earlyPreview = await service.attendancePreview('physics-10', staff);
    expect(earlyPreview.students.find((s) => s.id === 's1')).toMatchObject({
      online: true,
      minutes: 20,
      status: AttendanceStatus.PRESENT,
    });

    // Case 2: Reused non-weekly meeting whose starts_at is 3 days old — ignores 3-day-old stay, keeps live stay.
    meetings = [{
      ...baseMeeting,
      period_id: 'p1',
      starts_at: new Date(now - 3 * 24 * 60 * 60_000).toISOString(),
      ends_at: new Date(now - 3 * 24 * 60 * 60_000 + 60 * 60_000).toISOString(),
      weekly: false,
    }];
    sessions = [
      { id: 'old-3d', meeting_id: 'm1', user_id: 's1', role: 'attendee', joined_at: new Date(now - 3 * 24 * 60 * 60_000).toISOString(), left_at: new Date(now - 3 * 24 * 60 * 60_000 + 45 * 60_000).toISOString() },
      { id: 'today-live', meeting_id: 'm1', user_id: 's1', role: 'attendee', joined_at: new Date(now - 15 * 60_000).toISOString(), left_at: null },
    ];
    const reusedPreview = await service.attendancePreview('physics-10', admin);
    expect(reusedPreview.students.find((s) => s.id === 's1')).toMatchObject({
      online: true,
      minutes: 15,
      status: AttendanceStatus.PRESENT,
    });
  });
});
