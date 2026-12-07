import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobRunStatus, PeriodKind, Role } from '../../generated/prisma/enums';
import type { AttachmentsService } from '../attachments/attachments.service';
import { AttendanceService } from '../attendance/attendance.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { DataService } from '../data/data.service';
import { JobsService } from '../jobs/jobs.service';
import { MeetingsService } from '../meetings/meetings.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { RoomkitEventsService } from '../roomkit/roomkit-events.service';
import { roomkitRoomName } from '../roomkit/roomkit-room';
import { StorageService } from '../storage/storage.service';
import { runWithSchoolId } from './tenant-context';
import { TenantService } from './tenant.service';

const describeLive = process.env['DATABASE_URL'] ? describe : describe.skip;

describeLive('Phase 2C multi-tenant A/B isolation (live PostgreSQL)', () => {
  let prisma: PrismaService;
  let data: DataService;
  let storage: StorageService;
  let meetings: MeetingsService;
  let attendance: AttendanceService;
  let roomkitEvents: RoomkitEventsService;
  let jobs: JobsService;
  let tempStorageDir: string;
  const origStorageRoot = process.env['STORAGE_ROOT'];

  const roomkitCalls: { method: string; path: string; body?: unknown }[] = [];

  const tag = randomUUID().slice(0, 8);
  const sharedSlug = `math-live-${tag}`;
  const schoolAId = randomUUID();
  const schoolBId = randomUUID();
  const adminAId = randomUUID();
  const adminBId = randomUUID();

  const adminA: AuthenticatedUser = {
    id: adminAId,
    email: `p2c-admin-a-${tag}@test.local`,
    username: `p2c-admin-a-${tag}`,
    fullName: 'مدیر مدرسه الف',
    role: Role.ADMIN,
    permissions: ['manage_meetings'],
    schoolId: schoolAId,
  };
  const adminB: AuthenticatedUser = {
    id: adminBId,
    email: `p2c-admin-b-${tag}@test.local`,
    username: `p2c-admin-b-${tag}`,
    fullName: 'مدیر مدرسه ب',
    role: Role.ADMIN,
    permissions: ['manage_meetings'],
    schoolId: schoolBId,
  };

  beforeAll(async () => {
    tempStorageDir = await mkdtemp(join(tmpdir(), 'schoolium-p2c-'));
    process.env['STORAGE_ROOT'] = tempStorageDir;

    prisma = new PrismaService(new ConfigService());
    await prisma.$connect();

    const tenant = new TenantService(prisma);
    data = new DataService(prisma, tenant);
    storage = new StorageService();
    const config = new ConfigService({
      SCHOOL_TIMEZONE: 'Asia/Tehran',
      ROOMKIT_URL: 'http://roomkit.test',
      ROOMKIT_API_KEY: 'test-key',
    });

    attendance = new AttendanceService(
      prisma,
      {
        publish: jest.fn().mockResolvedValue(undefined),
      } as unknown as NotificationsService,
      {} as AttachmentsService,
      config,
    );
    meetings = new MeetingsService(data, config, prisma, storage, attendance);
    // Stub outgoing HTTP to RoomKit while keeping all MeetingsService logic real.
    jest
      .spyOn(
        meetings as unknown as {
          roomkit: (
            method: string,
            path: string,
            body?: unknown,
          ) => Promise<unknown>;
        },
        'roomkit',
      )
      .mockImplementation(async (method, path, body) => {
        roomkitCalls.push({ method, path, body });
        if (path.endsWith('/tokens')) {
          const payload = body as { identity: string };
          return {
            token: `tok-${path}`,
            serverUrl: 'wss://livekit.test',
            identity: payload.identity,
          };
        }
        return { ok: true };
      });

    roomkitEvents = new RoomkitEventsService(data, prisma);
    jobs = new JobsService(prisma, new SchedulerRegistry(), config);

    await prisma.school.createMany({
      data: [
        {
          id: schoolAId,
          code: `p2c-a-${tag}`,
          name: `مدرسه الف ${tag}`,
          subdomain: `p2c-a-${tag}`,
          published: true,
        },
        {
          id: schoolBId,
          code: `p2c-b-${tag}`,
          name: `مدرسه ب ${tag}`,
          subdomain: `p2c-b-${tag}`,
          published: true,
        },
      ],
    });
    await prisma.user.createMany({
      data: [
        {
          id: adminAId,
          email: adminA.email,
          username: adminA.username,
          passwordHash: 'not-used',
          fullName: adminA.fullName,
          role: Role.ADMIN,
        },
        {
          id: adminBId,
          email: adminB.email,
          username: adminB.username,
          passwordHash: 'not-used',
          fullName: adminB.fullName,
          role: Role.ADMIN,
        },
      ],
    });
    await prisma.schoolMembership.createMany({
      data: [
        { userId: adminAId, schoolId: schoolAId },
        { userId: adminBId, schoolId: schoolBId },
      ],
    });
  });

  afterAll(async () => {
    jobs.onModuleDestroy();
    await prisma.jobRun.deleteMany({
      where: {
        OR: [
          { schoolId: { in: [schoolAId, schoolBId] } },
          { name: { startsWith: `p2c.${tag}.` } },
        ],
      },
    });
    await prisma.schoolPeriod.deleteMany({
      where: { schoolId: { in: [schoolAId, schoolBId] } },
    });
    await prisma.attendanceSetting.deleteMany({
      where: { schoolId: { in: [schoolAId, schoolBId] } },
    });
    await prisma.appRecord.deleteMany({
      where: { schoolId: { in: [schoolAId, schoolBId] } },
    });
    await prisma.schoolMembership.deleteMany({
      where: { schoolId: { in: [schoolAId, schoolBId] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [adminAId, adminBId] } },
    });
    await prisma.school.deleteMany({
      where: { id: { in: [schoolAId, schoolBId] } },
    });
    await prisma.$disconnect();

    if (origStorageRoot === undefined) {
      delete process.env['STORAGE_ROOT'];
    } else {
      process.env['STORAGE_ROOT'] = origStorageRoot;
    }
    await rm(tempStorageDir, { recursive: true, force: true });
  });

  it('isolates RoomKit room names, tokens, and meeting files across schools sharing the same slug', async () => {
    roomkitCalls.length = 0;

    await runWithSchoolId(schoolAId, () =>
      meetings.admin(
        {
          action: 'create',
          slug: sharedSlug,
          title: 'ریاضی مدرسه الف',
          passcode: '1234',
          audience: 'staff',
          staffIds: [adminAId],
        },
        adminA,
      ),
    );
    await runWithSchoolId(schoolBId, () =>
      meetings.admin(
        {
          action: 'create',
          slug: sharedSlug,
          title: 'ریاضی مدرسه ب',
          passcode: '5678',
          audience: 'staff',
          staffIds: [adminBId],
        },
        adminB,
      ),
    );

    const expectedRoomA = roomkitRoomName(sharedSlug, schoolAId);
    const expectedRoomB = roomkitRoomName(sharedSlug, schoolBId);
    expect(expectedRoomA).not.toBe(expectedRoomB);

    const createBodies = roomkitCalls
      .filter((c) => c.method === 'POST' && c.path === '/api/v1/rooms')
      .map((c) => (c.body as { slug: string }).slug);
    expect(createBodies).toEqual([expectedRoomA, expectedRoomB]);

    const joinA = await runWithSchoolId(schoolAId, () =>
      meetings.join({ slug: sharedSlug }, adminA, '127.0.0.1'),
    );
    const joinB = await runWithSchoolId(schoolBId, () =>
      meetings.join({ slug: sharedSlug }, adminB, '127.0.0.1'),
    );
    expect(joinA.token).toBe(`tok-/api/v1/rooms/${expectedRoomA}/tokens`);
    expect(joinB.token).toBe(`tok-/api/v1/rooms/${expectedRoomB}/tokens`);

    // School A uploads a file to the shared slug
    const uploadedA = await runWithSchoolId(schoolAId, () =>
      meetings.addFile(
        sharedSlug,
        {
          originalname: 'lesson.pdf',
          mimetype: 'application/pdf',
          size: 9,
          buffer: Buffer.from('%PDF-1.4\n'),
        },
        true,
        adminA,
      ),
    );

    // Stored path in DB must be namespaced under schools/<schoolAId>/...
    const fileRowA = await runWithSchoolId(schoolAId, () =>
      data.findOne('meeting_files', [
        { column: 'id', operator: 'eq', value: uploadedA.id },
      ]),
    );
    expect(String(fileRowA?.path)).toMatch(
      new RegExp(`^schools/${schoolAId}/`),
    );

    // School B cannot list or fetch School A's file
    const filesB = await runWithSchoolId(schoolBId, () =>
      meetings.files(sharedSlug, '', adminB),
    );
    expect(filesB).toEqual([]);
    await expect(
      runWithSchoolId(schoolBId, () =>
        meetings.fileContent(uploadedA.id, '', adminB),
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('isolates unauthenticated RoomKit webhook events by schoolId and drops ambiguous legacy rooms', async () => {
    const roomA = roomkitRoomName(sharedSlug, schoolAId);
    const recordingId = `rec-${tag}`;
    const eventAt = new Date().toISOString();

    // Called WITHOUT runWithSchoolId — mimics POST /api/roomkit/events webhook
    await roomkitEvents.apply({
      event: 'recording_ready',
      room: roomA,
      at: eventAt,
      recording: {
        id: recordingId,
        url: 'https://cdn.test/rec.mp4',
        durationSeconds: 120,
      },
    });

    const recsA = await runWithSchoolId(schoolAId, () =>
      meetings.recordings(adminA),
    );
    const recsB = await runWithSchoolId(schoolBId, () =>
      meetings.recordings(adminB),
    );
    expect(recsA.map((r) => r.title)).toContain('ریاضی مدرسه الف');
    expect(recsB).toEqual([]);

    // participant_left for School A closes ONLY School A's session, NOT School B's
    await roomkitEvents.apply({
      event: 'participant_left',
      room: roomA,
      at: eventAt,
      identity: `u-${adminAId}`,
    });

    const sessionsA = await runWithSchoolId(schoolAId, () =>
      data.findMany('meeting_sessions', [
        { column: 'meeting_slug', operator: 'eq', value: sharedSlug },
      ]),
    );
    const sessionsB = await runWithSchoolId(schoolBId, () =>
      data.findMany('meeting_sessions', [
        { column: 'meeting_slug', operator: 'eq', value: sharedSlug },
      ]),
    );
    expect(sessionsA.every((s) => Boolean(s.left_at))).toBe(true);
    expect(sessionsB.some((s) => s.left_at === null)).toBe(true);

    // Ambiguous unprefixed legacy room name (exists in both A and B) must be dropped
    await roomkitEvents.apply({
      event: 'room_finished',
      room: sharedSlug,
      at: eventAt,
    });
    const sessionsBAfterAmbiguous = await runWithSchoolId(schoolBId, () =>
      data.findMany('meeting_sessions', [
        { column: 'meeting_slug', operator: 'eq', value: sharedSlug },
      ]),
    );
    expect(sessionsBAfterAmbiguous.some((s) => s.left_at === null)).toBe(true);
  });

  it('runs school-scoped JobsService jobs per tenant with JobRun.schoolId and isolates failures', async () => {
    const jobName = `p2c.${tag}.tenant-sweep`;
    const seenBySchool = new Map<string, string[]>();

    jobs.register({
      name: jobName,
      cron: '0 0 4 * * *',
      scope: 'school',
      description: 'Phase 2C live tenant job',
      handler: async (schoolId) => {
        if (!schoolId) throw new Error('missing schoolId');
        const rows = await data.findMany('meetings', []);
        seenBySchool.set(
          schoolId,
          rows.map((r) => String(r.title)),
        );
        if (schoolId === schoolAId) {
          throw new Error('simulated-school-a-error');
        }
        return `checked ${rows.length} meetings`;
      },
    });

    const results = await jobs.run(jobName, adminAId);
    expect(Array.isArray(results)).toBe(true);

    // School A saw ONLY School A's meeting; School B saw ONLY School B's meeting
    expect(seenBySchool.get(schoolAId)).toEqual(['ریاضی مدرسه الف']);
    expect(seenBySchool.get(schoolBId)).toEqual(['ریاضی مدرسه ب']);

    // JobRun rows were persisted with distinct schoolId values; A's failure did not stop B
    const runsA = await jobs.runs(jobName, schoolAId);
    const runsB = await jobs.runs(jobName, schoolBId);
    expect(runsA).toHaveLength(1);
    expect(runsA[0].schoolId).toBe(schoolAId);
    expect(runsA[0].status).toBe(JobRunStatus.FAILED);
    expect(runsA[0].error).toBe('simulated-school-a-error');

    expect(runsB).toHaveLength(1);
    expect(runsB[0].schoolId).toBe(schoolBId);
    expect(runsB[0].status).toBe(JobRunStatus.SUCCEEDED);
    expect(runsB[0].detail).toBe('checked 1 meetings');
  });

  it('blocks crafted s-<otherSchoolId>-- slugs on create/update and always prefixes roomkitRoomName', async () => {
    const forgedSlug = `s-${schoolBId}--demo-math-room`;

    // Even if passed directly, roomkitRoomName NEVER skips prefixing with the active schoolId
    expect(roomkitRoomName(forgedSlug, schoolAId)).toBe(
      `s-${schoolAId}--${forgedSlug}`,
    );

    // Create with forged slug is rejected
    await expect(
      runWithSchoolId(schoolAId, () =>
        meetings.admin(
          {
            action: 'create',
            slug: forgedSlug,
            title: 'اتاق جعلی',
            passcode: '1234',
            audience: 'staff',
            staffIds: [adminAId],
          },
          adminA,
        ),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Update to forged slug is also rejected
    const existingA = await runWithSchoolId(schoolAId, () =>
      data.findOne('meetings', [
        { column: 'slug', operator: 'eq', value: sharedSlug },
      ]),
    );
    expect(existingA).toBeTruthy();
    await expect(
      runWithSchoolId(schoolAId, () =>
        meetings.admin(
          {
            action: 'update',
            id: String(existingA?.id),
            slug: forgedSlug,
            title: 'اتاق جعلی',
            passcode: '1234',
            audience: 'staff',
            staffIds: [adminAId],
          },
          adminA,
        ),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('restricts meetings admin usage action to SUPER_ADMIN only', async () => {
    await expect(
      runWithSchoolId(schoolAId, () =>
        meetings.admin({ action: 'usage' }, adminA),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const superAdmin: AuthenticatedUser = {
      ...adminA,
      role: Role.SUPER_ADMIN,
    };
    const usage = await runWithSchoolId(schoolAId, () =>
      meetings.admin({ action: 'usage' }, superAdmin),
    );
    expect(usage).toEqual({ ok: true });
  });

  it('evaluates attendance.morning-roll-up per school cutoff and runs once per day per school', async () => {
    await runWithSchoolId(schoolAId, async () => {
      await attendance.updateSettings({
        monthlyAbsenceThreshold: 3,
        morningCutoffMinute: 450, // 07:30 Tehran
      });
      await prisma.schoolPeriod.create({
        data: {
          name: 'ورود صبحگاهی الف',
          sortOrder: 1,
          startMinute: 420,
          endMinute: 450,
          kind: PeriodKind.ENTRY,
          isActive: true,
        },
      });
    });
    await runWithSchoolId(schoolBId, async () => {
      await attendance.updateSettings({
        monthlyAbsenceThreshold: 3,
        morningCutoffMinute: 510, // 08:30 Tehran
      });
      await prisma.schoolPeriod.create({
        data: {
          name: 'ورود صبحگاهی ب',
          sortOrder: 1,
          startMinute: 450,
          endMinute: 510,
          kind: PeriodKind.ENTRY,
          isActive: true,
        },
      });
    });

    // 07:45 Asia/Tehran = 04:15 UTC: School A runs, School B waits for 08:30
    const at0745 = new Date('2026-12-07T04:15:00.000Z');
    const a1 = await runWithSchoolId(schoolAId, () =>
      attendance.morningRollUpTick(at0745),
    );
    const b1 = await runWithSchoolId(schoolBId, () =>
      attendance.morningRollUpTick(at0745),
    );
    expect(a1).toContain('ورود صبحگاهی الف');
    expect(b1).toContain('08:30');

    // 08:00 Asia/Tehran = 04:30 UTC: School A already ran today, School B still waits
    const at0800 = new Date('2026-12-07T04:30:00.000Z');
    const a2 = await runWithSchoolId(schoolAId, () =>
      attendance.morningRollUpTick(at0800),
    );
    const b2 = await runWithSchoolId(schoolBId, () =>
      attendance.morningRollUpTick(at0800),
    );
    expect(a2).toContain('قبلاً اجرا شده');
    expect(b2).toContain('08:30');

    // 08:35 Asia/Tehran = 05:05 UTC: School A still skipped, School B runs once
    const at0835 = new Date('2026-12-07T05:05:00.000Z');
    const a3 = await runWithSchoolId(schoolAId, () =>
      attendance.morningRollUpTick(at0835),
    );
    const b3 = await runWithSchoolId(schoolBId, () =>
      attendance.morningRollUpTick(at0835),
    );
    expect(a3).toContain('قبلاً اجرا شده');
    expect(b3).toContain('ورود صبحگاهی ب');

    // 08:40 Asia/Tehran = 05:10 UTC: Both schools already ran today
    const at0840 = new Date('2026-12-07T05:10:00.000Z');
    const b4 = await runWithSchoolId(schoolBId, () =>
      attendance.morningRollUpTick(at0840),
    );
    expect(b4).toContain('قبلاً اجرا شده');
  });

  it('blocks public form inserts on isDemo schools (explicit and fallback) while allowing non-demo schools', async () => {
    const demoSchoolId = randomUUID();
    await prisma.school.create({
      data: {
        id: demoSchoolId,
        code: `p2c-demo-${tag}`,
        name: `مدرسه نمونه ${tag}`,
        subdomain: `p2c-demo-${tag}`,
        isDemo: true,
        published: true,
      },
    });

    try {
      for (const table of [
        'student_preregistrations',
        'teacher_applications',
        'newsletter_subscribers',
      ]) {
        await expect(
          runWithSchoolId(demoSchoolId, () =>
            data.execute({
              table,
              operation: 'insert',
              values: { email: `p2c-${tag}@test.local`, full_name: 'تست دمو' },
            }),
          ),
        ).rejects.toThrow('این سایت نمونه است');

        const stored = await runWithSchoolId(demoSchoolId, () =>
          data.findMany(table, []),
        );
        expect(stored).toEqual([]);
      }

      // No-subdomain fallback (resolves to default isDemo school when present in DB)
      const defaultSchool = await prisma.school.findFirst({
        orderBy: [{ isDemo: 'desc' }, { createdAt: 'asc' }],
        select: { isDemo: true },
      });
      if (defaultSchool?.isDemo) {
        await expect(
          data.execute({
            table: 'newsletter_subscribers',
            operation: 'insert',
            values: { email: `fallback-${tag}@test.local` },
          }),
        ).rejects.toBeInstanceOf(ForbiddenException);
      }

      // Non-demo school (schoolAId) still accepts public form inserts
      const allowed = await runWithSchoolId(schoolAId, () =>
        data.execute({
          table: 'newsletter_subscribers',
          operation: 'insert',
          values: { email: `ok-${tag}@test.local` },
        }),
      );
      expect(allowed.error).toBeNull();
    } finally {
      await prisma.appRecord.deleteMany({
        where: { schoolId: demoSchoolId },
      });
      await prisma.school.delete({ where: { id: demoSchoolId } });
    }
  });
});
