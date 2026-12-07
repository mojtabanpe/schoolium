import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { PrismaService } from '../prisma/prisma.service';
import { DataService } from './data.service';
import type { DataQuery } from './data.types';

/**
 * `/data/query` is one door to every app-record table, so the rules in front of it are
 * the access control for half the dashboard. Each case here is a person and a table.
 */
const as = (
  role: Role,
  permissions: string[] = [],
  id = `${role.toLowerCase()}-1`,
) => ({ id, role, permissions }) as unknown as AuthenticatedUser;

const superAdmin = as(Role.SUPER_ADMIN);
const teacher = as(Role.TEACHER, [
  'manage_grades',
  'manage_attendance',
  'manage_messages',
]);
const student = as(Role.STUDENT, ['manage_messages', 'view_own_academic']);
const parent = as(Role.PARENT, ['manage_messages', 'view_child_academic']);
const announcer = as(Role.ADMIN, ['manage_announcements']);

describe('DataService access rules', () => {
  let service: DataService;
  let grades: { sourceId: string; payload: Record<string, unknown> }[];
  let prisma: { appRecord: Record<string, jest.Mock> } & Record<
    string,
    unknown
  >;

  beforeEach(() => {
    grades = [];
    prisma = {
      appRecord: {
        findMany: jest
          .fn()
          .mockImplementation(({ where }: { where: { sourceTable: string } }) =>
            Promise.resolve(
              where.sourceTable === 'public.grades' ? grades : [],
            ),
          ),
        create: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
        upsert: jest.fn().mockResolvedValue({}),
        findUnique: jest
          .fn()
          .mockImplementation(
            ({
              where,
            }: {
              where: {
                schoolId_sourceTable_sourceId?: { sourceId: string };
                sourceTable_sourceId?: { sourceId: string };
              };
            }) => {
              const id =
                where.schoolId_sourceTable_sourceId?.sourceId ??
                where.sourceTable_sourceId?.sourceId;
              return Promise.resolve(
                grades.find((row) => row.sourceId === id) ?? null,
              );
            },
          ),
        findFirst: jest
          .fn()
          .mockImplementation(({ where }: { where: { sourceId?: string } }) =>
            Promise.resolve(
              grades.find((row) => row.sourceId === where.sourceId) ?? null,
            ),
          ),
        deleteMany: jest.fn().mockResolvedValue({}),
      },
      // the teacher teaches maths in 10-A, and nothing else
      classSubject: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ classId: '10a', subjectId: 'math' }]),
      },
      user: { findMany: jest.fn().mockResolvedValue([]) },
      permission: { findUnique: jest.fn().mockResolvedValue(null) },
      userPermission: { upsert: jest.fn() },
    };
    service = new DataService(prisma as unknown as PrismaService);
  });

  const select = (
    table: string,
    filters: DataQuery['filters'] = [],
  ): DataQuery => ({ table, operation: 'select', filters });
  const insert = (table: string): DataQuery => ({
    table,
    operation: 'insert',
    values: { title: 'x' },
  });
  const allowed = (query: DataQuery, user?: AuthenticatedUser) =>
    expect(service.execute(query, user)).resolves.toBeDefined();
  const refused = (query: DataQuery, user?: AuthenticatedUser) =>
    expect(service.execute(query, user)).rejects.toBeInstanceOf(
      ForbiddenException,
    );

  it('refuses any table that is not on the list', async () => {
    await expect(
      service.execute(select('users'), superAdmin),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lets a visitor read the public site and send its forms — nothing more', async () => {
    await allowed(select('articles'));
    await allowed(select('site_settings'));
    await allowed(insert('student_preregistrations'));
    await allowed(insert('teacher_applications'));
    await refused(select('student_preregistrations'));
    await refused(insert('articles'));
    await refused(select('grades'));
  });

  it('keeps grades, classes and parent links away from families', async () => {
    for (const family of [student, parent]) {
      await refused(select('grades'), family);
      await refused(select('classes'), family);
      await refused(select('subjects'), family);
      await refused(select('parent_students'), family);
      await refused(select('meetings'), family);
    }
  });

  it('lets a family read only messages and notices addressed to or from them', async () => {
    await refused(select('messages'), student);
    await allowed(
      select('messages', [
        { column: 'receiver_id', operator: 'eq', value: student.id },
      ]),
      student,
    );
    await refused(
      select('messages', [
        { column: 'receiver_id', operator: 'eq', value: 'someone-else' },
      ]),
      student,
    );
    await allowed(
      select('notifications', [
        { column: 'user_id', operator: 'eq', value: parent.id },
      ]),
      parent,
    );
  });

  it('gives staff the reference tables every form needs', async () => {
    for (const table of [
      'profiles',
      'classes',
      'subjects',
      'schedules',
      'parent_students',
    ]) {
      await allowed(select(table), teacher);
    }
  });

  it('writes only where the permission covers the table', async () => {
    await allowed(
      {
        table: 'grades',
        operation: 'insert',
        values: { class_id: '10a', subject_id: 'math', score: 18 },
      },
      teacher,
    );
    await refused(insert('announcements'), teacher);
    await allowed(insert('announcements'), announcer);
    await refused(insert('grades'), announcer);
    await refused(insert('grades'), student);
  });

  it('lets only the super admin change who may do what', async () => {
    await refused(
      {
        table: 'admin_permissions',
        operation: 'insert',
        values: { user_id: 'x', permission: 'manage_finance' },
      },
      announcer,
    );
    await allowed(
      {
        table: 'admin_permissions',
        operation: 'insert',
        values: { user_id: 'x', permission: 'manage_finance' },
      },
      superAdmin,
    );
    // everyone may look up their own grants at sign-in, and only their own
    await allowed(
      select('admin_permissions', [
        { column: 'user_id', operator: 'eq', value: teacher.id },
      ]),
      teacher,
    );
    await refused(
      select('admin_permissions', [
        { column: 'user_id', operator: 'eq', value: 'someone-else' },
      ]),
      teacher,
    );
  });

  describe('a teacher and the gradebook (P10-5)', () => {
    const grade = (id: string, classId: string, subjectId: string) => ({
      sourceId: id,
      payload: {
        id,
        student_id: 's1',
        class_id: classId,
        subject_id: subjectId,
        score: 15,
      },
    });

    beforeEach(() => {
      // one student, three marks: the teacher's own, a colleague's, another class's
      grades = [
        grade('g1', '10a', 'math'),
        grade('g2', '10a', 'physics'),
        grade('g3', '10b', 'math'),
      ];
    });

    it('sees only the marks of the subjects they teach in each class', async () => {
      const result = await service.execute(
        select('grades', [
          { column: 'student_id', operator: 'eq', value: 's1' },
        ]),
        teacher,
      );
      expect((result.data as { id: string }[]).map((row) => row.id)).toEqual([
        'g1',
      ]);
    });

    it("cannot write a mark for a colleague's subject or move one there", async () => {
      await refused(
        {
          table: 'grades',
          operation: 'insert',
          values: { class_id: '10a', subject_id: 'physics', score: 20 },
        },
        teacher,
      );
      await refused(
        {
          table: 'grades',
          operation: 'update',
          values: { subject_id: 'physics' },
          filters: [{ column: 'id', operator: 'eq', value: 'g1' }],
        },
        teacher,
      );
    });

    it("cannot change or delete a colleague's mark, even by naming it", async () => {
      const updated = await service.execute(
        {
          table: 'grades',
          operation: 'update',
          values: { score: 0 },
          filters: [{ column: 'id', operator: 'eq', value: 'g2' }],
        },
        teacher,
      );
      expect(updated.data).toEqual([]);
      const removed = await service.execute(
        {
          table: 'grades',
          operation: 'delete',
          filters: [{ column: 'id', operator: 'eq', value: 'g3' }],
        },
        teacher,
      );
      expect(removed.data).toEqual([]);
    });

    it("saves a whole class's marks at once, or none of them when one is out of reach", async () => {
      await refused(
        {
          table: 'grades',
          operation: 'upsert',
          values: [
            { id: 'g1', score: 19 },
            {
              class_id: '10a',
              subject_id: 'physics',
              student_id: 's2',
              score: 12,
            },
          ],
        },
        teacher,
      );
      expect(prisma.appRecord['upsert']).not.toHaveBeenCalled();

      const saved = await service.execute(
        {
          table: 'grades',
          operation: 'upsert',
          values: [
            { id: 'g1', score: 19 },
            {
              class_id: '10a',
              subject_id: 'math',
              student_id: 's2',
              score: 12,
            },
          ],
        },
        teacher,
      );
      const rows = saved.data as Record<string, unknown>[];
      expect(rows[0]).toMatchObject({
        id: 'g1',
        class_id: '10a',
        subject_id: 'math',
        score: 19,
      });
      // a new mark gets an id, as an insert would have given it, so it can be edited later
      expect(rows[1]).toMatchObject({
        id: expect.any(String),
        created_at: expect.any(String),
        student_id: 's2',
      });
      expect(
        prisma.appRecord['upsert'].mock.calls[1][0].where
          .schoolId_sourceTable_sourceId.sourceId,
      ).toBe(rows[1]['id']);
    });

    it('leaves an administrator the whole gradebook', async () => {
      const admin = as(Role.ADMIN, ['manage_grades']);
      const result = await service.execute(select('grades'), admin);
      expect(result.data).toHaveLength(3);
    });

    it('lets school staff (STAFF) read all grades across classes', async () => {
      const staff = as(Role.STAFF, ['manage_attendance']);
      const result = await service.execute(select('grades'), staff);
      expect(result.data).toHaveLength(3);
    });
  });

  describe('PostgreSQL filter pushdown', () => {
    it('pushes primary key id filters into appRecord.findMany sourceId', async () => {
      await service.findOne('meeting_sessions', [
        { column: 'id', operator: 'eq', value: 'sess-1' },
      ]);
      expect(prisma.appRecord['findMany']).toHaveBeenCalledWith({
        where: { sourceTable: 'public.meeting_sessions', sourceId: 'sess-1' },
      });

      await service.findMany('meetings', [
        { column: 'id', operator: 'in', value: ['m1', 'm2'] },
      ]);
      expect(prisma.appRecord['findMany']).toHaveBeenCalledWith({
        where: {
          sourceTable: 'public.meetings',
          sourceId: { in: ['m1', 'm2'] },
        },
      });
    });

    it('short-circuits empty in filters without querying the database', async () => {
      const rows = await service.findMany('meeting_messages', [
        { column: 'meeting_id', operator: 'in', value: [] },
      ]);
      expect(rows).toEqual([]);
      expect(prisma.appRecord['findMany']).not.toHaveBeenCalled();
    });

    it('pushes JSONB filters into $queryRaw when available', async () => {
      const queryRaw = jest
        .fn()
        .mockResolvedValue([
          { payload: { id: 'msg-1', meeting_id: 'm-1', body: 'hello' } },
        ]);
      prisma['$queryRaw'] = queryRaw;

      const rows = await service.findMany('meeting_messages', [
        { column: 'meeting_id', operator: 'eq', value: 'm-1' },
      ]);
      expect(rows).toEqual([{ id: 'msg-1', meeting_id: 'm-1', body: 'hello' }]);
      expect(queryRaw).toHaveBeenCalledTimes(1);
      expect(prisma.appRecord['findMany']).not.toHaveBeenCalled();
    });

    it('pushes profiles filters into prisma.user.findMany where clause', async () => {
      await service.findMany('profiles', [
        { column: 'role', operator: 'eq', value: 'student' },
        { column: 'class_id', operator: 'eq', value: '10a' },
        { column: 'is_active', operator: 'eq', value: true },
      ]);
      expect(
        (prisma['user'] as { findMany: jest.Mock }).findMany,
      ).toHaveBeenCalledWith({
        where: {
          AND: [{ role: Role.STUDENT }, { classId: '10a' }, { isActive: true }],
        },
      });
    });

    it('loads only referenced ids in attachRelations instead of full tables', async () => {
      const findMany = prisma.appRecord['findMany'];
      findMany.mockImplementation(
        ({ where }: { where: { sourceTable: string } }) => {
          if (where.sourceTable === 'public.grades') {
            return Promise.resolve([
              {
                sourceId: 'g1',
                payload: { id: 'g1', student_id: 'stu-1', score: 19 },
              },
            ]);
          }
          return Promise.resolve([]);
        },
      );
      const userFindMany = (prisma['user'] as { findMany: jest.Mock }).findMany;
      userFindMany.mockResolvedValue([
        {
          id: 'stu-1',
          email: 's@g.ir',
          username: 's1',
          fullName: 'Student One',
          phone: null,
          avatarUrl: null,
          classId: '10a',
          role: Role.STUDENT,
          isActive: true,
          createdAt: new Date('2026-01-01T00:00:00Z'),
          updatedAt: new Date('2026-01-01T00:00:00Z'),
        },
      ]);

      const result = await service.execute(
        {
          table: 'grades',
          operation: 'select',
          select: 'id,profiles!grades_student_id_fkey(id,full_name)',
        },
        superAdmin,
      );
      expect(userFindMany).toHaveBeenCalledWith({
        where: { AND: [{ id: { in: ['stu-1'] } }] },
      });
      expect(result.data).toEqual([
        { id: 'g1', profiles: { id: 'stu-1', full_name: 'Student One' } },
      ]);
    });
  });

  describe('multi-tenant A/B isolation (Phase 2A)', () => {
    const SCHOOL_A = '11111111-1111-4111-8111-111111111111';
    const SCHOOL_B = '22222222-2222-4222-8222-222222222222';
    const adminA = {
      ...as(Role.ADMIN, ['manage_announcements', 'manage_grades']),
      schoolId: SCHOOL_A,
    } as AuthenticatedUser;

    it('scopes appRecord reads, inserts, updates, deletes and profiles strictly to the resolved schoolId', async () => {
      const store: {
        schoolId: string;
        sourceTable: string;
        sourceId: string;
        payload: Record<string, unknown>;
      }[] = [
        {
          schoolId: SCHOOL_A,
          sourceTable: 'public.announcements',
          sourceId: 'a1',
          payload: { id: 'a1', title: 'A only' },
        },
        {
          schoolId: SCHOOL_B,
          sourceTable: 'public.announcements',
          sourceId: 'b1',
          payload: { id: 'b1', title: 'B secret' },
        },
      ];
      prisma.appRecord['findMany'].mockImplementation(
        ({ where }: { where: { schoolId?: string; sourceTable: string } }) =>
          Promise.resolve(
            store.filter(
              (r) =>
                r.sourceTable === where.sourceTable &&
                (!where.schoolId || r.schoolId === where.schoolId),
            ),
          ),
      );

      const resA = await service.execute(
        select('announcements'),
        adminA,
        SCHOOL_A,
      );
      expect(resA.data).toEqual([{ id: 'a1', title: 'A only' }]);

      await service.execute(
        {
          table: 'announcements',
          operation: 'delete',
          filters: [{ column: 'id', operator: 'eq', value: 'b1' }],
        },
        adminA,
        SCHOOL_A,
      );
      expect(prisma.appRecord['deleteMany']).toHaveBeenCalledWith({
        where: {
          schoolId: SCHOOL_A,
          sourceTable: 'public.announcements',
          sourceId: { in: [] },
        },
      });

      await service.execute(select('profiles'), adminA, SCHOOL_A);
      expect(
        (prisma['user'] as { findMany: jest.Mock }).findMany,
      ).toHaveBeenCalledWith({
        where: { AND: [{ memberships: { some: { schoolId: SCHOOL_A } } }] },
      });
    });

    it('isolates public site reads between School A and School B by host schoolId', async () => {
      const store = [
        {
          schoolId: SCHOOL_A,
          sourceTable: 'public.articles',
          sourceId: 'art-a',
          payload: { id: 'art-a', title: 'خبر الف' },
        },
        {
          schoolId: SCHOOL_B,
          sourceTable: 'public.articles',
          sourceId: 'art-b',
          payload: { id: 'art-b', title: 'خبر ب' },
        },
      ];
      prisma.appRecord['findMany'].mockImplementation(
        ({ where }: { where: { schoolId?: string; sourceTable: string } }) =>
          Promise.resolve(
            store.filter(
              (r) =>
                r.sourceTable === where.sourceTable &&
                r.schoolId === where.schoolId,
            ),
          ),
      );

      expect(
        (await service.execute(select('articles'), undefined, SCHOOL_A)).data,
      ).toEqual([{ id: 'art-a', title: 'خبر الف' }]);
      expect(
        (await service.execute(select('articles'), undefined, SCHOOL_B)).data,
      ).toEqual([{ id: 'art-b', title: 'خبر ب' }]);
    });
  });
});
