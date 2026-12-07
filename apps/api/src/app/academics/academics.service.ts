import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import {
  ExamAttemptStatus,
  PeriodKind,
  Role,
} from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { getCurrentSchoolId } from '../tenant/tenant-context';
import type { ReplaceCurriculumDto, ReplaceScheduleDto } from './academics.dto';
import { teacherClassIds, teachingKey, teachingPairs } from './teaching-scope';

/** A `public.grades` app record — the school's own term marks. */
interface GradeRecord {
  studentId: string;
  subjectId: string;
  classId: string;
  term: string;
  score: number;
  academicYear: string | null;
}

interface AssignmentRecord {
  id: string;
  classId: string;
  subjectId: string | null;
  title: string;
  dueDate: string | null;
}

/** Points on the progress chart are percentages: exams and assignments have
 * different ceilings, and a raw score would put them on incomparable axes. */
interface ProgressPoint {
  month: string;
  source: 'exam' | 'assignment';
  title: string;
  percent: number;
  at: string;
}

@Injectable()
export class AcademicsService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------- P9-9 curriculum

  /**
   * What a class studies, and who teaches each subject.
   *
   * Scoped like everything else here: staff see any class, a student or parent sees
   * only the classes they belong to. A teacher is included by name so the screen — and
   * a family looking at «درس‌های کلاس من» — does not have to resolve ids.
   */
  async curriculum(classId: string | undefined, actor: AuthenticatedUser) {
    const scope = await this.visibleClassIds(actor);
    if (classId && scope !== 'all' && !scope.includes(classId)) {
      throw new ForbiddenException('درس‌های این کلاس برای شما نیست');
    }
    const classIds = classId ? [classId] : scope === 'all' ? undefined : scope;
    return this.prisma.classSubject.findMany({
      where: classIds ? { classId: { in: classIds } } : {},
      include: { teacher: { select: { id: true, fullName: true } } },
      orderBy: [{ subjectName: 'asc' }],
    });
  }

  /** Every class one teacher teaches, and which subject in each — their own timetable's
   * standing half. Used by the teacher's own screens, which have no `manage_classes`. */
  teachingLoad(teacherId: string) {
    return this.prisma.classSubject.findMany({
      where: { teacherId },
      orderBy: [{ subjectName: 'asc' }],
    });
  }

  /**
   * Replace one class's curriculum wholesale — the same shape as `replaceSchedule`,
   * because the screen edits the list as a list.
   *
   * The subject must exist, each subject may appear once (the database says so too),
   * and a named teacher must really be a teacher: putting a student's id in that field
   * would quietly give them a teacher's view of the class through every screen that
   * reads this table.
   */
  private async assertClassInSchool(classId: string): Promise<void> {
    if (!getCurrentSchoolId()) return;
    const exists = await this.prisma.appRecord.findFirst({
      where: { sourceTable: 'public.classes', sourceId: classId },
      select: { sourceId: true },
    });
    if (!exists) {
      throw new NotFoundException('کلاس مورد نظر در این مدرسه یافت نشد');
    }
  }

  async replaceCurriculum(classId: string, body: ReplaceCurriculumDto) {
    await this.assertClassInSchool(classId);
    const subjectIds = body.subjects.map((row) => row.subjectId);
    if (new Set(subjectIds).size !== subjectIds.length) {
      throw new BadRequestException('یک درس دو بار در فهرست آمده است');
    }

    const names = await this.subjectNames(subjectIds);
    const missing = subjectIds.filter((id) => !names.has(id));
    if (missing.length)
      throw new BadRequestException('یکی از درس‌های انتخاب‌شده پیدا نشد');

    const teacherIds = [
      ...new Set(
        body.subjects.flatMap((row) => (row.teacherId ? [row.teacherId] : [])),
      ),
    ];
    if (teacherIds.length) {
      const teachers = await this.prisma.user.findMany({
        where: {
          id: { in: teacherIds },
          role: {
            in: [Role.TEACHER, Role.STAFF, Role.ADMIN, Role.SUPER_ADMIN],
          },
        },
        select: { id: true },
      });
      if (teachers.length !== teacherIds.length) {
        throw new BadRequestException('یکی از افراد انتخاب‌شده معلم نیست');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.classSubject.deleteMany({ where: { classId } });
      for (const row of body.subjects) {
        await tx.classSubject.create({
          data: {
            classId,
            subjectId: row.subjectId,
            subjectName: names.get(row.subjectId) ?? null,
            teacherId: row.teacherId ?? null,
            weeklyHours: row.weeklyHours ?? null,
            note: row.note?.trim() || null,
          },
        });
      }
    });
    return this.curriculumOf(classId);
  }

  /**
   * Where a subject is in use. The «دروس» screen asks before deleting one, and it
   * cannot count for itself: `grades` and `assignments` are `app_records` rows a
   * non-staff account may not read, and the counting has to be the same for everyone
   * who can delete.
   */
  async subjectUsage(subjectId: string) {
    const [curriculum, schedule] = await Promise.all([
      this.prisma.classSubject.count({ where: { subjectId } }),
      this.prisma.weeklyScheduleEntry.count({ where: { subjectId } }),
    ]);
    const records = await this.prisma.appRecord.findMany({
      where: { sourceTable: { in: ['public.grades', 'public.assignments'] } },
    });
    const loose = records.filter(
      (row) =>
        (row.payload as Record<string, unknown>)['subject_id'] === subjectId,
    ).length;
    const exams = await this.prisma.exam.count({ where: { subjectId } });
    return {
      curriculum,
      schedule,
      exams,
      records: loose,
      total: curriculum + schedule + exams + loose,
    };
  }

  private curriculumOf(classId: string) {
    return this.prisma.classSubject.findMany({
      where: { classId },
      include: { teacher: { select: { id: true, fullName: true } } },
      orderBy: [{ subjectName: 'asc' }],
    });
  }

  /** Subject names out of `app_records`, denormalised onto each row at write time. */
  private subjectNames(subjectIds: string[]): Promise<Map<string, string>> {
    return this.recordNames('public.subjects', subjectIds);
  }

  private async recordNames(
    sourceTable: string,
    ids: string[],
  ): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.appRecord.findMany({
      where: { sourceTable, sourceId: { in: ids } },
    });
    return new Map(
      rows.map((row) => [
        row.sourceId,
        String((row.payload as Record<string, unknown>)['name'] ?? '').slice(
          0,
          160,
        ),
      ]),
    );
  }

  /**
   * The lesson repository is the office's: an administrator fills it, the class's
   * students and families read it. A teacher has no part in it.
   */
  async repositoryClasses(actor: AuthenticatedUser) {
    if (actor.role === Role.TEACHER) return [];
    const scope = await this.visibleClassIds(actor);
    const rows = await this.prisma.appRecord.findMany({
      where: { sourceTable: 'public.classes' },
    });
    return rows
      .filter((row) => scope === 'all' || scope.includes(row.sourceId))
      .map((row) => ({
        id: row.sourceId,
        name: String(
          (row.payload as Record<string, unknown>)['name'] ?? 'کلاس',
        ),
      }));
  }

  /**
   * A teacher's classes by the one rule (`teacherClassIds`): homeroom teacher, a
   * timetable cell or the curriculum. Kept apart from the repository, which a
   * teacher has no part in — the class pickers must not go empty with it.
   */
  async teachingClasses(actor: AuthenticatedUser) {
    if (actor.role !== Role.TEACHER) return [];
    const mine = await teacherClassIds(this.prisma, actor.id);
    const rows = await this.prisma.appRecord.findMany({
      where: { sourceTable: 'public.classes' },
    });
    return rows
      .filter((row) => mine.has(row.sourceId))
      .map((row) => ({
        id: row.sourceId,
        name: String(
          (row.payload as Record<string, unknown>)['name'] ?? 'کلاس',
        ),
      }));
  }

  async repositoryAccess(id: string, actor: AuthenticatedUser) {
    const read = (await this.repositoryClasses(actor)).some(
      (row) => row.id === id,
    );
    const write =
      read && (actor.role === Role.ADMIN || actor.role === Role.SUPER_ADMIN);
    return { read, write };
  }

  // ------------------------------------------------------------ P2-10 schedule

  async schedule(classId: string | undefined, actor: AuthenticatedUser) {
    const scope = await this.visibleClassIds(actor);
    const classIds = classId ? [classId] : scope === 'all' ? undefined : scope;
    if (classId && scope !== 'all' && !scope.includes(classId)) {
      throw new ForbiddenException('برنامه این کلاس برای شما نیست');
    }
    const entries = await this.prisma.weeklyScheduleEntry.findMany({
      where: classIds ? { classId: { in: classIds } } : {},
      include: {
        period: true,
        teacher: { select: { id: true, fullName: true } },
      },
      orderBy: [{ weekday: 'asc' }, { period: { sortOrder: 'asc' } }],
    });
    // Subjects are staff-only reference data: a family cannot look the names up itself.
    const names = await this.subjectNames([
      ...new Set(
        entries.flatMap((entry) => (entry.subjectId ? [entry.subjectId] : [])),
      ),
    ]);
    return entries.map((entry) => ({
      ...entry,
      subjectName: entry.subjectId
        ? (names.get(entry.subjectId) ?? null)
        : null,
    }));
  }

  /**
   * A teacher's own week, across every class they teach. Subject and class names
   * come with it: the teacher reads which class, which day, which bell, which
   * subject at a glance, without the school's reference lists.
   */
  async teacherSchedule(teacherId: string) {
    const entries = await this.prisma.weeklyScheduleEntry.findMany({
      where: { teacherId },
      include: { period: true },
      orderBy: [{ weekday: 'asc' }, { period: { sortOrder: 'asc' } }],
    });
    const [subjects, classes] = await Promise.all([
      this.subjectNames([
        ...new Set(
          entries.flatMap((entry) =>
            entry.subjectId ? [entry.subjectId] : [],
          ),
        ),
      ]),
      this.recordNames('public.classes', [
        ...new Set(entries.map((entry) => entry.classId)),
      ]),
    ]);
    return entries.map((entry) => ({
      ...entry,
      subjectName: entry.subjectId
        ? (subjects.get(entry.subjectId) ?? null)
        : null,
      className: classes.get(entry.classId) ?? null,
    }));
  }

  /**
   * Replaces one class's whole timetable. Two conflicts are refused rather than
   * stored: the same slot twice in this class, and a teacher already booked in
   * *another* class at that hour — a double-booked teacher is the one mistake a
   * timetable screen cannot show you.
   */
  async replaceSchedule(classId: string, body: ReplaceScheduleDto) {
    await this.assertClassInSchool(classId);
    const slots = body.entries.map(
      (entry) => `${entry.weekday}:${entry.periodId}`,
    );
    if (new Set(slots).size !== slots.length)
      throw new BadRequestException('برای یک زنگ دو درس ثبت شده است');

    // P9-9. A cell that names a subject but no teacher takes the teacher from the
    // class's curriculum — that is what the curriculum is *for*, and it means the
    // double-booking check below sees the teacher who will actually be standing there.
    const curriculum = await this.prisma.classSubject.findMany({
      where: { classId },
    });
    const teacherOfSubject = new Map(
      curriculum
        .filter((row) => row.teacherId)
        .map((row) => [row.subjectId, row.teacherId as string]),
    );
    body = {
      ...body,
      entries: body.entries.map((entry) => ({
        ...entry,
        teacherId:
          entry.teacherId ??
          (entry.subjectId ? teacherOfSubject.get(entry.subjectId) : undefined),
      })),
    };

    const periodIds = [...new Set(body.entries.map((entry) => entry.periodId))];
    const periods = await this.prisma.schoolPeriod.findMany({
      where: { id: { in: periodIds }, isActive: true },
    });
    if (periods.length !== periodIds.length)
      throw new BadRequestException('یکی از زنگ‌ها فعال نیست');
    if (periods.some((period) => period.kind === PeriodKind.ENTRY)) {
      throw new BadRequestException(
        'ورود به مدرسه زنگ درسی نیست و در برنامهٔ هفتگی نمی‌آید',
      );
    }

    const teacherEntries = body.entries.filter((entry) => entry.teacherId);
    if (teacherEntries.length) {
      const clashes = await this.prisma.weeklyScheduleEntry.findMany({
        where: {
          classId: { not: classId },
          OR: teacherEntries.map((entry) => ({
            teacherId: entry.teacherId,
            weekday: entry.weekday,
            periodId: entry.periodId,
          })),
        },
        include: {
          teacher: { select: { fullName: true } },
          period: { select: { name: true } },
        },
      });
      if (clashes.length) {
        const clash = clashes[0];
        throw new BadRequestException(
          `${clash.teacher?.fullName ?? 'معلم'} در ${clash.period.name} کلاس دیگری دارد`,
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.weeklyScheduleEntry.deleteMany({ where: { classId } });
      for (const entry of body.entries) {
        await tx.weeklyScheduleEntry.create({
          data: {
            classId,
            weekday: entry.weekday,
            periodId: entry.periodId,
            subjectId: entry.subjectId ?? null,
            teacherId: entry.teacherId ?? null,
            note: entry.note?.trim() || null,
          },
        });
      }
    });
    return this.prisma.weeklyScheduleEntry.findMany({
      where: { classId },
      include: {
        period: true,
        teacher: { select: { id: true, fullName: true } },
      },
      orderBy: [{ weekday: 'asc' }, { period: { sortOrder: 'asc' } }],
    });
  }

  // --------------------------------------------------------- P2-12 report card

  /**
   * Monthly and per-term report card for one student: the school's own `Grade` rows
   * per subject and term, plus what the exam and assignment tables now know.
   * Read-only — nothing here is stored, so a corrected mark shows up immediately.
   */
  async reportCard(
    studentId: string,
    actor: AuthenticatedUser,
    academicYear?: string,
  ) {
    await this.assertCanSee(studentId, actor);
    const student = await this.prisma.user.findUnique({
      where: { id: studentId },
      select: { id: true, fullName: true },
    });
    if (!student) throw new NotFoundException('دانش‌آموز پیدا نشد');

    const scope = await this.markScope(actor);
    const grades = (await this.grades()).filter(
      (row) =>
        row.studentId === studentId &&
        (!academicYear || row.academicYear === academicYear) &&
        (!scope || scope.has(teachingKey(row.classId, row.subjectId))),
    );
    const { attempts, submissions } = await this.markedWork(studentId, scope);

    const subjectIds = [
      ...new Set([
        ...grades.map((row) => row.subjectId),
        ...attempts.flatMap((row) =>
          row.exam.subjectId ? [row.exam.subjectId] : [],
        ),
      ]),
    ];
    const subjectNames = await this.subjectNames(subjectIds);
    const subjects = subjectIds.map((subjectId) => {
      const own = grades.filter((row) => row.subjectId === subjectId);
      const examRows = attempts.filter(
        (row) => row.exam.subjectId === subjectId,
      );
      return {
        subjectId,
        subjectName: subjectNames.get(subjectId) ?? null,
        terms: own.map((row) => ({ term: row.term, score: row.score })),
        termAverage: own.length
          ? this.round(
              own.reduce((sum, row) => sum + row.score, 0) / own.length,
            )
          : null,
        examAveragePercent: examRows.length
          ? this.round(
              examRows.reduce(
                (sum, row) => sum + this.percent(row.score, row.maxScore),
                0,
              ) / examRows.length,
            )
          : null,
        examCount: examRows.length,
      };
    });

    const gradedSubmissions = submissions.filter((row) => row.grade);
    return {
      student,
      academicYear: academicYear ?? null,
      subjects,
      months: this.monthly([
        ...this.examPoints(attempts),
        ...this.assignmentPoints(submissions),
      ]),
      assignments: {
        total: submissions.length,
        late: submissions.filter((row) => row.isLate).length,
        graded: gradedSubmissions.length,
        averagePercent: gradedSubmissions.length
          ? this.round(
              gradedSubmissions.reduce(
                (sum, row) =>
                  sum +
                  this.percent(
                    row.grade?.score ?? null,
                    row.grade?.maxScore ?? null,
                  ),
                0,
              ) / gradedSubmissions.length,
            )
          : null,
      },
      exams: {
        marked: attempts.length,
        averagePercent: attempts.length
          ? this.round(
              attempts.reduce(
                (sum, row) => sum + this.percent(row.score, row.maxScore),
                0,
              ) / attempts.length,
            )
          : null,
      },
    };
  }

  // ----------------------------------------------------------- P2-13 progress

  /** Every marked result as a dated percentage, plus the monthly means to plot. */
  async progress(studentId: string, actor: AuthenticatedUser) {
    await this.assertCanSee(studentId, actor);
    const { attempts, submissions } = await this.markedWork(
      studentId,
      await this.markScope(actor),
    );
    const points = [
      ...this.examPoints(attempts),
      ...this.assignmentPoints(submissions),
    ].sort((a, b) => a.at.localeCompare(b.at));
    return { points, months: this.monthly(points) };
  }

  // ----------------------------------------------------------- P2-14 upcoming

  /**
   * What is due next for the caller (or their children): assignments still open and
   * published exams ahead. Staff get their own classes' work instead.
   */
  async upcoming(actor: AuthenticatedUser, days = 30) {
    const now = Date.now();
    const until = now + days * 24 * 60 * 60 * 1000;
    const scope = await this.visibleClassIds(actor);

    const assignments = (await this.assignments())
      .filter((row) => (scope === 'all' ? true : scope.includes(row.classId)))
      .filter((row) => {
        if (!row.dueDate) return false;
        const due = new Date(
          row.dueDate.length <= 10
            ? `${row.dueDate}T23:59:59.999Z`
            : row.dueDate,
        ).getTime();
        return !Number.isNaN(due) && due >= now && due <= until;
      });

    const studentIds =
      actor.role === Role.PARENT
        ? await this.childIds(actor.id)
        : actor.role === Role.STUDENT
          ? [actor.id]
          : [];
    const submitted = studentIds.length
      ? await this.prisma.assignmentSubmission.findMany({
          where: {
            studentId: { in: studentIds },
            assignmentId: { in: assignments.map((row) => row.id) },
          },
          select: { assignmentId: true, studentId: true },
        })
      : [];
    const done = new Set(
      submitted.map((row) => `${row.assignmentId}:${row.studentId}`),
    );

    const exams = await this.prisma.exam.findMany({
      where: {
        scheduledAt: { gte: new Date(now), lte: new Date(until) },
        ...(scope === 'all'
          ? {}
          : { isPublished: true, classId: { in: scope } }),
      },
      select: {
        id: true,
        kind: true,
        title: true,
        classId: true,
        scheduledAt: true,
        durationMinutes: true,
      },
      orderBy: { scheduledAt: 'asc' },
    });

    return {
      assignments: assignments
        .map((row) => ({
          ...row,
          // For a family, "done" is per child; staff see the raw list.
          pendingFor: studentIds.filter(
            (studentId) => !done.has(`${row.id}:${studentId}`),
          ),
        }))
        .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '')),
      exams,
    };
  }

  // ------------------------------------------------------------------ helpers

  private examPoints(
    attempts: {
      score: Prisma.Decimal | null;
      maxScore: Prisma.Decimal | null;
      markedAt: Date | null;
      submittedAt: Date | null;
      exam: { title: string; scheduledAt: Date | null };
    }[],
  ): ProgressPoint[] {
    return attempts.flatMap((row) => {
      const at = row.markedAt ?? row.submittedAt ?? row.exam.scheduledAt;
      if (!at || row.maxScore === null) return [];
      return [
        {
          month: at.toISOString().slice(0, 7),
          source: 'exam' as const,
          title: row.exam.title,
          percent: this.round(this.percent(row.score, row.maxScore)),
          at: at.toISOString(),
        },
      ];
    });
  }

  private assignmentPoints(
    submissions: {
      submittedAt: Date;
      grade: {
        score: Prisma.Decimal;
        maxScore: Prisma.Decimal;
        gradedAt: Date;
      } | null;
    }[],
  ): ProgressPoint[] {
    return submissions.flatMap((row) => {
      if (!row.grade) return [];
      const at = row.grade.gradedAt ?? row.submittedAt;
      return [
        {
          month: at.toISOString().slice(0, 7),
          source: 'assignment' as const,
          title: 'تکلیف',
          percent: this.round(
            this.percent(row.grade.score, row.grade.maxScore),
          ),
          at: at.toISOString(),
        },
      ];
    });
  }

  private monthly(points: ProgressPoint[]) {
    const months = new Map<
      string,
      { month: string; count: number; sum: number }
    >();
    for (const point of points) {
      const row = months.get(point.month) ?? {
        month: point.month,
        count: 0,
        sum: 0,
      };
      row.count += 1;
      row.sum += point.percent;
      months.set(point.month, row);
    }
    return [...months.values()]
      .map((row) => ({
        month: row.month,
        count: row.count,
        averagePercent: this.round(row.sum / row.count),
      }))
      .sort((a, b) => a.month.localeCompare(b.month));
  }

  private percent(
    score: Prisma.Decimal | number | null,
    maxScore: Prisma.Decimal | number | null,
  ): number {
    const max = Number(maxScore ?? 0);
    return max > 0 ? (Number(score ?? 0) / max) * 100 : 0;
  }

  private round(value: number) {
    return Math.round(value * 10) / 10;
  }

  /** Staff may look at anyone; a student at themselves; a parent at their children. */
  /**
   * A family's own grades — a student's, or every child of a parent. The generic
   * `/data/query` gateway refuses `grades` to anyone without `manage_grades`, which is
   * right for the table and left the «نمرات» screen empty for exactly the people it
   * was built for; this is the scoped read it needed.
   */
  async myGrades(actor: AuthenticatedUser) {
    const studentIds =
      actor.role === Role.STUDENT
        ? [actor.id]
        : actor.role === Role.PARENT
          ? await this.childIds(actor.id)
          : [];
    if (!studentIds.length) return [];
    const records = await Promise.all(
      ['public.grades', 'public.monthly_grades'].map((sourceTable) =>
        this.prisma.appRecord.findMany({ where: { sourceTable } }),
      ),
    );
    const rows = records
      .flat()
      .map((row) => row.payload as Record<string, unknown>)
      .filter((row) => studentIds.includes(String(row['student_id'] ?? '')));
    const [names, students] = await Promise.all([
      this.subjectNames([
        ...new Set(rows.map((row) => String(row['subject_id'] ?? ''))),
      ]),
      this.prisma.user.findMany({
        where: { id: { in: studentIds } },
        select: { id: true, fullName: true },
      }),
    ]);
    const studentName = new Map(
      students.map((student) => [student.id, student.fullName]),
    );
    return rows
      .map((row) => ({
        id: String(row['id'] ?? ''),
        student_id: String(row['student_id'] ?? ''),
        student_name: studentName.get(String(row['student_id'] ?? '')) ?? null,
        subject_id: String(row['subject_id'] ?? ''),
        subject_name: names.get(String(row['subject_id'] ?? '')) ?? null,
        class_id: row['class_id'] ? String(row['class_id']) : null,
        term: String(row['term'] ?? ''),
        ...(typeof row['month'] === 'string'
          ? {
              month: row['month'],
              assessment_slot: Number(row['assessment_slot']),
            }
          : {}),
        score: Number(row['score'] ?? 0),
        note: row['note'] ? String(row['note']) : null,
        created_at: String(row['created_at'] ?? ''),
      }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  /**
   * Whose marks the caller may read. A teacher reads only the subjects they
   * teach in each class (P10-5) — on the report card and the progress chart
   * exactly as in the gradebook, or the restriction would be one click deep.
   */
  private async markScope(
    actor: AuthenticatedUser,
  ): Promise<Set<string> | null> {
    // Staff are scoped the same way, which for someone who teaches nothing is no
    // marks at all — the same answer the gradebook gives them.
    return actor.role === Role.TEACHER || actor.role === Role.STAFF
      ? teachingPairs(this.prisma, actor.id)
      : null;
  }

  /** A student's marked exams and assignments, narrowed to what `scope` admits (`null`: all). */
  private async markedWork(studentId: string, scope: Set<string> | null) {
    const [attempts, submissions, assignments] = await Promise.all([
      this.prisma.examAttempt.findMany({
        where: { studentId, status: ExamAttemptStatus.MARKED },
        include: {
          exam: {
            select: {
              title: true,
              classId: true,
              classIds: true,
              subjectId: true,
              scheduledAt: true,
            },
          },
        },
      }),
      this.prisma.assignmentSubmission.findMany({
        where: { studentId },
        include: {
          grade: { select: { score: true, maxScore: true, gradedAt: true } },
        },
      }),
      scope ? this.assignments() : Promise.resolve([]),
    ]);
    if (!scope) return { attempts, submissions };
    const assignment = new Map(assignments.map((row) => [row.id, row]));
    return {
      attempts: attempts.filter((row) =>
        (row.exam.classIds.length
          ? row.exam.classIds
          : [row.exam.classId]
        ).some((classId) =>
          scope.has(teachingKey(classId, row.exam.subjectId)),
        ),
      ),
      submissions: submissions.filter((row) => {
        const owner = assignment.get(row.assignmentId);
        return (
          !!owner && scope.has(teachingKey(owner.classId, owner.subjectId))
        );
      }),
    };
  }

  private async assertCanSee(studentId: string, actor: AuthenticatedUser) {
    if (actor.role === Role.STUDENT && actor.id !== studentId)
      throw new ForbiddenException('فقط کارنامه خودتان را می‌بینید');
    if (
      actor.role === Role.PARENT &&
      !(await this.childIds(actor.id)).includes(studentId)
    ) {
      throw new ForbiddenException('این دانش‌آموز فرزند شما نیست');
    }
  }

  private async grades(): Promise<GradeRecord[]> {
    const rows = await this.prisma.appRecord.findMany({
      where: { sourceTable: 'public.grades' },
    });
    return rows.map((row) => {
      const payload = row.payload as Record<string, unknown>;
      return {
        studentId: String(payload['student_id'] ?? ''),
        subjectId: String(payload['subject_id'] ?? ''),
        classId: String(payload['class_id'] ?? ''),
        term: String(payload['term'] ?? ''),
        score: Number(payload['score'] ?? 0),
        academicYear: payload['academic_year']
          ? String(payload['academic_year'])
          : null,
      };
    });
  }

  private async assignments(): Promise<AssignmentRecord[]> {
    const rows = await this.prisma.appRecord.findMany({
      where: { sourceTable: 'public.assignments' },
    });
    return rows.map((row) => {
      const payload = row.payload as Record<string, unknown>;
      return {
        id: row.sourceId,
        classId: String(payload['class_id'] ?? ''),
        subjectId: payload['subject_id'] ? String(payload['subject_id']) : null,
        title: String(payload['title'] ?? 'تکلیف'),
        dueDate: payload['due_date'] ? String(payload['due_date']) : null,
      };
    });
  }

  private async visibleClassIds(
    actor: AuthenticatedUser,
  ): Promise<'all' | string[]> {
    if (actor.role !== Role.STUDENT && actor.role !== Role.PARENT) return 'all';
    const studentIds =
      actor.role === Role.PARENT ? await this.childIds(actor.id) : [actor.id];
    const rows = await this.prisma.user.findMany({
      where: { id: { in: studentIds } },
      select: { classId: true },
    });
    return rows.flatMap((row) => (row.classId ? [row.classId] : []));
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
}
