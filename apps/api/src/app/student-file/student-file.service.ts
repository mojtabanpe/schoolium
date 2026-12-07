import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  AttachmentOwnerType,
  AttendanceStatus,
  ConsentStatus,
  ExamAttemptStatus,
  InvoiceStatus,
  Role,
} from '../../generated/prisma/enums';
import { AttachmentsService } from '../attachments/attachments.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type { EnrollmentEventDto, StudentProfileDto } from './student-file.dto';

export const STUDENT_FILE_PERMISSION = 'manage_students';

@Injectable()
export class StudentFileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attachments: AttachmentsService,
  ) {}

  /**
   * P7-5. The student file is an **aggregator**: attendance, academic, disciplinary,
   * consent and financial history all come from the modules that own them, and nothing
   * here is a second copy.
   *
   * Counselling is deliberately absent. P3-2 makes counselling confidential from
   * management, and a management-facing file that quietly included it would undo that
   * guarantee — the family and the counsellor see those threads in `/counseling`.
   */
  async file(studentId: string, actor: AuthenticatedUser) {
    await this.assertCanSee(studentId, actor);
    const student = await this.prisma.user.findFirst({
      where: { id: studentId, role: Role.STUDENT },
      select: { id: true, fullName: true, email: true, phone: true, isActive: true },
    });
    if (!student) throw new NotFoundException('دانش‌آموز پیدا نشد');

    const [profile, history, attendance, attempts, submissions, behavior, risk, invoices, consents, enrollments] =
      await Promise.all([
        this.prisma.studentProfile.findUnique({ where: { studentId } }),
        this.prisma.enrollmentEvent.findMany({ where: { studentId }, orderBy: { occurredOn: 'desc' } }),
        this.prisma.attendanceRecord.findMany({ where: { studentId }, select: { status: true } }),
        this.prisma.examAttempt.findMany({
          where: { studentId, status: ExamAttemptStatus.MARKED },
          select: { score: true, maxScore: true, exam: { select: { title: true } } },
        }),
        this.prisma.assignmentSubmission.findMany({
          where: { studentId },
          select: { isLate: true, grade: { select: { score: true, maxScore: true } } },
        }),
        this.prisma.behaviorReport.findMany({
          where: { studentId, ...(this.isStaff(actor) ? {} : { sharedAt: { not: null } }) },
          orderBy: { occurredOn: 'desc' },
          take: 50,
        }),
        this.prisma.studentRiskScore.findUnique({ where: { studentId } }),
        this.prisma.invoice.findMany({ where: { studentId, status: { not: InvoiceStatus.CANCELLED } }, include: { payments: true } }),
        this.prisma.consentForm.findMany({ where: { studentId }, include: { activity: { select: { title: true, startsAt: true } } } }),
        this.prisma.activityEnrollment.findMany({ where: { studentId }, include: { activity: { select: { title: true, kind: true, startsAt: true } } } }),
      ]);

    const billed = invoices.reduce((sum, row) => sum + Number(row.amount), 0);
    const paid = invoices.reduce((sum, row) => sum + row.payments.reduce((inner, p) => inner + Number(p.amount), 0), 0);
    const gradedSubmissions = submissions.filter((row) => row.grade);

    return {
      student,
      profile,
      history,
      documents: await this.attachments.list(AttachmentOwnerType.STUDENT_DOCUMENT, studentId),
      attendance: {
        total: attendance.length,
        present: attendance.filter((row) => row.status === AttendanceStatus.PRESENT).length,
        absent: attendance.filter((row) => row.status === AttendanceStatus.ABSENT).length,
        late: attendance.filter((row) => row.status === AttendanceStatus.LATE).length,
        excused: attendance.filter((row) => row.status === AttendanceStatus.EXCUSED).length,
      },
      academic: {
        examsMarked: attempts.length,
        examAveragePercent: this.mean(attempts.map((row) => this.percent(Number(row.score ?? 0), Number(row.maxScore ?? 0)))),
        assignmentsSubmitted: submissions.length,
        assignmentsLate: submissions.filter((row) => row.isLate).length,
        assignmentAveragePercent: this.mean(
          gradedSubmissions.map((row) => this.percent(Number(row.grade?.score ?? 0), Number(row.grade?.maxScore ?? 0))),
        ),
      },
      behavior,
      risk,
      finance: { billed, paid, outstanding: billed - paid, invoices: invoices.length },
      activities: enrollments.map((row) => ({ ...row, activity: row.activity })),
      consents: consents.map((row) => ({
        id: row.id,
        status: row.status,
        activity: row.activity,
        signedName: row.status === ConsentStatus.PENDING ? null : row.signedName,
      })),
    };
  }

  /** P7-1 + P7-2. Upsert, because a file is edited over years, not created once. */
  async saveProfile(studentId: string, body: StudentProfileDto) {
    const student = await this.prisma.user.findFirst({ where: { id: studentId, role: Role.STUDENT } });
    if (!student) throw new NotFoundException('دانش‌آموز پیدا نشد');
    const data = {
      ...body,
      birthDate: body.birthDate ? this.date(body.birthDate) : undefined,
    };
    return this.prisma.studentProfile.upsert({
      where: { studentId },
      create: { studentId, ...data },
      update: data,
    });
  }

  /** P7-4. Append-only: the history is the school's account of what happened. */
  addEvent(studentId: string, body: EnrollmentEventDto, actor: AuthenticatedUser) {
    return this.prisma.enrollmentEvent.create({
      data: {
        studentId,
        kind: body.kind,
        academicYear: body.academicYear?.trim() || null,
        classId: body.classId ?? null,
        otherSchool: body.otherSchool?.trim() || null,
        occurredOn: this.date(body.occurredOn),
        note: body.note?.trim() || null,
        recordedById: actor.id,
      },
    });
  }

  /** P7-3. Who may read or add a document on a student's file. */
  async documentAccess(studentId: string, actor: AuthenticatedUser) {
    if (actor.permissions.includes(STUDENT_FILE_PERMISSION) || actor.role === Role.SUPER_ADMIN) {
      return { read: true, write: true };
    }
    if (actor.id === studentId) return { read: true, write: false };
    if (actor.role === Role.PARENT) {
      const own = (await this.childIds(actor.id)).includes(studentId);
      return { read: own, write: own };
    }
    return { read: false, write: false };
  }

  // ------------------------------------------------------------------ helpers

  /**
   * The file carries health and identity data, so a teacher is not admitted: they get
   * what they need through attendance, assignments and exams instead.
   */
  private async assertCanSee(studentId: string, actor: AuthenticatedUser) {
    if (actor.role === Role.SUPER_ADMIN || actor.permissions.includes(STUDENT_FILE_PERMISSION)) return;
    if (actor.role === Role.STUDENT && actor.id === studentId) return;
    if (actor.role === Role.PARENT && (await this.childIds(actor.id)).includes(studentId)) return;
    throw new ForbiddenException('به پرونده این دانش‌آموز دسترسی ندارید');
  }

  private isStaff(actor: AuthenticatedUser) {
    return actor.role !== Role.STUDENT && actor.role !== Role.PARENT;
  }

  private percent(score: number, maxScore: number) {
    return maxScore > 0 ? (score / maxScore) * 100 : 0;
  }

  private mean(values: number[]) {
    return values.length ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10 : null;
  }

  private date(value: string) {
    const parsed = new Date(value.length <= 10 ? `${value}T00:00:00.000Z` : value);
    if (Number.isNaN(parsed.getTime())) throw new BadRequestException('تاریخ نامعتبر است');
    return parsed;
  }

  private async childIds(parentId: string): Promise<string[]> {
    const rows = await this.prisma.appRecord.findMany({ where: { sourceTable: 'public.parent_students' } });
    return rows
      .map((row) => row.payload as Record<string, unknown>)
      .filter((row) => row['parent_id'] === parentId)
      .map((row) => String(row['student_id']));
  }
}
