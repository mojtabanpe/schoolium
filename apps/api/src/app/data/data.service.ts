import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client';
import { Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { getCurrentSchoolId } from '../tenant/tenant-context';
import { TenantService } from '../tenant/tenant.service';
import { teachingKey, teachingPairs } from '../academics/teaching-scope';
import type { DataFilter, DataQuery, DataResult } from './data.types';

/**
 * `class_subjects` is deliberately **not** here any more (P9-9). A class's curriculum
 * is now the `class_subjects` Prisma table, written through `PUT /academics/curriculum`
 * — the imported `app_records` rows were copied into it by that migration and are kept
 * only as import history, so leaving them writable here would be a second truth about
 * who teaches what.
 */
const TABLES = new Set([
  'admin_permissions',
  'announcements',
  'articles',
  'assignment_submissions',
  'assignments',
  'attendance',
  'classes',
  'facilities',
  'grades',
  'meeting_files',
  'meeting_messages',
  'meeting_recordings',
  'meeting_sessions',
  'meetings',
  'messages',
  'newsletter_subscribers',
  'monthly_grades',
  'notifications',
  'parent_students',
  'profiles',
  'schedules',
  'site_honors',
  'site_occasions',
  'site_promos',
  'site_settings',
  'site_slides',
  'site_staff',
  'student_preregistrations',
  'study_fields',
  'subjects',
  'teacher_applications',
]);

const PUBLIC_READ = new Set([
  'announcements',
  'articles',
  'facilities',
  'site_honors',
  'site_occasions',
  'site_promos',
  'site_settings',
  'site_slides',
  'site_staff',
  'study_fields',
]);
const PUBLIC_INSERT = new Set([
  'newsletter_subscribers',
  'student_preregistrations',
  'teacher_applications',
]);

/**
 * Reference data every dashboard screen needs to render a dropdown, whatever
 * the operator happens to manage — a meeting form needs the teacher list even
 * when its owner has no `manage_students`. Readable by any staff account,
 * writable only through `WRITE_PERMISSION` as before.
 */
const STAFF_READ = new Set([
  'profiles',
  'classes',
  'subjects',
  'schedules',
  'parent_students',
]);

/**
 * Tables a non-staff account may read, but only its own rows in.
 *
 * These exist because `manage_messages` does double duty: it is granted to
 * STUDENT and PARENT at the role level to mean "you may use messaging", while
 * `WRITE_PERMISSION` reads it as "you may administer messages". Without this,
 * holding it lets a student list the whole school's private correspondence.
 * The listed columns are the ones that tie a row to a person; a read has to
 * pin at least one of them to the caller.
 */
const OWN_ROW_COLUMNS: Record<string, string[]> = {
  messages: ['sender_id', 'receiver_id'],
  notifications: ['user_id'],
};

const WRITE_PERMISSION: Record<string, string> = {
  profiles: 'manage_students',
  classes: 'manage_classes',
  schedules: 'manage_classes',
  subjects: 'manage_classes',
  grades: 'manage_grades',
  monthly_grades: 'manage_grades',
  attendance: 'manage_attendance',
  assignments: 'manage_assignments',
  assignment_submissions: 'manage_assignments',
  announcements: 'manage_announcements',
  messages: 'manage_messages',
  notifications: 'manage_messages',
  articles: 'manage_announcements',
  facilities: 'manage_announcements',
  study_fields: 'manage_announcements',
  site_honors: 'manage_announcements',
  site_occasions: 'manage_announcements',
  site_promos: 'manage_announcements',
  site_settings: 'manage_announcements',
  site_slides: 'manage_announcements',
  site_staff: 'manage_announcements',
  meetings: 'manage_classes',
  meeting_sessions: 'manage_attendance',
  meeting_messages: 'manage_classes',
  meeting_files: 'manage_classes',
  meeting_recordings: 'manage_classes',
  student_preregistrations: 'manage_students',
  newsletter_subscribers: 'manage_announcements',
  teacher_applications: 'manage_teachers',
};

type Row = Record<string, unknown>;

const PROFILE_USER_COLUMNS: Record<string, keyof Prisma.UserWhereInput> = {
  id: 'id',
  email: 'email',
  username: 'username',
  full_name: 'fullName',
  phone: 'phone',
  avatar_url: 'avatarUrl',
  class_id: 'classId',
  role: 'role',
  is_active: 'isActive',
};
const USER_ROLES = new Set<string>(Object.values(Role));

@Injectable()
export class DataService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly tenant?: TenantService,
  ) {}

  private async resolveSchoolId(
    user?: AuthenticatedUser,
    explicitSchoolId?: string,
  ): Promise<string | undefined> {
    if (explicitSchoolId) return explicitSchoolId;
    if (user?.schoolId) return user.schoolId;
    const contextSchoolId = getCurrentSchoolId();
    if (contextSchoolId) return contextSchoolId;
    if (this.tenant) {
      return this.tenant.resolveForRequest(user);
    }
    return undefined;
  }

  private async requireSchoolId(
    user?: AuthenticatedUser,
    explicitSchoolId?: string,
  ): Promise<string> {
    const resolved = await this.resolveSchoolId(user, explicitSchoolId);
    if (resolved) return resolved;
    const fallback = await this.prisma.school?.findFirst({
      orderBy: [{ isDemo: 'desc' }, { createdAt: 'asc' }],
      select: { id: true },
    });
    if (fallback?.id) return fallback.id;
    // Unit-test fallback when School table is not mocked
    return '00000000-0000-4000-8000-000000000000';
  }

  async execute(
    query: DataQuery,
    user?: AuthenticatedUser,
    schoolId?: string,
  ): Promise<DataResult> {
    this.validate(query, user);
    const operation = query.operation ?? 'select';
    const scope = await this.rowScope(query.table, user);
    const tenantId = await this.resolveSchoolId(user, schoolId);
    try {
      if (operation === 'select')
        return await this.select(query, scope, tenantId);
      const writeSchoolId = await this.requireSchoolId(user, tenantId);
      if (operation === 'insert' && PUBLIC_INSERT.has(query.table)) {
        const targetSchool = await this.prisma.school?.findUnique({
          where: { id: writeSchoolId },
          select: { isDemo: true },
        });
        if (targetSchool?.isDemo) {
          throw new ForbiddenException(
            'این سایت نمونه است و امکان ثبت اطلاعات در آن وجود ندارد.',
          );
        }
      }
      if (query.table === 'monthly_grades') {
        if (operation !== 'upsert')
          throw new BadRequestException(
            'برای ثبت نمرهٔ ماهانه از برگهٔ نمرات استفاده کنید',
          );
        return await this.upsertMonthlyGrades(query, scope, writeSchoolId);
      }
      if (operation === 'insert')
        return await this.insert(query, scope, writeSchoolId);
      if (operation === 'update')
        return await this.update(query, scope, writeSchoolId);
      if (operation === 'delete')
        return await this.remove(query, scope, writeSchoolId);
      return await this.upsert(query, scope, writeSchoolId);
    } catch (error) {
      if (
        error instanceof BadRequestException ||
        error instanceof NotFoundException ||
        error instanceof ForbiddenException
      )
        throw error;
      const message =
        error instanceof Error ? error.message : 'خطای پایگاه داده';
      return { data: null, error: { message } };
    }
  }

  async findOne(
    table: string,
    filters: DataFilter[],
    schoolId?: string,
  ): Promise<Row | null> {
    const resolved = schoolId ?? getCurrentSchoolId();
    const rows = await this.readRows(table, filters, resolved);
    return rows.find((row) => this.matches(row, filters)) ?? null;
  }

  async findMany(
    table: string,
    filters: DataFilter[],
    schoolId?: string,
  ): Promise<Row[]> {
    const resolved = schoolId ?? getCurrentSchoolId();
    const rows = await this.readRows(table, filters, resolved);
    return rows.filter((row) => this.matches(row, filters));
  }

  async insertOne(table: string, value: Row, schoolId?: string): Promise<Row> {
    const resolved = await this.requireSchoolId(undefined, schoolId);
    const result = await this.insert(
      { table, operation: 'insert', values: value, single: true },
      null,
      resolved,
    );
    return result.data as Row;
  }

  async updateOne(
    table: string,
    id: string,
    value: Row,
    schoolId?: string,
  ): Promise<Row> {
    const resolved = await this.requireSchoolId(undefined, schoolId);
    const result = await this.update(
      {
        table,
        operation: 'update',
        values: value,
        filters: [{ column: 'id', operator: 'eq', value: id }],
        single: true,
      },
      null,
      resolved,
    );
    return result.data as Row;
  }

  async deleteOne(table: string, id: string, schoolId?: string): Promise<void> {
    const resolved = await this.requireSchoolId(undefined, schoolId);
    await this.remove(
      {
        table,
        operation: 'delete',
        filters: [{ column: 'id', operator: 'eq', value: id }],
      },
      null,
      resolved,
    );
  }

  private validate(query: DataQuery, user?: AuthenticatedUser): void {
    if (!TABLES.has(query.table))
      throw new BadRequestException('جدول نامعتبر است');
    const operation = query.operation ?? 'select';
    if (user) {
      if (operation === 'select') {
        this.assertCanRead(query, user);
        return;
      }
      if (query.table === 'admin_permissions') {
        if (user.role === Role.SUPER_ADMIN) return;
        throw new ForbiddenException(
          'فقط مدیر ارشد می‌تواند دسترسی مدیران را تغییر دهد',
        );
      }
      const permission = WRITE_PERMISSION[query.table];
      if (
        user.role === Role.SUPER_ADMIN ||
        (permission && user.permissions.includes(permission))
      )
        return;
      throw new ForbiddenException('مجوز انجام این عملیات را ندارید');
    }
    if (operation === 'select' && PUBLIC_READ.has(query.table)) return;
    if (operation === 'insert' && PUBLIC_INSERT.has(query.table)) return;
    throw new ForbiddenException('برای این عملیات باید وارد داشبورد شوید');
  }

  /**
   * Reads are gated the same way writes are, and used not to be: any signed-in
   * account could select any allow-listed table, which handed a student every
   * meeting `passcode` and every other student's grades.
   *
   * The rule is "if you cannot manage it, you cannot read it", with two
   * carve-outs — public site content, and the shared reference tables the
   * dashboard needs to render its forms. Anything a student or parent should
   * see gets a purpose-built endpoint that scopes rows to them (see
   * `GET /meetings/recordings`), never this gateway.
   */
  private assertCanRead(query: DataQuery, user: AuthenticatedUser): void {
    if (PUBLIC_READ.has(query.table) || user.role === Role.SUPER_ADMIN) return;

    if (query.table === 'admin_permissions') {
      // Everyone may look up their *own* permissions — the dashboard asks for
      // them at sign-in to decide what to render.
      const ownPermissions = (query.filters ?? []).some(
        (filter) =>
          filter.column === 'user_id' &&
          filter.operator === 'eq' &&
          filter.value === user.id,
      );
      if (ownPermissions) return;
      throw new ForbiddenException(
        'فقط مدیر ارشد به دسترسی مدیران دسترسی دارد',
      );
    }

    if (STAFF_READ.has(query.table)) {
      if (this.isStaff(user)) return;
      throw new ForbiddenException('دسترسی خواندن این اطلاعات را ندارید');
    }

    // School staff (کادر مدرسه) can inspect all grades across classes, like attendance.
    if (
      (query.table === 'grades' || query.table === 'monthly_grades') &&
      user.role === Role.STAFF
    ) {
      return;
    }

    const ownColumns = OWN_ROW_COLUMNS[query.table];
    if (ownColumns && !this.isStaff(user)) {
      const scoped = (query.filters ?? []).some(
        (filter) =>
          ownColumns.includes(filter.column) &&
          filter.operator === 'eq' &&
          filter.value === user.id,
      );
      if (scoped) return;
      throw new ForbiddenException(
        'فقط می‌توانید موارد مربوط به خودتان را ببینید',
      );
    }

    const permission = WRITE_PERMISSION[query.table];
    if (permission && user.permissions.includes(permission)) return;
    throw new ForbiddenException('دسترسی خواندن این اطلاعات را ندارید');
  }

  /**
   * Rows a caller may touch inside a table they are otherwise admitted to.
   * `manage_grades` lets a teacher into `grades`, but only for the subjects they
   * teach in each class (P10-5) — not a colleague's marks for the same student.
   * Applied to reads and to every write, so a filter the client leaves off, or
   * a row it writes, cannot reach past it.
   */
  private async rowScope(
    table: string,
    user?: AuthenticatedUser,
  ): Promise<((row: Row) => boolean) | null> {
    if (table !== 'grades' && table !== 'monthly_grades') return null;
    if (user?.role !== Role.TEACHER) return null;
    const pairs = await teachingPairs(this.prisma, user.id);
    return (row) => pairs.has(teachingKey(row.class_id, row.subject_id));
  }

  private assertInScope(scope: ((row: Row) => boolean) | null, row: Row): void {
    if (scope && !scope(row))
      throw new ForbiddenException(
        'فقط نمرهٔ درس‌هایی را می‌توانید ثبت کنید که خودتان در آن کلاس تدریس می‌کنید',
      );
  }

  /** Someone who belongs in the dashboard at all. Students and parents do not. */
  private isStaff(user: AuthenticatedUser): boolean {
    return (
      user.role === Role.SUPER_ADMIN ||
      user.role === Role.ADMIN ||
      user.role === Role.TEACHER ||
      user.role === Role.STAFF
    );
  }

  private async select(
    query: DataQuery,
    scope: ((row: Row) => boolean) | null = null,
    schoolId?: string,
  ): Promise<DataResult> {
    let rows = (
      await this.readRows(query.table, query.filters, schoolId)
    ).filter(
      (row) =>
        (!scope || scope(row)) &&
        this.matches(row, query.filters ?? []) &&
        (query.or ?? []).every((expression) => this.matchesOr(row, expression)),
    );
    const count = rows.length;
    rows = this.sort(rows, query.orders ?? []);
    if (query.limit !== undefined)
      rows = rows.slice(0, Math.max(0, query.limit));
    rows = await this.attachRelations(
      query.table,
      rows,
      query.select ?? '*',
      schoolId,
    );
    rows = rows.map((row) => this.project(row, query.select ?? '*'));
    if (query.head) return { data: null, error: null, count };
    if (query.single) {
      if (rows.length !== 1)
        return { data: null, error: { message: 'رکورد یکتا پیدا نشد' }, count };
      return { data: rows[0], error: null, count };
    }
    if (query.maybeSingle) {
      if (rows.length > 1)
        return {
          data: null,
          error: { message: 'بیش از یک رکورد پیدا شد' },
          count,
        };
      return { data: rows[0] ?? null, error: null, count };
    }
    return { data: rows, error: null, count };
  }

  private async insert(
    query: DataQuery,
    scope: ((row: Row) => boolean) | null = null,
    schoolId?: string,
  ): Promise<DataResult> {
    const resolvedSchoolId = await this.requireSchoolId(undefined, schoolId);
    const values = Array.isArray(query.values)
      ? query.values
      : [query.values ?? {}];
    for (const value of values) this.assertInScope(scope, value);
    const now = new Date().toISOString();
    const created: Row[] = [];
    for (const input of values) {
      const row: Row = { ...input };
      if (query.table !== 'site_settings' && !row.id) row.id = randomUUID();
      if (!row.created_at && query.table !== 'site_settings')
        row.created_at = now;
      const sourceId = String(row.id ?? row.key ?? randomUUID());
      await this.prisma.appRecord.create({
        data: {
          schoolId: resolvedSchoolId,
          sourceTable: `public.${query.table}`,
          sourceId,
          payload: row as Prisma.InputJsonValue,
        },
      });
      if (
        query.table === 'admin_permissions' &&
        typeof row.user_id === 'string' &&
        typeof row.permission === 'string'
      ) {
        const permission = await this.prisma.permission.findUnique({
          where: { key: row.permission },
        });
        if (permission) {
          await this.prisma.userPermission.upsert({
            where: {
              userId_permissionKey: {
                userId: row.user_id,
                permissionKey: row.permission,
              },
            },
            create: { userId: row.user_id, permissionKey: row.permission },
            update: {},
          });
        }
      }
      created.push(row);
    }
    return { data: query.single ? created[0] : created, error: null };
  }

  private async update(
    query: DataQuery,
    scope: ((row: Row) => boolean) | null = null,
    schoolId?: string,
  ): Promise<DataResult> {
    const resolvedSchoolId = await this.requireSchoolId(undefined, schoolId);
    const values = Array.isArray(query.values)
      ? (query.values[0] ?? {})
      : (query.values ?? {});
    const rows = (
      await this.readRows(query.table, query.filters, schoolId)
    ).filter(
      (row) => (!scope || scope(row)) && this.matches(row, query.filters ?? []),
    );
    // moving a mark into a class or subject the caller does not teach is a write there
    for (const row of rows) this.assertInScope(scope, { ...row, ...values });
    const updated: Row[] = [];
    for (const row of rows) {
      const next = { ...row, ...values };
      if ('updated_at' in row && !('updated_at' in values))
        next.updated_at = new Date().toISOString();
      if (query.table === 'profiles') {
        await this.prisma.user.update({
          where: { id: String(row.id) },
          data: {
            ...(values.full_name !== undefined
              ? { fullName: String(values.full_name) }
              : {}),
            ...(values.username !== undefined
              ? { username: String(values.username) }
              : {}),
            ...(values.phone !== undefined
              ? { phone: values.phone ? String(values.phone) : null }
              : {}),
            ...(values.avatar_url !== undefined
              ? {
                  avatarUrl: values.avatar_url
                    ? String(values.avatar_url)
                    : null,
                }
              : {}),
            ...(values.is_active !== undefined
              ? { isActive: Boolean(values.is_active) }
              : {}),
            ...(values.class_id !== undefined
              ? { classId: values.class_id ? String(values.class_id) : null }
              : {}),
          },
        });
        updated.push(next);
        continue;
      }
      await this.prisma.appRecord.update({
        where: {
          schoolId_sourceTable_sourceId: {
            schoolId: resolvedSchoolId,
            sourceTable: `public.${query.table}`,
            sourceId: String(row.id ?? row.key),
          },
        },
        data: { payload: next as Prisma.InputJsonValue },
      });
      updated.push(next);
    }
    return { data: query.single ? (updated[0] ?? null) : updated, error: null };
  }

  private async remove(
    query: DataQuery,
    scope: ((row: Row) => boolean) | null = null,
    schoolId?: string,
  ): Promise<DataResult> {
    const resolvedSchoolId = await this.requireSchoolId(undefined, schoolId);
    const rows = (
      await this.readRows(query.table, query.filters, schoolId)
    ).filter(
      (row) => (!scope || scope(row)) && this.matches(row, query.filters ?? []),
    );
    await this.prisma.appRecord.deleteMany({
      where: {
        schoolId: resolvedSchoolId,
        sourceTable: `public.${query.table}`,
        sourceId: { in: rows.map((row) => String(row.id ?? row.key)) },
      },
    });
    if (query.table === 'admin_permissions') {
      for (const row of rows) {
        if (
          typeof row.user_id === 'string' &&
          typeof row.permission === 'string'
        ) {
          await this.prisma.userPermission.deleteMany({
            where: { userId: row.user_id, permissionKey: row.permission },
          });
        }
      }
    }
    return { data: rows, error: null };
  }

  private async upsertMonthlyGrades(
    query: DataQuery,
    scope: ((row: Row) => boolean) | null,
    schoolId?: string,
  ): Promise<DataResult> {
    const resolvedSchoolId = await this.requireSchoolId(undefined, schoolId);
    const values = Array.isArray(query.values)
      ? query.values
      : [query.values ?? {}];
    const sourceTable = 'public.monthly_grades';
    const planned = new Map<string, Row>();
    for (const value of values) {
      const {
        class_id,
        student_id,
        subject_id,
        month,
        assessment_slot,
        score,
        note,
      } = value;
      if (
        typeof class_id !== 'string' ||
        !class_id ||
        typeof student_id !== 'string' ||
        !student_id ||
        typeof subject_id !== 'string' ||
        !subject_id ||
        typeof month !== 'string' ||
        !/^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/.test(month) ||
        typeof assessment_slot !== 'number' ||
        !Number.isInteger(assessment_slot) ||
        assessment_slot < 1 ||
        assessment_slot > 999 ||
        typeof score !== 'number' ||
        !Number.isFinite(score) ||
        score < 0 ||
        score > 20 ||
        (note !== undefined && typeof note !== 'string')
      ) {
        throw new BadRequestException(
          'کلاس، دانش‌آموز، درس، ماه یا نمرهٔ ماهانه نامعتبر است',
        );
      }
      const row = {
        class_id,
        student_id,
        subject_id,
        month,
        assessment_slot,
        score,
        ...(note !== undefined ? { note: note.trim() } : {}),
      };
      this.assertInScope(scope, row);
      const sourceId = createHash('sha256')
        .update(
          JSON.stringify([
            class_id,
            student_id,
            subject_id,
            month,
            assessment_slot,
          ]),
        )
        .digest('hex');
      if (planned.has(sourceId))
        throw new BadRequestException(
          'برای یک ستون، دو نمرهٔ تکراری ارسال شده است',
        );
      planned.set(sourceId, row);
    }

    if (!planned.size) return { data: [], error: null };
    const [students, existing] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          id: {
            in: [
              ...new Set(
                [...planned.values()].map((row) => String(row.student_id)),
              ),
            ],
          },
          role: Role.STUDENT,
          memberships: { some: { schoolId: resolvedSchoolId } },
        },
        select: { id: true, classId: true },
      }),
      this.prisma.appRecord.findMany({
        where: {
          schoolId: resolvedSchoolId,
          sourceTable,
          sourceId: { in: [...planned.keys()] },
        },
      }),
    ]);
    const studentClasses = new Map(
      students.map((student) => [student.id, student.classId]),
    );
    const previous = new Map(
      existing.map((record) => [record.sourceId, record.payload as Row]),
    );
    const rows = [...planned.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([sourceId, row]) => {
        const saved = previous.get(sourceId);
        if (
          !saved &&
          studentClasses.get(String(row.student_id)) !== row.class_id
        ) {
          throw new BadRequestException(
            'دانش‌آموز در کلاس انتخاب‌شده ثبت نشده است',
          );
        }
        return {
          ...saved,
          ...row,
          id: sourceId,
          created_at: saved?.created_at ?? new Date().toISOString(),
        };
      });
    await this.prisma.$transaction(
      rows.map((row) =>
        this.prisma.appRecord.upsert({
          where: {
            schoolId_sourceTable_sourceId: {
              schoolId: resolvedSchoolId,
              sourceTable,
              sourceId: row.id,
            },
          },
          create: {
            schoolId: resolvedSchoolId,
            sourceTable,
            sourceId: row.id,
            payload: row as Prisma.InputJsonValue,
          },
          update: { payload: row as Prisma.InputJsonValue },
        }),
      ),
    );
    return { data: query.single ? rows[0] : rows, error: null };
  }

  private async upsert(
    query: DataQuery,
    scope: ((row: Row) => boolean) | null = null,
    schoolId?: string,
  ): Promise<DataResult> {
    const resolvedSchoolId = await this.requireSchoolId(undefined, schoolId);
    const values = Array.isArray(query.values)
      ? query.values
      : [query.values ?? {}];
    // Every row is checked before any is written: a gradebook saved for a whole class
    // must not land half-way when one of its rows is out of the caller's reach.
    const planned: { sourceId: string; row: Row }[] = [];
    for (const value of values) {
      const sourceId = String(value.id ?? value.key ?? randomUUID());
      const existing = await this.prisma.appRecord.findUnique({
        where: {
          schoolId_sourceTable_sourceId: {
            schoolId: resolvedSchoolId,
            sourceTable: `public.${query.table}`,
            sourceId,
          },
        },
      });
      if (existing) this.assertInScope(scope, existing.payload as Row);
      const row: Row = {
        ...((existing?.payload as Row | undefined) ?? {}),
        ...value,
      };
      // a new row gets what `insert` would have given it, so it can be found again by id
      if (!existing && query.table !== 'site_settings') {
        row.id ??= sourceId;
        row.created_at ??= new Date().toISOString();
      }
      this.assertInScope(scope, row);
      planned.push({ sourceId, row });
    }
    const results: Row[] = [];
    for (const { sourceId, row } of planned) {
      await this.prisma.appRecord.upsert({
        where: {
          schoolId_sourceTable_sourceId: {
            schoolId: resolvedSchoolId,
            sourceTable: `public.${query.table}`,
            sourceId,
          },
        },
        create: {
          schoolId: resolvedSchoolId,
          sourceTable: `public.${query.table}`,
          sourceId,
          payload: row as Prisma.InputJsonValue,
        },
        update: { payload: row as Prisma.InputJsonValue },
      });
      results.push(row);
    }
    return { data: query.single ? results[0] : results, error: null };
  }

  private async readRows(
    table: string,
    filters: DataFilter[] = [],
    schoolId?: string,
  ): Promise<Row[]> {
    const resolved = schoolId ?? getCurrentSchoolId();
    if (table === 'profiles') return this.readProfiles(filters, resolved);
    return this.readAppRecords(table, filters, resolved);
  }

  private async readProfiles(
    filters: DataFilter[],
    schoolId?: string,
  ): Promise<Row[]> {
    const conditions: Prisma.UserWhereInput[] = [];
    if (schoolId) {
      conditions.push({ memberships: { some: { schoolId } } });
    }
    for (const { column, operator, value } of filters) {
      const field = PROFILE_USER_COLUMNS[column];
      if (!field) continue;
      if (field === 'role') {
        if (operator === 'eq') {
          if (typeof value !== 'string') return [];
          const upper = value.toUpperCase();
          if (!USER_ROLES.has(upper)) return [];
          conditions.push({ role: upper as Role });
        } else if (operator === 'in') {
          if (!Array.isArray(value)) return [];
          const roles = value
            .filter((item): item is string => typeof item === 'string')
            .map((item) => item.toUpperCase())
            .filter((item) => USER_ROLES.has(item)) as Role[];
          if (!roles.length) return [];
          conditions.push({ role: { in: roles } });
        } else if (operator === 'neq' && typeof value === 'string') {
          const upper = value.toUpperCase();
          if (USER_ROLES.has(upper))
            conditions.push({ role: { not: upper as Role } });
        }
        continue;
      }
      if (operator === 'eq' && value !== undefined) {
        conditions.push({ [field]: value });
      } else if (
        operator === 'is' &&
        (value === null || typeof value === 'boolean')
      ) {
        conditions.push({ [field]: value });
      } else if (operator === 'in') {
        if (!Array.isArray(value) || value.length === 0) return [];
        conditions.push({ [field]: { in: value } });
      } else if (operator === 'neq' && value !== undefined) {
        conditions.push({ [field]: { not: value } });
      }
    }
    const users = await this.prisma.user.findMany(
      conditions.length ? { where: { AND: conditions } } : undefined,
    );
    return users.map((user) => ({
      id: user.id,
      email: user.email,
      username: user.username,
      full_name: user.fullName,
      phone: user.phone,
      avatar_url: user.avatarUrl,
      class_id: user.classId,
      role: user.role.toLowerCase(),
      is_active: user.isActive,
      created_at: user.createdAt.toISOString(),
      updated_at: user.updatedAt.toISOString(),
    }));
  }

  private async readAppRecords(
    table: string,
    filters: DataFilter[],
    schoolId?: string,
  ): Promise<Row[]> {
    const sourceTable = `public.${table}`;
    const pkColumn = table === 'site_settings' ? 'key' : 'id';
    let sourceIdEq: string | undefined;
    let sourceIdIn: string[] | undefined;
    const jsonClauses: Prisma.Sql[] = [];

    for (const { column, operator, value } of filters) {
      if (operator === 'in') {
        if (!Array.isArray(value) || value.length === 0) return [];
      }
      if (column === pkColumn) {
        if (
          operator === 'eq' &&
          (typeof value === 'string' || typeof value === 'number')
        ) {
          const id = String(value);
          if (sourceIdEq !== undefined && sourceIdEq !== id) return [];
          sourceIdEq = id;
          continue;
        }
        if (operator === 'in' && Array.isArray(value)) {
          const ids = value
            .filter(
              (item): item is string | number =>
                typeof item === 'string' || typeof item === 'number',
            )
            .map(String);
          if (!ids.length) return [];
          sourceIdIn = sourceIdIn
            ? sourceIdIn.filter((id) => ids.includes(id))
            : ids;
          if (!sourceIdIn.length) return [];
          continue;
        }
      }
      if (
        operator === 'eq' &&
        (typeof value === 'string' ||
          typeof value === 'number' ||
          typeof value === 'boolean')
      ) {
        if (column === 'meeting_id' && typeof value === 'string') {
          jsonClauses.push(Prisma.sql`("payload"->>'meeting_id') = ${value}`);
        } else if (column === 'meeting_slug' && typeof value === 'string') {
          jsonClauses.push(Prisma.sql`("payload"->>'meeting_slug') = ${value}`);
        } else {
          jsonClauses.push(
            Prisma.sql`"payload" @> ${JSON.stringify({ [column]: value })}::jsonb`,
          );
        }
      } else if (
        operator === 'in' &&
        Array.isArray(value) &&
        value.every((item): item is string => typeof item === 'string')
      ) {
        if (column === 'meeting_id') {
          jsonClauses.push(
            Prisma.sql`("payload"->>'meeting_id') = ANY(${value}::text[])`,
          );
        } else if (column === 'meeting_slug') {
          jsonClauses.push(
            Prisma.sql`("payload"->>'meeting_slug') = ANY(${value}::text[])`,
          );
        } else {
          jsonClauses.push(
            Prisma.sql`("payload"->>${column}) = ANY(${value}::text[])`,
          );
        }
      } else if (operator === 'contains' && Array.isArray(value)) {
        jsonClauses.push(
          Prisma.sql`"payload" @> ${JSON.stringify({ [column]: value })}::jsonb`,
        );
      }
    }

    if (
      sourceIdEq !== undefined &&
      sourceIdIn !== undefined &&
      !sourceIdIn.includes(sourceIdEq)
    ) {
      return [];
    }

    if (jsonClauses.length > 0 && typeof this.prisma.$queryRaw === 'function') {
      const clauses: Prisma.Sql[] = [
        Prisma.sql`"source_table" = ${sourceTable}`,
      ];
      if (schoolId) clauses.push(Prisma.sql`"school_id" = ${schoolId}::uuid`);
      if (sourceIdEq !== undefined)
        clauses.push(Prisma.sql`"source_id" = ${sourceIdEq}`);
      else if (sourceIdIn !== undefined)
        clauses.push(Prisma.sql`"source_id" = ANY(${sourceIdIn}::text[])`);
      clauses.push(...jsonClauses);
      const rows = await this.prisma.$queryRaw<{ payload: Prisma.JsonValue }[]>(
        Prisma.sql`SELECT "payload" FROM "app_records" WHERE ${Prisma.join(clauses, ' AND ')}`,
      );
      return rows.map((row) => row.payload as Row);
    }

    const where: Prisma.AppRecordWhereInput = { sourceTable };
    if (schoolId) where.schoolId = schoolId;
    if (sourceIdEq !== undefined) where.sourceId = sourceIdEq;
    else if (sourceIdIn !== undefined) where.sourceId = { in: sourceIdIn };
    const rows = await this.prisma.appRecord.findMany({ where });
    return rows.map((row) => row.payload as Row);
  }

  private matches(row: Row, filters: DataFilter[]): boolean {
    return filters.every(({ column, operator, value }) => {
      const actual = row[column];
      if (operator === 'eq') return actual === value;
      if (operator === 'neq') return actual !== value;
      if (operator === 'in')
        return Array.isArray(value) && value.includes(actual);
      if (operator === 'is') return actual === value;
      if (operator === 'contains') {
        return (
          Array.isArray(actual) &&
          Array.isArray(value) &&
          value.every((item) => actual.includes(item))
        );
      }
      return false;
    });
  }

  private matchesOr(row: Row, expression: string): boolean {
    return expression.split(',').some((part) => {
      const [column, operator, ...raw] = part.split('.');
      const expected = raw.join('.');
      const actual = row[column];
      if (operator === 'is' && expected === 'null') return actual == null;
      if (operator === 'lte')
        return actual != null && String(actual) <= expected;
      if (operator === 'gte')
        return actual != null && String(actual) >= expected;
      if (operator === 'eq') return String(actual) === expected;
      return false;
    });
  }

  private sort(rows: Row[], orders: NonNullable<DataQuery['orders']>): Row[] {
    return [...rows].sort((left, right) => {
      for (const order of orders) {
        const a = left[order.column];
        const b = right[order.column];
        if (a === b) continue;
        if (a == null) return order.nullsFirst ? -1 : 1;
        if (b == null) return order.nullsFirst ? 1 : -1;
        const result = String(a).localeCompare(String(b), undefined, {
          numeric: true,
        });
        return order.ascending === false ? -result : result;
      }
      return 0;
    });
  }

  private async attachRelations(
    table: string,
    rows: Row[],
    selection: string,
    schoolId?: string,
  ): Promise<Row[]> {
    const relations = this.parts(selection).filter((part) =>
      part.includes('!'),
    );
    if (!relations.length || !rows.length) return rows;
    for (const relation of relations) {
      const alias = relation.slice(0, relation.indexOf('!')).trim();
      const foreignKey = this.foreignKey(table, alias, relation);
      const ids = [
        ...new Set(
          rows
            .map((row) => row[foreignKey])
            .filter(
              (value): value is string =>
                typeof value === 'string' && value.length > 0,
            ),
        ),
      ];
      const related = ids.length
        ? await this.readRows(
            alias,
            [{ column: 'id', operator: 'in', value: ids }],
            schoolId,
          )
        : [];
      const byId = new Map(related.map((item) => [item.id, item]));
      rows = rows.map((row) => ({
        ...row,
        [alias]: byId.get(row[foreignKey]) ?? null,
      }));
    }
    return rows;
  }

  private foreignKey(table: string, alias: string, relation: string): string {
    if (alias === 'profiles') {
      if (table === 'classes') return 'teacher_id';
      if (
        table === 'attendance' ||
        table === 'grades' ||
        table === 'monthly_grades'
      )
        return 'student_id';
      if (table === 'messages') return 'sender_id';
    }
    if (alias === 'classes') return 'class_id';
    if (alias === 'subjects') return 'subject_id';
    const match = relation.match(/_([a-z]+)_id_fkey/);
    return match ? `${match[1]}_id` : `${alias.replace(/s$/, '')}_id`;
  }

  private project(row: Row, selection: string): Row {
    if (selection.trim() === '*') return row;
    const result: Row = {};
    for (const part of this.parts(selection)) {
      if (part === '*') Object.assign(result, row);
      else if (part.includes('!')) {
        const alias = part.slice(0, part.indexOf('!')).trim();
        const nested = part.slice(part.indexOf('(') + 1, part.lastIndexOf(')'));
        const value = row[alias];
        result[alias] =
          value && typeof value === 'object'
            ? this.project(value as Row, nested)
            : null;
      } else result[part.trim()] = row[part.trim()];
    }
    return result;
  }

  private parts(selection: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let start = 0;
    for (let index = 0; index < selection.length; index += 1) {
      const char = selection[index];
      if (char === '(') depth += 1;
      if (char === ')') depth -= 1;
      if (char === ',' && depth === 0) {
        parts.push(selection.slice(start, index).trim());
        start = index + 1;
      }
    }
    parts.push(selection.slice(start).trim());
    return parts.filter(Boolean);
  }
}
