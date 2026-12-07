import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import {
  AttachmentOwnerType,
  GradeKind,
  NotificationChannel,
  Role,
} from '../../generated/prisma/enums';
import { AttachmentsService } from '../attachments/attachments.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  AttachRubricDto,
  GradeSubmissionDto,
  RubricDto,
  SubmitAssignmentDto,
} from './assignments.dto';

/** The `public.assignments` app record, which is all an assignment still is. */
interface AssignmentRecord {
  id: string;
  classId: string;
  subjectId: string | null;
  teacherId: string | null;
  title: string;
  dueDate: string | null;
}

/** Default marking scale when a teacher types a bare score and nothing else. */
const DEFAULT_MAX_SCORE = 20;

@Injectable()
export class AssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly attachments: AttachmentsService,
  ) {}

  async submit(
    assignmentId: string,
    body: SubmitAssignmentDto,
    actor: AuthenticatedUser,
  ) {
    if (actor.role !== Role.STUDENT)
      throw new ForbiddenException(
        'تنها دانش‌آموز می‌تواند پاسخ تکلیف را ثبت کند',
      );
    const assignment = await this.assignment(assignmentId);
    const members = await this.classStudentIds(assignment.classId);
    if (!members.has(actor.id))
      throw new ForbiddenException('این تکلیف برای کلاس شما نیست');
    if (!body.text?.trim() && !body.attachments?.length)
      throw new BadRequestException('پاسخ تکلیف خالی است');

    const existing = await this.prisma.assignmentSubmission.findUnique({
      where: { assignmentId_studentId: { assignmentId, studentId: actor.id } },
      include: { grade: true },
    });
    if (existing?.grade)
      throw new BadRequestException(
        'این پاسخ نمره خورده است و قابل تغییر نیست',
      );

    const isLate = this.isLate(assignment.dueDate);
    const submission = await this.prisma.assignmentSubmission.upsert({
      where: { assignmentId_studentId: { assignmentId, studentId: actor.id } },
      create: {
        assignmentId,
        studentId: actor.id,
        text: body.text?.trim() || null,
        isLate,
      },
      // `isLate` is not recomputed: it records when the student actually answered.
      update: { text: body.text?.trim() || null, submittedAt: new Date() },
    });
    const attachments = await this.attachments.replace(
      AttachmentOwnerType.ASSIGNMENT_SUBMISSION,
      submission.id,
      body.attachments ?? [],
      actor.id,
    );
    // The overdue reminder no longer holds — withdraw it rather than leaving a nag.
    await this.notifications.revoke(this.overdueKey(assignmentId, actor.id));
    for (const parentId of await this.parentsOf(actor.id)) {
      await this.notifications.revoke(this.overdueKey(assignmentId, parentId));
    }
    return { ...submission, attachments };
  }

  /** Everything the marking screen needs: the roll of the class, answered or not. */
  async submissions(assignmentId: string, actor: AuthenticatedUser) {
    const assignment = await this.assignment(assignmentId);
    const canMark = this.canMark(assignment, actor);
    const rows = await this.prisma.assignmentSubmission.findMany({
      where: {
        assignmentId,
        ...(canMark
          ? {}
          : { studentId: { in: await this.visibleStudentIds(actor) } }),
      },
      include: {
        student: { select: { id: true, fullName: true } },
        grade: {
          include: { criteria: true, gradedBy: { select: { fullName: true } } },
        },
      },
      orderBy: { student: { fullName: 'asc' } },
    });
    const files = await this.attachments.listMany(
      AttachmentOwnerType.ASSIGNMENT_SUBMISSION,
      rows.map((row) => row.id),
    );
    const submissions = rows.map((row) => ({
      ...row,
      attachments: files.get(row.id) ?? [],
    }));
    if (!canMark)
      return {
        assignment,
        rubric: await this.rubricFor(assignmentId),
        submissions,
        missing: [],
      };

    const answered = new Set(submissions.map((row) => row.studentId));
    const missing = (await this.classStudents(assignment.classId)).filter(
      (student) => !answered.has(student.id),
    );
    return {
      assignment,
      rubric: await this.rubricFor(assignmentId),
      submissions,
      missing,
    };
  }

  /**
   * The student's (or parent's) own list. A purpose-built endpoint rather than the
   * data gateway: `assignments` is readable there only with `manage_assignments`, so
   * a student reading the table directly is a 403 — see `data.service.ts`.
   */
  async myAssignments(actor: AuthenticatedUser) {
    const studentIds = await this.visibleStudentIds(actor);
    if (!studentIds.length) return [];
    const [assignments, students] = await Promise.all([
      this.allAssignments(),
      this.prisma.user.findMany({
        where: { id: { in: studentIds } },
        select: { id: true, fullName: true, classId: true },
      }),
    ]);
    const submissions = await this.prisma.assignmentSubmission.findMany({
      where: { studentId: { in: studentIds } },
      include: { grade: { include: { criteria: true } } },
    });
    const files = await this.attachments.listMany(
      AttachmentOwnerType.ASSIGNMENT_SUBMISSION,
      submissions.map((row) => row.id),
    );

    const rows = [];
    for (const student of students) {
      for (const assignment of assignments) {
        if (student.classId !== assignment.classId) continue;
        const submission =
          submissions.find(
            (row) =>
              row.assignmentId === assignment.id &&
              row.studentId === student.id,
          ) ?? null;
        rows.push({
          assignment,
          student,
          submission: submission
            ? { ...submission, attachments: files.get(submission.id) ?? [] }
            : null,
          overdue: !submission && this.isLate(assignment.dueDate),
        });
      }
    }
    return rows.sort((a, b) =>
      (b.assignment.dueDate ?? '').localeCompare(a.assignment.dueDate ?? ''),
    );
  }

  async grade(
    submissionId: string,
    body: GradeSubmissionDto,
    actor: AuthenticatedUser,
  ) {
    const submission = await this.prisma.assignmentSubmission.findUnique({
      where: { id: submissionId },
      include: { student: { select: { fullName: true } } },
    });
    if (!submission) throw new NotFoundException('پاسخ تکلیف پیدا نشد');
    const assignment = await this.assignment(submission.assignmentId);
    if (!this.canMark(assignment, actor))
      throw new ForbiddenException('این تکلیف به شما تخصیص داده نشده است');

    const marked = body.criteria?.length
      ? await this.rubricScore(submission.assignmentId, body.criteria)
      : this.simpleScore(body);

    const grade = await this.prisma.$transaction(async (tx) => {
      const row = await tx.submissionGrade.upsert({
        where: { submissionId },
        create: {
          submissionId,
          kind: marked.kind,
          score: marked.score,
          maxScore: marked.maxScore,
          feedback: body.feedback?.trim() || null,
          gradedById: actor.id,
        },
        update: {
          kind: marked.kind,
          score: marked.score,
          maxScore: marked.maxScore,
          feedback: body.feedback?.trim() || null,
          gradedById: actor.id,
          gradedAt: new Date(),
        },
      });
      // Re-marking replaces the criterion scores wholesale; a criterion the teacher
      // dropped this time must not survive from the previous attempt.
      await tx.submissionCriterionScore.deleteMany({
        where: { gradeId: row.id },
      });
      for (const criterion of marked.criteria) {
        await tx.submissionCriterionScore.create({
          data: {
            gradeId: row.id,
            criterionId: criterion.criterionId,
            score: criterion.score,
            comment: criterion.comment?.trim() || null,
          },
        });
      }
      return row;
    });

    const body_ = `${assignment.title}: ${marked.score} از ${marked.maxScore}`;
    await this.notifications.publish({
      userId: submission.studentId,
      type: 'assignment.graded',
      title: 'تکلیف شما نمره خورد',
      body: body_,
      link: '/assignments',
      dedupeKey: `assignment:graded:${submissionId}:${submission.studentId}`,
    });
    for (const parentId of await this.parentsOf(submission.studentId)) {
      await this.notifications.publish({
        userId: parentId,
        type: 'assignment.graded',
        title: `نمره تکلیف ${submission.student.fullName}`,
        body: body_,
        link: '/assignments',
        dedupeKey: `assignment:graded:${submissionId}:${parentId}`,
      });
    }
    return grade;
  }

  // ---------------------------------------------------------------- rubrics

  rubrics() {
    return this.prisma.rubric.findMany({
      where: { isActive: true },
      include: { criteria: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { title: 'asc' },
    });
  }

  createRubric(body: RubricDto, actor: AuthenticatedUser) {
    this.assertUniqueOrder(body);
    return this.prisma.rubric.create({
      data: {
        title: body.title.trim(),
        description: body.description?.trim() || null,
        subjectId: body.subjectId ?? null,
        isActive: body.isActive ?? true,
        createdById: actor.id,
        criteria: {
          create: body.criteria.map((item) => ({
            title: item.title.trim(),
            description: item.description?.trim() || null,
            maxScore: item.maxScore,
            sortOrder: item.sortOrder,
          })),
        },
      },
      include: { criteria: { orderBy: { sortOrder: 'asc' } } },
    });
  }

  /**
   * Retire a rubric instead of deleting it: grades given under it still point at its
   * criteria, and dropping those would erase how a mark was reached.
   */
  async retireRubric(id: string) {
    const rubric = await this.prisma.rubric.findUnique({ where: { id } });
    if (!rubric) throw new NotFoundException('کارنامه ارزیابی پیدا نشد');
    return this.prisma.rubric.update({
      where: { id },
      data: { isActive: false },
    });
  }

  async attachRubric(
    assignmentId: string,
    body: AttachRubricDto,
    actor: AuthenticatedUser,
  ) {
    const assignment = await this.assignment(assignmentId);
    if (!this.canMark(assignment, actor))
      throw new ForbiddenException('این تکلیف به شما تخصیص داده نشده است');
    const rubric = await this.prisma.rubric.findFirst({
      where: { id: body.rubricId, isActive: true },
    });
    if (!rubric) throw new NotFoundException('کارنامه ارزیابی فعال پیدا نشد');
    return this.prisma.assignmentRubric.upsert({
      where: { assignmentId },
      create: { assignmentId, rubricId: body.rubricId, attachedById: actor.id },
      update: { rubricId: body.rubricId, attachedById: actor.id },
    });
  }

  // ---------------------------------------------------------------- reports

  /**
   * P2-4. Completion per assignment, and per student within a class — the two
   * questions a teacher actually asks: who is behind, and which task nobody did.
   */
  async report(filter: { classId?: string }, actor: AuthenticatedUser) {
    const assignments = (await this.allAssignments()).filter(
      (row) =>
        (!filter.classId || row.classId === filter.classId) &&
        (actor.role !== Role.TEACHER || row.teacherId === actor.id),
    );
    const submissions = await this.prisma.assignmentSubmission.findMany({
      where: { assignmentId: { in: assignments.map((row) => row.id) } },
      include: {
        grade: { select: { score: true, maxScore: true } },
        student: { select: { id: true, fullName: true } },
      },
    });
    const rosters = new Map<string, { id: string; fullName: string }[]>();
    for (const classId of new Set(assignments.map((row) => row.classId))) {
      rosters.set(classId, await this.classStudents(classId));
    }

    const perAssignment = assignments.map((assignment) => {
      const rows = submissions.filter(
        (row) => row.assignmentId === assignment.id,
      );
      const graded = rows.filter((row) => row.grade);
      const expected = rosters.get(assignment.classId)?.length ?? 0;
      return {
        assignmentId: assignment.id,
        title: assignment.title,
        classId: assignment.classId,
        dueDate: assignment.dueDate,
        expected,
        submitted: rows.length,
        late: rows.filter((row) => row.isLate).length,
        graded: graded.length,
        missing: Math.max(expected - rows.length, 0),
        averagePercent: graded.length
          ? Math.round(
              (graded.reduce((sum, row) => sum + this.percent(row.grade), 0) /
                graded.length) *
                10,
            ) / 10
          : null,
      };
    });

    const perStudent = new Map<
      string,
      {
        studentId: string;
        studentName: string;
        expected: number;
        submitted: number;
        late: number;
        graded: number;
        scoreSum: number;
      }
    >();
    for (const assignment of assignments) {
      for (const student of rosters.get(assignment.classId) ?? []) {
        const row = perStudent.get(student.id) ?? {
          studentId: student.id,
          studentName: student.fullName,
          expected: 0,
          submitted: 0,
          late: 0,
          graded: 0,
          scoreSum: 0,
        };
        row.expected += 1;
        const submission = submissions.find(
          (item) =>
            item.assignmentId === assignment.id &&
            item.studentId === student.id,
        );
        if (submission) {
          row.submitted += 1;
          if (submission.isLate) row.late += 1;
          if (submission.grade) {
            row.graded += 1;
            row.scoreSum += this.percent(submission.grade);
          }
        }
        perStudent.set(student.id, row);
      }
    }

    return {
      assignments: perAssignment.sort((a, b) => b.missing - a.missing),
      students: [...perStudent.values()]
        .map(({ scoreSum, ...row }) => ({
          ...row,
          averagePercent: row.graded
            ? Math.round((scoreSum / row.graded) * 10) / 10
            : null,
        }))
        .sort(
          (a, b) =>
            a.submitted / (a.expected || 1) - b.submitted / (b.expected || 1),
        ),
    };
  }

  /**
   * P2-5. Daily nag for an assignment whose due date has passed with nothing handed
   * in. Deduped per student, so it reads as one standing reminder rather than a new
   * message every morning, and `submit` withdraws it.
   */
  async remindOverdue(windowDays = 14) {
    const now = Date.now();
    const overdue = (await this.allAssignments()).filter((assignment) => {
      if (!assignment.dueDate) return false;
      const due = this.dueMoment(assignment.dueDate);
      return (
        due !== null &&
        due < now &&
        now - due <= windowDays * 24 * 60 * 60 * 1000
      );
    });
    if (!overdue.length) return 'تکلیف عقب‌افتاده‌ای وجود ندارد';

    const submissions = await this.prisma.assignmentSubmission.findMany({
      where: { assignmentId: { in: overdue.map((row) => row.id) } },
      select: { assignmentId: true, studentId: true },
    });
    const answered = new Set(
      submissions.map((row) => `${row.assignmentId}:${row.studentId}`),
    );
    const links = await this.parentLinks();
    let reminded = 0;
    for (const assignment of overdue) {
      for (const student of await this.classStudents(assignment.classId)) {
        if (answered.has(`${assignment.id}:${student.id}`)) continue;
        reminded += 1;
        await this.notifications.publish({
          userId: student.id,
          type: 'assignment.overdue',
          title: `تکلیف تحویل‌نشده: ${assignment.title}`,
          body: `مهلت: ${assignment.dueDate}`,
          link: '/assignments',
          dedupeKey: this.overdueKey(assignment.id, student.id),
        });
        for (const parentId of links.get(student.id) ?? []) {
          await this.notifications.publish({
            userId: parentId,
            type: 'assignment.overdue',
            title: `تکلیف تحویل‌نشده ${student.fullName}`,
            body: `${assignment.title} — مهلت: ${assignment.dueDate}`,
            link: '/assignments',
            dedupeKey: this.overdueKey(assignment.id, parentId),
            channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
          });
        }
      }
    }
    return `${overdue.length} تکلیف عقب‌افتاده، ${reminded} یادآوری`;
  }

  /** Who may see or replace a submission's files — registered with the attachments module. */
  async submissionAccess(submissionId: string, actor: AuthenticatedUser) {
    const submission = await this.prisma.assignmentSubmission.findUnique({
      where: { id: submissionId },
      include: { grade: { select: { id: true } } },
    });
    if (!submission) return { read: false, write: false };
    if (submission.studentId === actor.id)
      return { read: true, write: !submission.grade };
    if (actor.role === Role.PARENT)
      return {
        read: (await this.childIds(actor.id)).includes(submission.studentId),
        write: false,
      };
    const assignment = await this.assignment(submission.assignmentId).catch(
      () => null,
    );
    return {
      read: assignment ? this.canMark(assignment, actor) : false,
      write: false,
    };
  }

  async fileAccess(id: string, actor: AuthenticatedUser) {
    const assignment = await this.assignment(id).catch(() => null);
    if (!assignment) return { read: false, write: false };
    if (this.canMark(assignment, actor)) return { read: true, write: true };
    const members = await this.classStudentIds(assignment.classId);
    return {
      read: (await this.visibleStudentIds(actor)).some((studentId) =>
        members.has(studentId),
      ),
      write: false,
    };
  }

  // ---------------------------------------------------------------- helpers

  private percent(
    grade: { score: Prisma.Decimal; maxScore: Prisma.Decimal } | null,
  ): number {
    if (!grade) return 0;
    const max = Number(grade.maxScore);
    return max > 0 ? (Number(grade.score) / max) * 100 : 0;
  }

  private simpleScore(body: GradeSubmissionDto) {
    if (body.score === undefined)
      throw new BadRequestException(
        'نمره یا ریز نمرات کارنامه ارزیابی لازم است',
      );
    const maxScore = body.maxScore ?? DEFAULT_MAX_SCORE;
    if (body.score > maxScore)
      throw new BadRequestException('نمره از سقف نمره بیشتر است');
    return {
      kind: GradeKind.SIMPLE,
      score: body.score,
      maxScore,
      criteria: [] as {
        criterionId: string;
        score: number;
        comment?: string;
      }[],
    };
  }

  private async rubricScore(
    assignmentId: string,
    criteria: { criterionId: string; score: number; comment?: string }[],
  ) {
    const rubric = await this.rubricFor(assignmentId);
    if (!rubric)
      throw new BadRequestException(
        'برای این تکلیف کارنامه ارزیابی تعیین نشده است',
      );
    const allowed = new Map(
      rubric.criteria.map((row) => [row.id, Number(row.maxScore)]),
    );
    if (criteria.some((row) => !allowed.has(row.criterionId)))
      throw new BadRequestException(
        'معیار ارسالی متعلق به کارنامه این تکلیف نیست',
      );
    for (const row of criteria) {
      const max = allowed.get(row.criterionId) ?? 0;
      if (row.score > max)
        throw new BadRequestException(
          'نمره یکی از معیارها از سقف آن بیشتر است',
        );
    }
    // The total is derived, never taken from the client: two sources for one number
    // is how a rubric mark and its breakdown drift apart.
    return {
      kind: GradeKind.RUBRIC,
      score: criteria.reduce((sum, row) => sum + row.score, 0),
      maxScore: [...allowed.values()].reduce((sum, max) => sum + max, 0),
      criteria,
    };
  }

  private assertUniqueOrder(body: RubricDto) {
    if (
      new Set(body.criteria.map((item) => item.sortOrder)).size !==
      body.criteria.length
    ) {
      throw new BadRequestException('ترتیب معیارها باید یکتا باشد');
    }
  }

  private rubricFor(assignmentId: string) {
    return this.prisma.assignmentRubric
      .findUnique({
        where: { assignmentId },
        include: {
          rubric: { include: { criteria: { orderBy: { sortOrder: 'asc' } } } },
        },
      })
      .then((row) => row?.rubric ?? null);
  }

  /** The office — admins and «کادر مدرسه» — sees and marks every class's work; a teacher their own. */
  private canMark(assignment: AssignmentRecord, actor: AuthenticatedUser) {
    if (
      actor.role === Role.ADMIN ||
      actor.role === Role.SUPER_ADMIN ||
      actor.role === Role.STAFF
    )
      return true;
    return actor.role === Role.TEACHER && assignment.teacherId === actor.id;
  }

  private overdueKey(assignmentId: string, userId: string) {
    return `assignment:overdue:${assignmentId}:${userId}`;
  }

  /** The end of the due day: a task due today is not late until today is over. */
  private dueMoment(dueDate: string): number | null {
    const parsed = new Date(
      dueDate.length <= 10 ? `${dueDate}T23:59:59.999Z` : dueDate,
    );
    return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
  }

  private isLate(dueDate: string | null) {
    if (!dueDate) return false;
    const due = this.dueMoment(dueDate);
    return due !== null && Date.now() > due;
  }

  private async assignment(id: string): Promise<AssignmentRecord> {
    const row = await this.prisma.appRecord.findFirst({
      where: { sourceTable: 'public.assignments', sourceId: id },
    });
    if (!row) throw new NotFoundException('تکلیف پیدا نشد');
    return this.toAssignment(id, row.payload as Record<string, unknown>);
  }

  private async allAssignments(): Promise<AssignmentRecord[]> {
    const rows = await this.prisma.appRecord.findMany({
      where: { sourceTable: 'public.assignments' },
    });
    return rows.map((row) =>
      this.toAssignment(row.sourceId, row.payload as Record<string, unknown>),
    );
  }

  private toAssignment(
    id: string,
    payload: Record<string, unknown>,
  ): AssignmentRecord {
    return {
      id,
      classId: String(payload['class_id'] ?? ''),
      subjectId: payload['subject_id'] ? String(payload['subject_id']) : null,
      teacherId: payload['teacher_id'] ? String(payload['teacher_id']) : null,
      title: String(payload['title'] ?? 'تکلیف'),
      dueDate: payload['due_date'] ? String(payload['due_date']) : null,
    };
  }

  private async classStudents(
    classId: string,
  ): Promise<{ id: string; fullName: string }[]> {
    const ids = [...(await this.classStudentIds(classId))];
    if (!ids.length) return [];
    return this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, fullName: true },
      orderBy: { fullName: 'asc' },
    });
  }

  private async classStudentIds(classId: string): Promise<Set<string>> {
    const rows = await this.prisma.user.findMany({
      where: { classId, role: Role.STUDENT },
      select: { id: true },
    });
    return new Set(rows.map((row) => row.id));
  }

  private async visibleStudentIds(actor: AuthenticatedUser): Promise<string[]> {
    if (actor.role === Role.STUDENT) return [actor.id];
    if (actor.role === Role.PARENT) return this.childIds(actor.id);
    return [];
  }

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

  private async parentsOf(studentId: string): Promise<string[]> {
    return (await this.parentLinks()).get(studentId) ?? [];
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
