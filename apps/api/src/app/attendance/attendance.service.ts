import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AttachmentOwnerType,
  AttendanceStatus,
  ExcuseStatus,
  NotificationChannel,
  ParentMeetingStatus,
  PeriodKind,
  Role,
} from '../../generated/prisma/enums';
import { AttachmentsService } from '../attachments/attachments.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { getCurrentSchoolId } from '../tenant/tenant-context';
import { teacherClassIds } from '../academics/teaching-scope';
import type {
  AttendanceSettingsDto,
  DeleteExcuseDto,
  ParentMeetingUpdateDto,
  ReplacePeriodsDto,
  ReviewExcuseDto,
  RollCallDto,
  SubmitExcuseDto,
} from './attendance.dto';

const MORNING_ROLL_UP_MARKER_TABLE = 'internal.morning_roll_up_runs';

@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly attachments: AttachmentsService,
    private readonly config: ConfigService,
  ) {}

  periods() {
    return this.prisma.schoolPeriod.findMany({ orderBy: { sortOrder: 'asc' } });
  }

  async replacePeriods({ periods }: ReplacePeriodsDto) {
    const active = periods.filter((period) => period.isActive !== false);
    if (
      new Set(periods.map((period) => period.sortOrder)).size !== periods.length
    ) {
      throw new BadRequestException('ترتیب زنگ‌ها باید یکتا باشد');
    }
    if (active.some((period) => period.endMinute <= period.startMinute)) {
      throw new BadRequestException('پایان هر بازه باید بعد از شروع آن باشد');
    }
    // Entry is allowed to overlap the lessons — the gate is open past the first bell —
    // so only lessons are checked against each other.
    if (
      active.filter((period) => period.kind === PeriodKind.ENTRY).length > 1
    ) {
      throw new BadRequestException(
        'فقط یک بازهٔ ورود به مدرسه می‌تواند فعال باشد',
      );
    }
    const lessons = active
      .filter((period) => period.kind !== PeriodKind.ENTRY)
      .sort((a, b) => a.startMinute - b.startMinute);
    if (
      lessons.some(
        (period, index) =>
          index > 0 && period.startMinute < lessons[index - 1].endMinute,
      )
    ) {
      throw new BadRequestException('زنگ‌های کلاس نباید هم‌پوشانی داشته باشند');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.schoolPeriod.updateMany({
        data: { sortOrder: { increment: 1000 } },
      });
      const ids = periods.flatMap((period) => (period.id ? [period.id] : []));
      if (ids.length)
        await tx.schoolPeriod.updateMany({
          where: { id: { notIn: ids } },
          data: { isActive: false },
        });
      for (const period of periods) {
        // `kind` is left alone when a client does not send it, so a dashboard tab that
        // predates entry periods cannot quietly turn the entry window into a lesson.
        const data = {
          name: period.name.trim(),
          sortOrder: period.sortOrder,
          startMinute: period.startMinute,
          endMinute: period.endMinute,
          isActive: period.isActive ?? true,
          ...(period.kind ? { kind: period.kind } : {}),
        };
        if (period.id)
          await tx.schoolPeriod.upsert({
            where: { id: period.id },
            create: { id: period.id, ...data },
            update: data,
          });
        else await tx.schoolPeriod.create({ data });
      }
    });
    return this.periods();
  }

  private settingsRowId(): string {
    return getCurrentSchoolId() ?? 'default';
  }

  async settings() {
    const id = this.settingsRowId();
    return this.prisma.attendanceSetting.upsert({
      where: { id },
      create: { id },
      update: {},
    });
  }

  async updateSettings(body: AttendanceSettingsDto) {
    const id = this.settingsRowId();
    return this.prisma.attendanceSetting.upsert({
      where: { id },
      create: { id, ...body },
      update: body,
    });
  }

  async rollCall(body: RollCallDto, actor: AuthenticatedUser) {
    await this.ensureClassAccess(body.classId, actor);
    const period = await this.prisma.schoolPeriod.findFirst({
      where: { id: body.periodId, isActive: true },
    });
    if (!period) throw new NotFoundException('زنگ انتخاب‌شده فعال نیست');
    const members = await this.classStudentIds(body.classId);
    const submitted = body.records.map((record) => record.studentId);
    if (
      new Set(submitted).size !== submitted.length ||
      submitted.some((id) => !members.has(id))
    ) {
      throw new BadRequestException(
        'فهرست دانش‌آموزان با اعضای کلاس مطابقت ندارد',
      );
    }
    const date = this.date(body.date);
    const session = await this.prisma.$transaction(async (tx) => {
      const row = await tx.attendanceSession.upsert({
        where: {
          classId_periodId_date: {
            classId: body.classId,
            periodId: body.periodId,
            date,
          },
        },
        create: {
          classId: body.classId,
          periodId: body.periodId,
          date,
          teacherId: actor.role === Role.TEACHER ? actor.id : null,
          createdById: actor.id,
        },
        update: {
          teacherId: actor.role === Role.TEACHER ? actor.id : undefined,
        },
      });
      const saved = await tx.attendanceRecord.findMany({
        where: { sessionId: row.id },
        select: { studentId: true, status: true },
      });
      for (const record of writableRecords(body.records, saved, actor)) {
        await tx.attendanceRecord.upsert({
          where: {
            sessionId_studentId: {
              sessionId: row.id,
              studentId: record.studentId,
            },
          },
          create: {
            sessionId: row.id,
            studentId: record.studentId,
            status: record.status,
            note: record.note?.trim() || null,
            recordedById: actor.id,
          },
          update: {
            status: record.status,
            note: record.note?.trim() || null,
            recordedById: actor.id,
            recordedAt: new Date(),
          },
        });
      }
      return row;
    });
    await this.syncParentNotifications(session.id, body.classId, date);
    return this.session(session.id);
  }

  async sessions(
    filter: { classId?: string; date?: string },
    actor: AuthenticatedUser,
  ) {
    const where: Record<string, unknown> = {};
    if (filter.classId) where['classId'] = filter.classId;
    if (filter.date) where['date'] = this.date(filter.date);
    if (actor.role === Role.TEACHER) {
      // the roll-call form reads back one class on one day; browsing the record
      // is the disciplinary deputy's, not the teacher's
      if (!filter.classId || !filter.date)
        throw new ForbiddenException('سوابق حضور و غیاب در دسترس معلم نیست');
      where['teacherId'] = actor.id;
    }
    // A family sees its own rows of a register, never the classmates' beside them
    // (P10-18: a student could read the whole class's absences and was offered
    // «موجه‌سازی» on other children's).
    const own =
      actor.role === Role.STUDENT
        ? { studentId: actor.id }
        : actor.role === Role.PARENT
          ? { studentId: { in: await this.childIds(actor.id) } }
          : null;
    if (own) where['records'] = { some: own };
    const sessions = await this.prisma.attendanceSession.findMany({
      where,
      include: {
        period: true,
        // P14-4. Who took the register: the teacher it is filed under, or whoever
        // submitted it when the office took it for them.
        teacher: { select: { id: true, fullName: true } },
        createdBy: { select: { id: true, fullName: true } },
        records: {
          ...(own ? { where: own } : {}),
          include: {
            student: { select: { id: true, fullName: true } },
            excuse: true,
          },
          orderBy: { student: { fullName: 'asc' } },
        },
      },
      orderBy: [{ date: 'desc' }, { period: { sortOrder: 'asc' } }],
      take: 100,
    });
    // Classes are staff-only reference data; a family cannot look the name up itself.
    const classes = await this.prisma.appRecord.findMany({
      where: {
        sourceTable: 'public.classes',
        sourceId: {
          in: [...new Set(sessions.map((session) => session.classId))],
        },
      },
    });
    const names = new Map(
      classes.map((row) => [
        row.sourceId,
        String((row.payload as Record<string, unknown>)['name'] ?? ''),
      ]),
    );
    return sessions.map((session) => ({
      ...session,
      className: names.get(session.classId) ?? null,
    }));
  }

  async excuses(actor: AuthenticatedUser) {
    if (actor.role === Role.TEACHER)
      throw new ForbiddenException('موجه‌سازی با معاون انضباطی است');
    const where = canExcuse(actor)
      ? {}
      : actor.role === Role.STUDENT
        ? { record: { studentId: actor.id } }
        : actor.role === Role.PARENT
          ? { record: { studentId: { in: await this.childIds(actor.id) } } }
          : { submittedById: actor.id };
    const rows = await this.prisma.absenceExcuse.findMany({
      where,
      include: {
        submittedBy: { select: { fullName: true } },
        reviewedBy: { select: { fullName: true } },
        record: {
          include: {
            student: { select: { id: true, fullName: true } },
            session: { include: { period: true } },
          },
        },
      },
      orderBy: { submittedAt: 'desc' },
    });
    const files = await this.attachments.listMany(
      AttachmentOwnerType.ABSENCE_EXCUSE,
      rows.map((row) => row.id),
    );
    return rows.map((row) => ({
      ...row,
      attachments: files.get(row.id) ?? [],
    }));
  }

  async submitExcuse(
    recordId: string,
    body: SubmitExcuseDto,
    actor: AuthenticatedUser,
  ) {
    const record = await this.prisma.attendanceRecord.findUnique({
      where: { id: recordId },
    });
    if (!record) throw new NotFoundException('رکورد حضور و غیاب پیدا نشد');
    const allowed =
      record.studentId === actor.id ||
      (actor.role === Role.PARENT &&
        (await this.childIds(actor.id)).includes(record.studentId));
    if (!allowed)
      throw new ForbiddenException(
        'امکان ثبت موجه‌سازی برای این دانش‌آموز را ندارید',
      );
    if (
      record.status !== AttendanceStatus.ABSENT &&
      record.status !== AttendanceStatus.LATE
    )
      throw new BadRequestException('این وضعیت نیاز به موجه‌سازی ندارد');
    const excuse = await this.prisma.absenceExcuse.upsert({
      where: { recordId },
      create: { recordId, submittedById: actor.id, reason: body.reason.trim() },
      update: {
        submittedById: actor.id,
        reason: body.reason.trim(),
        status: ExcuseStatus.PENDING,
        reviewedById: null,
        reviewedAt: null,
        decisionNote: null,
      },
    });
    // A re-submission is a new request: its evidence replaces whatever the rejected
    // one carried, rather than accumulating both.
    const attachments = await this.attachments.replace(
      AttachmentOwnerType.ABSENCE_EXCUSE,
      excuse.id,
      body.attachments ?? [],
      actor.id,
    );
    return { ...excuse, attachments };
  }

  async reviewExcuse(
    id: string,
    body: ReviewExcuseDto,
    actor: AuthenticatedUser,
  ) {
    if (body.status === ExcuseStatus.PENDING)
      throw new BadRequestException('نتیجه بررسی باید تأیید یا رد باشد');
    const excuse = await this.prisma.absenceExcuse.findUnique({
      where: { id },
    });
    if (!excuse) throw new NotFoundException('درخواست موجه‌سازی پیدا نشد');
    if (excuse.status !== ExcuseStatus.PENDING)
      throw new BadRequestException('این درخواست قبلاً بررسی شده است');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.absenceExcuse.update({
        where: { id },
        data: {
          status: body.status,
          decisionNote: body.decisionNote?.trim() || null,
          reviewedById: actor.id,
          reviewedAt: new Date(),
        },
      });
      if (body.status === ExcuseStatus.APPROVED)
        await tx.attendanceRecord.update({
          where: { id: excuse.recordId },
          data: { status: AttendanceStatus.EXCUSED, recordedById: actor.id },
        });
      return updated;
    });
  }

  /**
   * The office excuses an absence straight from the record — the note was handed in
   * at the office, so there is no family request to wait for. A pending request on
   * the same record is approved with it.
   */
  async excuseRecord(
    recordId: string,
    note: string | undefined,
    actor: AuthenticatedUser,
  ) {
    if (!canExcuse(actor))
      throw new ForbiddenException('موجه‌سازی با معاون انضباطی است');
    const record = await this.prisma.attendanceRecord.findUnique({
      where: { id: recordId },
      include: { excuse: true },
    });
    if (!record) throw new NotFoundException('رکورد حضور و غیاب پیدا نشد');
    if (
      record.status !== AttendanceStatus.ABSENT &&
      record.status !== AttendanceStatus.LATE
    )
      throw new BadRequestException('این وضعیت نیاز به موجه‌سازی ندارد');
    return this.prisma.$transaction(async (tx) => {
      if (record.excuse?.status === ExcuseStatus.PENDING) {
        await tx.absenceExcuse.update({
          where: { id: record.excuse.id },
          data: {
            status: ExcuseStatus.APPROVED,
            decisionNote: note?.trim() || null,
            reviewedById: actor.id,
            reviewedAt: new Date(),
          },
        });
      }
      return tx.attendanceRecord.update({
        where: { id: recordId },
        data: {
          status: AttendanceStatus.EXCUSED,
          recordedById: actor.id,
          ...(note?.trim() ? { note: note.trim() } : {}),
        },
      });
    });
  }

  async deleteExcuse(
    id: string,
    body: DeleteExcuseDto,
    actor: AuthenticatedUser,
  ) {
    if (
      actor.role !== Role.SUPER_ADMIN &&
      (actor.role !== Role.ADMIN ||
        !actor.permissions.includes('manage_attendance'))
    ) {
      throw new ForbiddenException(
        'حذف موجه‌سازی فقط در اختیار مدیر دارای دسترسی حضور و غیاب است',
      );
    }
    await this.prisma.$transaction(
      async (tx) => {
        const excuse = await tx.absenceExcuse.findUnique({ where: { id } });
        if (!excuse) throw new NotFoundException('درخواست موجه‌سازی پیدا نشد');
        if (
          excuse.status === ExcuseStatus.APPROVED &&
          body.restoreStatus !== AttendanceStatus.ABSENT &&
          body.restoreStatus !== AttendanceStatus.LATE
        ) {
          throw new BadRequestException(
            'وضعیت حضور و غیاب پس از حذف را انتخاب کنید',
          );
        }
        await tx.absenceExcuse.delete({ where: { id } });
        if (excuse.status === ExcuseStatus.APPROVED) {
          // Preserve any later roll-call correction. Deleting a request never deletes
          // the attendance record itself, and never guesses absence versus lateness.
          await tx.attendanceRecord.updateMany({
            where: { id: excuse.recordId, status: AttendanceStatus.EXCUSED },
            data: {
              status: body.restoreStatus,
              recordedById: actor.id,
              recordedAt: new Date(),
            },
          });
        }
      },
      { isolationLevel: 'Serializable' },
    );
    await this.attachments.removeAll(AttachmentOwnerType.ABSENCE_EXCUSE, id);
    return { id };
  }

  async analytics(month?: string) {
    const prefix =
      month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
        ? month
        : new Date().toISOString().slice(0, 7);
    const start = new Date(`${prefix}-01T00:00:00.000Z`);
    const end = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1),
    );
    const [sessions, settings] = await Promise.all([
      this.prisma.attendanceSession.findMany({
        where: { date: { gte: start, lt: end } },
        include: {
          period: true,
          records: { include: { student: { select: { fullName: true } } } },
        },
      }),
      this.settings(),
    ]);
    const groups = new Map<
      string,
      {
        classId: string;
        periodId: string;
        periodName: string;
        weekday: number;
        absent: number;
        late: number;
        total: number;
      }
    >();
    const studentAbsences = new Map<
      string,
      { studentId: string; studentName: string; count: number }
    >();
    const absenceDays = new Map<string, Set<string>>();
    for (const session of sessions) {
      const key = `${session.classId}:${session.periodId}:${session.date.getUTCDay()}`;
      const group = groups.get(key) ?? {
        classId: session.classId,
        periodId: session.periodId,
        periodName: session.period.name,
        weekday: session.date.getUTCDay(),
        absent: 0,
        late: 0,
        total: 0,
      };
      group.absent += session.records.filter(
        (row) => row.status === AttendanceStatus.ABSENT,
      ).length;
      group.late += session.records.filter(
        (row) => row.status === AttendanceStatus.LATE,
      ).length;
      group.total += session.records.length;
      groups.set(key, group);
      if (session.period.kind !== PeriodKind.ENTRY) continue;
      for (const record of session.records.filter(
        (row) => row.status === AttendanceStatus.ABSENT,
      )) {
        const current = studentAbsences.get(record.studentId) ?? {
          studentId: record.studentId,
          studentName: record.student.fullName,
          count: 0,
        };
        const days = absenceDays.get(record.studentId) ?? new Set<string>();
        days.add(session.date.toISOString().slice(0, 10));
        absenceDays.set(record.studentId, days);
        current.count = days.size;
        studentAbsences.set(record.studentId, current);
      }
    }
    return {
      groups: [...groups.values()].sort(
        (a, b) => b.absent + b.late - (a.absent + a.late),
      ),
      atRisk: [...studentAbsences.values()]
        .filter((row) => row.count > settings.monthlyAbsenceThreshold)
        .sort((a, b) => b.count - a.count),
      threshold: settings.monthlyAbsenceThreshold,
      monthKey: prefix,
    };
  }

  /**
   * Filterable attendance summary report per class/period and per student (with per-period
   * breakdown). Staff, admins and super-admins see all classes; teachers see only their
   * assigned classes; students and parents have no access.
   */
  async report(
    filter: {
      from?: string;
      to?: string;
      classId?: string;
      periodId?: string;
      status?: string;
      search?: string;
    },
    actor: AuthenticatedUser,
  ) {
    if (
      actor.role !== Role.SUPER_ADMIN &&
      actor.role !== Role.ADMIN &&
      actor.role !== Role.STAFF &&
      actor.role !== Role.TEACHER
    ) {
      throw new ForbiddenException('دسترسی به گزارش حضور و غیاب مجاز نیست');
    }

    const todayIso = this.today().toISOString().slice(0, 10);
    const fromIso = filter.from?.trim() || todayIso;
    const toIso = filter.to?.trim() || fromIso;
    const fromDate = this.date(fromIso);
    const toDate = this.date(toIso);
    if (fromDate.getTime() > toDate.getTime()) {
      throw new BadRequestException(
        'تاریخ شروع نمی‌تواند بعد از تاریخ پایان باشد',
      );
    }

    const statusFilter = filter.status?.trim() || undefined;
    if (
      statusFilter &&
      statusFilter !== AttendanceStatus.ABSENT &&
      statusFilter !== AttendanceStatus.LATE &&
      statusFilter !== AttendanceStatus.EXCUSED
    ) {
      throw new BadRequestException('وضعیت انتخاب‌شده معتبر نیست');
    }

    const where: Record<string, unknown> = {
      date: { gte: fromDate, lte: toDate },
    };
    if (filter.periodId?.trim()) {
      where['periodId'] = filter.periodId.trim();
    }

    if (actor.role === Role.TEACHER) {
      const assigned = await teacherClassIds(this.prisma, actor.id);
      if (filter.classId?.trim()) {
        if (!assigned.has(filter.classId.trim())) {
          throw new ForbiddenException('دسترسی به گزارش این کلاس مجاز نیست');
        }
        where['classId'] = filter.classId.trim();
      } else {
        if (!assigned.size) {
          return {
            from: fromIso,
            to: toIso,
            totals: {
              sessions: 0,
              students: 0,
              present: 0,
              absent: 0,
              late: 0,
              excused: 0,
            },
            byClassPeriod: [],
            byStudent: [],
          };
        }
        where['classId'] = { in: [...assigned] };
      }
    } else if (filter.classId?.trim()) {
      where['classId'] = filter.classId.trim();
    }

    const [sessions, classRows] = await Promise.all([
      this.prisma.attendanceSession.findMany({
        where,
        include: {
          period: true,
          records: {
            include: { student: { select: { id: true, fullName: true } } },
          },
        },
        orderBy: [{ date: 'desc' }, { period: { sortOrder: 'asc' } }],
      }),
      this.prisma.appRecord.findMany({
        where: { sourceTable: 'public.classes' },
        select: { sourceId: true, payload: true },
      }),
    ]);

    const classNames = new Map<string, string>();
    for (const row of classRows) {
      const name = String(
        (row.payload as Record<string, unknown> | null)?.['name'] ?? '',
      ).trim();
      if (name) classNames.set(row.sourceId, name);
    }

    const normalizedSearch = normalizePersianSearch(filter.search);
    const byClassPeriod = new Map<
      string,
      {
        classId: string;
        className: string;
        periodId: string;
        periodName: string;
        periodOrder: number;
        sessions: number;
        present: number;
        absent: number;
        late: number;
        excused: number;
        total: number;
      }
    >();
    const byStudent = new Map<
      string,
      {
        studentId: string;
        studentName: string;
        classId: string;
        className: string;
        absent: number;
        late: number;
        excused: number;
        present: number;
        total: number;
        periods: Map<
          string,
          {
            periodId: string;
            periodName: string;
            periodOrder: number;
            absent: number;
            late: number;
            excused: number;
          }
        >;
      }
    >();

    let totalPresent = 0;
    let totalAbsent = 0;
    let totalLate = 0;
    let totalExcused = 0;
    let matchedSessions = 0;

    for (const session of sessions) {
      const className = classNames.get(session.classId) ?? session.classId;
      const matchingRecords = session.records.filter((record) => {
        if (
          normalizedSearch &&
          !normalizePersianSearch(record.student.fullName).includes(
            normalizedSearch,
          )
        ) {
          return false;
        }
        if (statusFilter && record.status !== statusFilter) {
          return false;
        }
        return true;
      });
      if ((normalizedSearch || statusFilter) && !matchingRecords.length)
        continue;

      matchedSessions += 1;
      const cpKey = `${session.classId}:${session.periodId}`;
      const cp = byClassPeriod.get(cpKey) ?? {
        classId: session.classId,
        className,
        periodId: session.periodId,
        periodName: session.period.name,
        periodOrder: session.period.sortOrder,
        sessions: 0,
        present: 0,
        absent: 0,
        late: 0,
        excused: 0,
        total: 0,
      };
      cp.sessions += 1;

      for (const record of matchingRecords) {
        if (record.status === AttendanceStatus.PRESENT) {
          cp.present += 1;
          totalPresent += 1;
        } else if (record.status === AttendanceStatus.ABSENT) {
          cp.absent += 1;
          totalAbsent += 1;
        } else if (record.status === AttendanceStatus.LATE) {
          cp.late += 1;
          totalLate += 1;
        } else if (record.status === AttendanceStatus.EXCUSED) {
          cp.excused += 1;
          totalExcused += 1;
        }
        cp.total += 1;

        const stKey = `${record.studentId}:${session.classId}`;
        const st = byStudent.get(stKey) ?? {
          studentId: record.studentId,
          studentName: record.student.fullName,
          classId: session.classId,
          className,
          absent: 0,
          late: 0,
          excused: 0,
          present: 0,
          total: 0,
          periods: new Map(),
        };
        if (record.status === AttendanceStatus.PRESENT) st.present += 1;
        else if (record.status === AttendanceStatus.ABSENT) st.absent += 1;
        else if (record.status === AttendanceStatus.LATE) st.late += 1;
        else if (record.status === AttendanceStatus.EXCUSED) st.excused += 1;
        st.total += 1;

        if (record.status !== AttendanceStatus.PRESENT) {
          const pEntry = st.periods.get(session.periodId) ?? {
            periodId: session.periodId,
            periodName: session.period.name,
            periodOrder: session.period.sortOrder,
            absent: 0,
            late: 0,
            excused: 0,
          };
          if (record.status === AttendanceStatus.ABSENT) pEntry.absent += 1;
          else if (record.status === AttendanceStatus.LATE) pEntry.late += 1;
          else if (record.status === AttendanceStatus.EXCUSED)
            pEntry.excused += 1;
          st.periods.set(session.periodId, pEntry);
        }
        byStudent.set(stKey, st);
      }

      byClassPeriod.set(cpKey, cp);
    }

    const studentRows = [...byStudent.values()]
      .filter((row) => {
        if (statusFilter === AttendanceStatus.ABSENT) return row.absent > 0;
        if (statusFilter === AttendanceStatus.LATE) return row.late > 0;
        if (statusFilter === AttendanceStatus.EXCUSED) return row.excused > 0;
        if (normalizedSearch) return true;
        return row.absent + row.late + row.excused > 0;
      })
      .map((row) => ({
        studentId: row.studentId,
        studentName: row.studentName,
        classId: row.classId,
        className: row.className,
        absent: row.absent,
        late: row.late,
        excused: row.excused,
        present: row.present,
        total: row.total,
        periods: [...row.periods.values()]
          .sort((a, b) => a.periodOrder - b.periodOrder)
          .map(({ periodId, periodName, absent, late, excused }) => ({
            periodId,
            periodName,
            absent,
            late,
            excused,
          })),
      }))
      .sort(
        (a, b) =>
          b.absent - a.absent ||
          b.late - a.late ||
          a.className.localeCompare(b.className, 'fa') ||
          a.studentName.localeCompare(b.studentName, 'fa'),
      );

    const classPeriodRows = [...byClassPeriod.values()]
      .sort(
        (a, b) =>
          a.className.localeCompare(b.className, 'fa') ||
          a.periodOrder - b.periodOrder,
      )
      .map((row) => ({
        classId: row.classId,
        className: row.className,
        periodId: row.periodId,
        periodName: row.periodName,
        sessions: row.sessions,
        present: row.present,
        absent: row.absent,
        late: row.late,
        excused: row.excused,
        total: row.total,
      }));

    return {
      from: fromIso,
      to: toIso,
      totals: {
        sessions: matchedSessions,
        students: studentRows.length,
        present: totalPresent,
        absent: totalAbsent,
        late: totalLate,
        excused: totalExcused,
      },
      byClassPeriod: classPeriodRows,
      byStudent: studentRows,
    };
  }

  /**
   * Who may see or replace an excuse's evidence. Registered with the attachments
   * module — the file layer deliberately knows nothing about excuses.
   */
  async excuseAccess(excuseId: string, actor: AuthenticatedUser) {
    const excuse = await this.prisma.absenceExcuse.findUnique({
      where: { id: excuseId },
      include: { record: { select: { studentId: true } } },
    });
    if (!excuse) return { read: false, write: false };
    if (canExcuse(actor)) return { read: true, write: false };
    const own =
      excuse.record.studentId === actor.id ||
      excuse.submittedById === actor.id ||
      (actor.role === Role.PARENT &&
        (await this.childIds(actor.id)).includes(excuse.record.studentId));
    // Once reviewed the evidence is part of a decision and stops being editable.
    return { read: own, write: own && excuse.status === ExcuseStatus.PENDING };
  }

  /**
   * Periodic per-school tick for `attendance.morning-roll-up`.
   * Evaluates this school's own `morningCutoffMinute` in `SCHOOL_TIMEZONE` and runs
   * `morningRollUp()` at most once per local calendar day per school.
   */
  async morningRollUpTick(now = new Date()): Promise<string> {
    const settings = await this.settings();
    const { iso, minuteOfDay } = this.localClock(now);
    if (minuteOfDay < settings.morningCutoffMinute) {
      const hh = String(Math.floor(settings.morningCutoffMinute / 60)).padStart(
        2,
        '0',
      );
      const mm = String(settings.morningCutoffMinute % 60).padStart(2, '0');
      return `${iso}: هنوز به ساعت مقرر (${hh}:${mm}) نرسیده است`;
    }
    const alreadyRan = await this.prisma.appRecord.findFirst({
      where: {
        sourceTable: MORNING_ROLL_UP_MARKER_TABLE,
        sourceId: iso,
      },
      select: { sourceId: true },
    });
    if (alreadyRan) {
      return `${iso}: امروز قبلاً اجرا شده است`;
    }
    const summary = await this.morningRollUp(now);
    const schoolId = getCurrentSchoolId();
    if (schoolId) {
      try {
        await this.prisma.appRecord.create({
          data: {
            schoolId,
            sourceTable: MORNING_ROLL_UP_MARKER_TABLE,
            sourceId: iso,
            payload: {
              ranAt: now.toISOString(),
              cutoffMinute: settings.morningCutoffMinute,
              summary,
            },
          },
        });
      } catch (error) {
        if ((error as { code?: string })?.code !== 'P2002') throw error;
      }
    }
    return summary;
  }

  /**
   * P1-1. At the configured morning cutoff the entry roll-call (or, without one, the
   * first period) is settled: whatever was recorded by then is what the parents are told. Absences recorded later in
   * the day still notify through the roll-call path — this is the 7:30 sweep, not the
   * only notification.
   */
  async morningRollUp(now = new Date()) {
    const date = this.today(now);
    // The entry roll-call when the school keeps one; otherwise the first lesson, as before.
    const period =
      (await this.prisma.schoolPeriod.findFirst({
        where: { isActive: true, kind: PeriodKind.ENTRY },
      })) ??
      (await this.prisma.schoolPeriod.findFirst({
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' },
      }));
    if (!period) return 'هیچ زنگ فعالی تعریف نشده است';
    const sessions = await this.prisma.attendanceSession.findMany({
      where: { date, periodId: period.id },
      include: {
        records: { include: { student: { select: { fullName: true } } } },
      },
    });
    const classes = await this.prisma.appRecord.count({
      where: { sourceTable: 'public.classes' },
    });
    const links = await this.parentLinks();
    const iso = date.toISOString().slice(0, 10);
    let flagged = 0;
    let notified = 0;
    for (const session of sessions) {
      for (const record of session.records) {
        if (
          record.status !== AttendanceStatus.ABSENT &&
          record.status !== AttendanceStatus.LATE
        )
          continue;
        flagged += 1;
        const status =
          record.status === AttendanceStatus.ABSENT ? 'غیبت' : 'تأخیر';
        for (const parentId of links.get(record.studentId) ?? []) {
          await this.notifications.publish({
            userId: parentId,
            type: 'attendance.morning',
            title: `${status} صبحگاهی ${record.student.fullName}`,
            body: `${period.name} - ${iso}`,
            link: '/attendance',
            dedupeKey: `attendance:morning:${iso}:${record.id}:${parentId}`,
            channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
          });
          notified += 1;
        }
      }
    }
    const missing = Math.max(classes - sessions.length, 0);
    return `${iso}: ${flagged} غیبت/تأخیر در ${period.name}، ${notified} اعلان برای اولیا، ${missing} کلاس بدون ثبت حضور`;
  }

  /**
   * P1-2. Turns the `atRisk` list into work the deputy owns. One request per student
   * per month: re-running the scan tops up the absence count on an open request rather
   * than opening a second one, and a request that is already held is left alone.
   */
  async generateParentMeetings(month?: string) {
    const { atRisk, threshold, monthKey } = await this.analytics(month);
    const links = await this.parentLinks();
    const admins = await this.attendanceAdmins();
    let created = 0;
    let updated = 0;
    for (const student of atRisk) {
      const existing = await this.prisma.parentMeetingRequest.findUnique({
        where: {
          studentId_monthKey: { studentId: student.studentId, monthKey },
        },
      });
      if (existing) {
        if (
          existing.status === ParentMeetingStatus.REQUESTED ||
          existing.status === ParentMeetingStatus.SCHEDULED
        ) {
          await this.prisma.parentMeetingRequest.update({
            where: { id: existing.id },
            data: { absenceCount: student.count, threshold },
          });
          updated += 1;
        }
        continue;
      }
      const parents = links.get(student.studentId) ?? [];
      const request = await this.prisma.parentMeetingRequest.create({
        data: {
          studentId: student.studentId,
          parentId: parents[0] ?? null,
          monthKey,
          absenceCount: student.count,
          threshold,
        },
      });
      created += 1;
      const body = `${student.count} روز غیبت در ${monthKey} (حد مجاز: ${threshold})`;
      for (const parentId of parents) {
        await this.notifications.publish({
          userId: parentId,
          type: 'attendance.parent-meeting',
          title: `درخواست جلسه با اولیای ${student.studentName}`,
          body,
          link: '/attendance',
          dedupeKey: `parent-meeting:${request.id}:${parentId}`,
          channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
        });
      }
      for (const adminId of admins) {
        await this.notifications.publish({
          userId: adminId,
          type: 'attendance.parent-meeting',
          title: `جلسه اولیا لازم است: ${student.studentName}`,
          body,
          link: '/attendance',
          dedupeKey: `parent-meeting:${request.id}:staff:${adminId}`,
        });
      }
    }
    return { created, updated, monthKey, threshold };
  }

  async parentMeetings(actor: AuthenticatedUser, status?: ParentMeetingStatus) {
    const where: Record<string, unknown> = status ? { status } : {};
    if (actor.role === Role.STUDENT) where['studentId'] = actor.id;
    if (actor.role === Role.PARENT)
      where['studentId'] = { in: await this.childIds(actor.id) };
    if (actor.role === Role.TEACHER)
      throw new ForbiddenException('جلسات اولیا در اختیار معاونت است');
    return this.prisma.parentMeetingRequest.findMany({
      where,
      include: {
        student: { select: { id: true, fullName: true } },
        parent: { select: { id: true, fullName: true } },
        handledBy: { select: { fullName: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 200,
    });
  }

  async updateParentMeeting(
    id: string,
    body: ParentMeetingUpdateDto,
    actor: AuthenticatedUser,
  ) {
    const request = await this.prisma.parentMeetingRequest.findUnique({
      where: { id },
      include: { student: { select: { fullName: true } } },
    });
    if (!request) throw new NotFoundException('درخواست جلسه پیدا نشد');
    const status = body.status ?? request.status;
    const scheduledAt = body.scheduledAt
      ? new Date(body.scheduledAt)
      : request.scheduledAt;
    if (body.scheduledAt && Number.isNaN(scheduledAt?.getTime()))
      throw new BadRequestException('زمان جلسه نامعتبر است');
    if (status === ParentMeetingStatus.SCHEDULED && !scheduledAt)
      throw new BadRequestException(
        'برای زمان‌بندی جلسه، تاریخ و ساعت لازم است',
      );
    if (
      (status === ParentMeetingStatus.HELD ||
        status === ParentMeetingStatus.NOT_HELD) &&
      !(body.minutes ?? request.minutes)
    ) {
      throw new BadRequestException('نتیجه جلسه باید ثبت شود');
    }
    const updated = await this.prisma.parentMeetingRequest.update({
      where: { id },
      data: {
        status,
        scheduledAt: scheduledAt ?? null,
        location: body.location?.trim() ?? request.location,
        minutes: body.minutes?.trim() ?? request.minutes,
        handledById: actor.id,
      },
    });
    if (
      status === ParentMeetingStatus.SCHEDULED &&
      updated.parentId &&
      scheduledAt
    ) {
      await this.notifications.publish({
        userId: updated.parentId,
        type: 'attendance.parent-meeting',
        title: `زمان جلسه با اولیای ${request.student.fullName}`,
        body: `${scheduledAt.toISOString().slice(0, 16).replace('T', ' ')}${updated.location ? ` - ${updated.location}` : ''}`,
        link: '/attendance',
        dedupeKey: `parent-meeting:${id}:scheduled`,
        channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
      });
    }
    return updated;
  }

  /** Today in the school's timezone — the container runs on UTC, the school does not. */
  private localClock(now = new Date()): {
    iso: string;
    date: Date;
    minuteOfDay: number;
  } {
    const zone = this.config.get<string>('SCHOOL_TIMEZONE', 'Asia/Tehran');
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const get = (type: string) =>
      parts.find((p) => p.type === type)?.value ?? '00';
    const iso = `${get('year')}-${get('month')}-${get('day')}`;
    const hour = Number(get('hour')) % 24;
    const minute = Number(get('minute'));
    return {
      iso,
      date: new Date(`${iso}T00:00:00.000Z`),
      minuteOfDay: hour * 60 + minute,
    };
  }

  private today(now = new Date()): Date {
    return this.localClock(now).date;
  }

  /** student id → parent ids, from the one `parent_students` scan both jobs need. */
  private async parentLinks(): Promise<Map<string, string[]>> {
    const rows = await this.prisma.appRecord.findMany({
      where: { sourceTable: 'public.parent_students' },
    });
    const links = new Map<string, string[]>();
    for (const row of rows) {
      const payload = row.payload as Record<string, unknown>;
      const studentId = String(payload['student_id']);
      links.set(studentId, [
        ...(links.get(studentId) ?? []),
        String(payload['parent_id']),
      ]);
    }
    return links;
  }

  private async attendanceAdmins(): Promise<string[]> {
    const rows = await this.prisma.user.findMany({
      where: { isActive: true, role: { in: [Role.ADMIN, Role.SUPER_ADMIN] } },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  private session(id: string) {
    return this.prisma.attendanceSession.findUnique({
      where: { id },
      include: {
        period: true,
        records: {
          include: {
            student: { select: { id: true, fullName: true } },
            excuse: true,
          },
        },
      },
    });
  }

  private async ensureClassAccess(classId: string, actor: AuthenticatedUser) {
    const row = await this.prisma.appRecord.findFirst({
      where: { sourceTable: 'public.classes', sourceId: classId },
    });
    if (!row) throw new NotFoundException('کلاس پیدا نشد');
    if (
      actor.role === Role.TEACHER &&
      !(await teacherClassIds(this.prisma, actor.id)).has(classId)
    )
      throw new ForbiddenException('این کلاس به شما تخصیص داده نشده است');
  }

  private async classStudentIds(classId: string): Promise<Set<string>> {
    const rows = await this.prisma.user.findMany({
      where: { classId, role: Role.STUDENT },
      select: { id: true },
    });
    return new Set(rows.map((row) => row.id));
  }

  private async childIds(parentId: string): Promise<string[]> {
    const rows = await this.prisma.appRecord.findMany({
      where: { sourceTable: 'public.parent_students' },
    });
    return rows
      .map((row) => row.payload as Record<string, unknown>)
      .filter((row) => row['parent_id'] === parentId)
      .map((row) => String(row['student_id']));
  }

  async syncParentNotifications(
    sessionId: string,
    classId: string,
    date: Date,
  ) {
    const [records, session, links, classRow] = await Promise.all([
      this.prisma.attendanceRecord.findMany({
        where: { sessionId },
        include: { student: { select: { fullName: true } } },
      }),
      this.prisma.attendanceSession.findUnique?.({
        where: { id: sessionId },
        select: { periodId: true, period: { select: { name: true } } },
      }) ?? Promise.resolve(null),
      this.parentLinks(),
      this.prisma.appRecord.findFirst({
        where: { sourceTable: 'public.classes', sourceId: classId },
      }),
    ]);
    const className = String(
      (classRow?.payload as Record<string, unknown> | undefined)?.['name'] ??
        'کلاس',
    );
    const periodId = session?.periodId ?? null;
    const periodName = session?.period?.name?.trim() || null;
    const dateIso = date.toISOString().slice(0, 10);
    const body = periodName
      ? `${className} - ${periodName} - ${dateIso}`
      : `${className} - ${dateIso}`;
    for (const record of records) {
      const parents = links.get(record.studentId) ?? [];
      for (const parentId of parents) {
        const dedupeKey = periodId
          ? `attendance:${sessionId}:${periodId}:${record.id}:${parentId}`
          : `attendance:${sessionId}:${record.id}:${parentId}`;
        const legacyDedupeKey = `attendance:${record.id}:${parentId}`;
        if (
          record.status === AttendanceStatus.ABSENT ||
          record.status === AttendanceStatus.LATE
        ) {
          const status =
            record.status === AttendanceStatus.ABSENT ? 'غیبت' : 'تأخیر';
          await this.notifications.publish({
            userId: parentId,
            type: 'attendance',
            title: `${status} ${record.student.fullName}`,
            body,
            link: '/attendance',
            dedupeKey,
            channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
          });
        } else {
          await this.notifications.revoke(dedupeKey);
          if (legacyDedupeKey !== dedupeKey) {
            await this.notifications.revoke(legacyDedupeKey);
          }
        }
      }
    }
  }

  private date(value: string): Date {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
      throw new BadRequestException('تاریخ نامعتبر است');
    const date = new Date(`${value}T00:00:00.000Z`);
    if (
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value
    )
      throw new BadRequestException('تاریخ نامعتبر است');
    return date;
  }
}

export function normalizePersianSearch(value?: string | null): string {
  return (value ?? '')
    .trim()
    .replaceAll('ي', 'ی')
    .replaceAll('ك', 'ک')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Excusing an absence is the school office's decision, never a teacher's — and the
 * office is the deputies too (`STAFF`), who are the ones actually handed the note.
 */
export function canExcuse(actor: AuthenticatedUser): boolean {
  return (
    actor.role === Role.ADMIN ||
    actor.role === Role.SUPER_ADMIN ||
    actor.role === Role.STAFF
  );
}

/**
 * The records a roll-call may write. A teacher may not mark anyone EXCUSED,
 * and their roll-call leaves a record an administrator already excused as it
 * is — re-taking the register must not quietly undo the office's decision.
 */
export function writableRecords<
  T extends { studentId: string; status: AttendanceStatus },
>(
  records: T[],
  saved: { studentId: string; status: AttendanceStatus }[],
  actor: AuthenticatedUser,
): T[] {
  if (canExcuse(actor)) return records;
  const excused = new Set(
    saved
      .filter((row) => row.status === AttendanceStatus.EXCUSED)
      .map((row) => row.studentId),
  );
  if (
    records.some(
      (record) =>
        record.status === AttendanceStatus.EXCUSED &&
        !excused.has(record.studentId),
    )
  ) {
    throw new ForbiddenException(
      'موجه کردن غیبت فقط در اختیار مدیران مدرسه است',
    );
  }
  return records.filter((record) => !excused.has(record.studentId));
}
