import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Role } from '../../generated/prisma/enums';
import type { AttendanceService } from '../attendance/attendance.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { DataFilter, DataService } from '../data/data.service';
import { MeetingsService } from '../meetings/meetings.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { StorageService } from '../storage/storage.service';
import { getCurrentSchoolId, runWithSchoolId } from '../tenant/tenant-context';
import { RoomkitEventsController } from './roomkit-events.controller';
import { RoomkitEventsService } from './roomkit-events.service';
import { roomkitRoomName } from './roomkit-room';

type Row = Record<string, unknown>;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * Full local E2E test for the RoomKit online classroom pipeline:
 * create room -> teacher & student join -> recording start/stop ->
 * HMAC-signed webhook events (participant_left, recording_ready) ->
 * strict multi-tenant isolation across two schools sharing the same slug.
 */
describe('RoomKit full flow E2E (local mock RoomKit HTTP server)', () => {
  let server: Server;
  let baseUrl: string;
  const apiKey = 'rk_live_local.testsecret';
  const webhookSecret = 'whsec_test_local_secret';
  const recordedHttpCalls: { method: string; url: string; body: unknown }[] =
    [];

  const schoolAId = '11111111-1111-4111-8111-111111111111';
  const schoolBId = '22222222-2222-4222-8222-222222222222';
  const classAId = '33333333-3333-4333-8333-333333333331';

  const adminA: AuthenticatedUser = {
    id: 'aaaa0000-0000-4000-8000-000000000001',
    email: 'admin-a@test.local',
    username: 'admin-a',
    fullName: 'مدیر مدرسه الف',
    role: Role.ADMIN,
    permissions: ['manage_meetings'],
    schoolId: schoolAId,
  };
  const teacherA: AuthenticatedUser = {
    id: 'aaaa0000-0000-4000-8000-000000000002',
    email: 'teacher-a@test.local',
    username: 'teacher-a',
    fullName: 'معلم مدرسه الف',
    role: Role.TEACHER,
    permissions: [],
    schoolId: schoolAId,
  };
  const studentA: AuthenticatedUser = {
    id: 'aaaa0000-0000-4000-8000-000000000003',
    email: 'student-a@test.local',
    username: 'student-a',
    fullName: 'دانش‌آموز مدرسه الف',
    role: Role.STUDENT,
    permissions: [],
    schoolId: schoolAId,
  };
  const adminB: AuthenticatedUser = {
    id: 'bbbb0000-0000-4000-8000-000000000001',
    email: 'admin-b@test.local',
    username: 'admin-b',
    fullName: 'مدیر مدرسه ب',
    role: Role.ADMIN,
    permissions: ['manage_meetings'],
    schoolId: schoolBId,
  };

  // Tenant-scoped in-memory store mirroring app_records(school_id, source_table, payload)
  const store: { schoolId: string; table: string; row: Row }[] = [];

  const matches = (row: Row, filters: DataFilter[]) =>
    filters.every((f) => {
      if (f.operator === 'eq') return row[f.column] === f.value;
      if (f.operator === 'in' && Array.isArray(f.value)) {
        return f.value.includes(row[f.column]);
      }
      return true;
    });

  const dataStub = {
    async findOne(table: string, filters: DataFilter[], schoolId?: string) {
      const sid = schoolId ?? getCurrentSchoolId();
      return (
        store.find(
          (e) =>
            e.table === table &&
            (!sid || e.schoolId === sid) &&
            matches(e.row, filters),
        )?.row ?? null
      );
    },
    async findMany(table: string, filters: DataFilter[], schoolId?: string) {
      const sid = schoolId ?? getCurrentSchoolId();
      return store
        .filter(
          (e) =>
            e.table === table &&
            (!sid || e.schoolId === sid) &&
            matches(e.row, filters),
        )
        .map((e) => e.row);
    },
    async insertOne(table: string, value: Row, schoolId?: string) {
      const sid = schoolId ?? getCurrentSchoolId();
      if (!sid) throw new Error('missing schoolId');
      const row = { id: randomUUID(), ...value };
      store.push({ schoolId: sid, table, row });
      return row;
    },
    async updateOne(table: string, id: string, value: Row, schoolId?: string) {
      const sid = schoolId ?? getCurrentSchoolId();
      const entry = store.find(
        (e) =>
          e.table === table &&
          (!sid || e.schoolId === sid) &&
          String(e.row.id) === id,
      );
      if (!entry) throw new Error('not found');
      entry.row = { ...entry.row, ...value };
      return entry.row;
    },
    async deleteOne(table: string, id: string, schoolId?: string) {
      const sid = schoolId ?? getCurrentSchoolId();
      const idx = store.findIndex(
        (e) =>
          e.table === table &&
          (!sid || e.schoolId === sid) &&
          String(e.row.id) === id,
      );
      if (idx >= 0) store.splice(idx, 1);
    },
  } as unknown as DataService;

  let meetings: MeetingsService;
  let eventsController: RoomkitEventsController;

  beforeAll(async () => {
    server = createServer(async (req, res) => {
      const raw = await readBody(req);
      const parsed = raw ? JSON.parse(raw) : undefined;
      recordedHttpCalls.push({
        method: req.method ?? 'GET',
        url: req.url ?? '/',
        body: parsed,
      });

      if (req.headers['x-api-key'] !== apiKey) {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ message: 'unauthorized' }));
        return;
      }

      if (req.method === 'POST' && req.url?.endsWith('/tokens')) {
        const body = parsed as { identity: string };
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            token: `jwt-${req.url}-${body.identity}`,
            serverUrl: 'wss://livekit.roomkit.test',
            identity: body.identity,
          }),
        );
        return;
      }

      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, id: 'rec-local-1' }));
    });

    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const config = new ConfigService({
      ROOMKIT_API_KEY: apiKey,
      ROOMKIT_BASE_URL: baseUrl,
      ROOMKIT_WEBHOOK_SECRET: webhookSecret,
    });

    meetings = new MeetingsService(
      dataStub,
      config,
      {} as PrismaService,
      {} as StorageService,
      {} as AttendanceService,
    );
    const eventsService = new RoomkitEventsService(dataStub);
    eventsController = new RoomkitEventsController(eventsService, config);

    // Seed studentA profile in classAId for School A
    store.push({
      schoolId: schoolAId,
      table: 'profiles',
      row: {
        id: studentA.id,
        role: 'student',
        class_id: classAId,
        full_name: studentA.fullName,
      },
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  function signWebhook(payload: object): Request {
    const raw = Buffer.from(JSON.stringify(payload), 'utf8');
    const sig = `sha256=${createHmac('sha256', webhookSecret).update(raw).digest('hex')}`;
    return {
      body: raw,
      header: (name: string) =>
        name.toLowerCase() === 'x-roomkit-signature' ? sig : undefined,
    } as unknown as Request;
  }

  it('executes create -> teacher/student join -> recording -> signed webhooks with strict A/B isolation', async () => {
    const sharedSlug = 'physics-101';
    const roomA = roomkitRoomName(sharedSlug, schoolAId);
    const roomB = roomkitRoomName(sharedSlug, schoolBId);

    // 1. Both School A and School B create a meeting with the SAME slug
    await runWithSchoolId(schoolAId, () =>
      meetings.admin(
        {
          action: 'create',
          slug: sharedSlug,
          title: 'فیزیک دهم الف',
          passcode: '1234',
          audience: 'classes',
          classIds: [classAId],
          teacherId: teacherA.id,
        },
        adminA,
      ),
    );
    await runWithSchoolId(schoolBId, () =>
      meetings.admin(
        {
          action: 'create',
          slug: sharedSlug,
          title: 'فیزیک دهم ب',
          passcode: '5678',
          audience: 'staff',
          staffIds: [adminB.id],
        },
        adminB,
      ),
    );

    expect(
      recordedHttpCalls
        .filter((c) => c.method === 'POST' && c.url === '/api/v1/rooms')
        .map((c) => (c.body as { slug: string }).slug),
    ).toEqual([roomA, roomB]);

    // 2. Teacher A (host), Student A (attendee), and Admin B (host) join
    const joinTeacherA = await runWithSchoolId(schoolAId, () =>
      meetings.join({ slug: sharedSlug }, teacherA, '127.0.0.1'),
    );
    const joinStudentA = await runWithSchoolId(schoolAId, () =>
      meetings.join({ slug: sharedSlug }, studentA, '127.0.0.1'),
    );
    const joinAdminB = await runWithSchoolId(schoolBId, () =>
      meetings.join({ slug: sharedSlug }, adminB, '127.0.0.1'),
    );

    expect(joinTeacherA.role).toBe('host');
    expect(joinTeacherA.token).toContain(`/api/v1/rooms/${roomA}/tokens`);
    expect(joinStudentA.role).toBe('attendee');
    expect(joinStudentA.token).toContain(`/api/v1/rooms/${roomA}/tokens`);
    expect(joinAdminB.role).toBe('host');
    expect(joinAdminB.token).toContain(`/api/v1/rooms/${roomB}/tokens`);

    // 3. Teacher A starts and stops recording on School A's RoomKit room
    await runWithSchoolId(schoolAId, () =>
      meetings.recording(sharedSlug, 'start', teacherA),
    );
    await runWithSchoolId(schoolAId, () =>
      meetings.recording(sharedSlug, 'stop', teacherA),
    );
    expect(
      recordedHttpCalls.some(
        (c) =>
          c.method === 'POST' && c.url === `/api/v1/rooms/${roomA}/recordings`,
      ),
    ).toBe(true);
    expect(
      recordedHttpCalls.some(
        (c) =>
          c.method === 'POST' &&
          c.url === `/api/v1/rooms/${roomA}/recordings/stop`,
      ),
    ).toBe(true);

    // 4. Signed webhook: participant_left closes Student A's stay ONLY (not School B)
    const nowIso = new Date().toISOString();
    await eventsController.handle(
      signWebhook({
        event: 'participant_left',
        room: roomA,
        at: nowIso,
        identity: `u-${studentA.id}`,
      }),
    );

    const sessionsA = await runWithSchoolId(schoolAId, () =>
      dataStub.findMany('meeting_sessions', [
        { column: 'meeting_slug', operator: 'eq', value: sharedSlug },
      ]),
    );
    const sessionsB = await runWithSchoolId(schoolBId, () =>
      dataStub.findMany('meeting_sessions', [
        { column: 'meeting_slug', operator: 'eq', value: sharedSlug },
      ]),
    );
    expect(
      sessionsA.find((s) => s.identity === `u-${studentA.id}`)?.left_at,
    ).toBeTruthy();
    expect(sessionsB.every((s) => s.left_at === null)).toBe(true);

    // 5. Signed webhook: recording_ready saves to School A ONLY (School B sees [])
    await eventsController.handle(
      signWebhook({
        event: 'recording_ready',
        room: roomA,
        at: nowIso,
        recording: {
          id: 'rec-local-1',
          url: 'https://cdn.roomkit.test/rec-local-1.mp4',
          durationSeconds: 320,
        },
      }),
    );

    const recsA = await runWithSchoolId(schoolAId, () =>
      meetings.recordings(adminA),
    );
    const recsB = await runWithSchoolId(schoolBId, () =>
      meetings.recordings(adminB),
    );
    expect(recsA).toHaveLength(1);
    expect(recsA[0].title).toBe('فیزیک دهم الف');
    expect(recsB).toEqual([]);

    // 6. Forged webhook signature is rejected
    const badReq = {
      body: Buffer.from(
        JSON.stringify({ event: 'room_finished', room: roomA, at: nowIso }),
      ),
      header: () => 'sha256=deadbeef',
    } as unknown as Request;
    await expect(eventsController.handle(badReq)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
