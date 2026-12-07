import { Injectable } from '@nestjs/common';
import { AttendanceStatus, ExamAttemptStatus, NotificationChannel, PeriodKind, Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type { ClassRecord, GradeRecord, Result, RiskFactors, SubjectRecord } from './analytics.types';

/** The school's own term marks are out of 20; everything else carries its own ceiling. */
const GRADE_MAX = 20;

/** Weights for the risk score (P4-4). They add up to 100 so the score reads as a
 * percentage of "how much attention does this student need", not an arbitrary index. */
const RISK_WEIGHTS = { absence: 35, trend: 25, assignments: 30, behavior: 10 };

const RISK_BANDS = { HIGH: 60, MEDIUM: 30 };

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * P4-1. Which subject is hardest, and which class is struggling with it. Ranked by
   * the mean of every marked result in that subject — term grades, exams and marked
   * assignments alike, all as percentages.
   */
  async subjectDifficulty() {
    const [results, subjects, classes] = await Promise.all([this.results(), this.subjects(), this.classes()]);
    const bySubject = this.group(results.filter((row) => row.subjectId), (row) => row.subjectId as string);
    const byPair = this.group(
      results.filter((row) => row.subjectId && row.classId),
      (row) => `${row.subjectId}:${row.classId}`,
    );

    const subjectRows = [...bySubject.entries()].map(([subjectId, rows]) => ({
      subjectId,
      subjectName: subjects.get(subjectId)?.name ?? subjectId,
      averagePercent: this.mean(rows.map((row) => row.percent)),
      sampleSize: rows.length,
      failingShare: this.share(rows, (row) => row.percent < 50),
    }));

    const reinforcement = [...byPair.entries()]
      .map(([key, rows]) => {
        const [subjectId, classId] = key.split(':');
        return {
          subjectId,
          subjectName: subjects.get(subjectId)?.name ?? subjectId,
          classId,
          className: classes.get(classId)?.name ?? classId,
          averagePercent: this.mean(rows.map((row) => row.percent)),
          sampleSize: rows.length,
          // A class is behind when it trails the school on that same subject.
          gapToSubjectMean: this.round(
            this.mean(rows.map((row) => row.percent)) -
              (subjectRows.find((row) => row.subjectId === subjectId)?.averagePercent ?? 0),
          ),
        };
      })
      // Two results are noise, not a signal — do not send a teacher after a rounding error.
      .filter((row) => row.sampleSize >= 3)
      .sort((a, b) => a.gapToSubjectMean - b.gapToSubjectMean);

    return {
      subjects: subjectRows.sort((a, b) => a.averagePercent - b.averagePercent),
      needsReinforcement: reinforcement.slice(0, 20),
    };
  }

  /**
   * P4-2. The same measure across classes, subjects and teachers, side by side.
   *
   * The per-teacher ranking is for management only. `view_reports` is held by
   * teachers too, so returning it to everyone would hand every teacher a league
   * table of their colleagues through the side door, while `GET /analytics/teachers`
   * is properly ADMIN-gated.
   */
  async comparison(actor: AuthenticatedUser, month?: string) {
    const [results, classes, subjects, attendance] = await Promise.all([
      this.results(),
      this.classes(),
      this.subjects(),
      this.attendanceByClass(month),
    ]);
    const teachers = await this.teacherNames([...new Set(results.flatMap((row) => (row.teacherId ? [row.teacherId] : [])))]);

    return {
      classes: [...this.group(results.filter((row) => row.classId), (row) => row.classId as string).entries()]
        .map(([classId, rows]) => ({
          classId,
          className: classes.get(classId)?.name ?? classId,
          averagePercent: this.mean(rows.map((row) => row.percent)),
          sampleSize: rows.length,
          attendanceRate: attendance.get(classId) ?? null,
        }))
        .sort((a, b) => b.averagePercent - a.averagePercent),
      subjects: [...this.group(results.filter((row) => row.subjectId), (row) => row.subjectId as string).entries()]
        .map(([subjectId, rows]) => ({
          subjectId,
          subjectName: subjects.get(subjectId)?.name ?? subjectId,
          averagePercent: this.mean(rows.map((row) => row.percent)),
          sampleSize: rows.length,
        }))
        .sort((a, b) => b.averagePercent - a.averagePercent),
      teachers: !this.isManagement(actor)
        ? []
        : [...this.group(results.filter((row) => row.teacherId), (row) => row.teacherId as string).entries()]
        .map(([teacherId, rows]) => ({
          teacherId,
          teacherName: teachers.get(teacherId) ?? teacherId,
          averagePercent: this.mean(rows.map((row) => row.percent)),
          sampleSize: rows.length,
        }))
        .sort((a, b) => b.averagePercent - a.averagePercent),
    };
  }

  /**
   * P4-3. What a teacher's own work looks like: how their students score, whether
   * roll-call happens, and how much marking is still owed. Deliberately not a single
   * "performance number" — the inputs are different in kind, and collapsing them into
   * one score would invite ranking staff by an average of unlike things.
   */
  async teacherPerformance() {
    const [results, classes] = await Promise.all([this.results(), this.classes()]);
    const teacherIds = [...new Set([
      ...results.flatMap((row) => (row.teacherId ? [row.teacherId] : [])),
      ...[...classes.values()].flatMap((row) => (row.teacherId ? [row.teacherId] : [])),
    ])];
    const names = await this.teacherNames(teacherIds);

    const [sessions, submissions, attempts] = await Promise.all([
      this.prisma.attendanceSession.findMany({ where: { teacherId: { in: teacherIds } }, include: { records: { select: { status: true } } } }),
      this.prisma.assignmentSubmission.findMany({ include: { grade: { select: { gradedById: true, gradedAt: true } } } }),
      this.prisma.examAttempt.findMany({ include: { exam: { select: { createdById: true } } } }),
    ]);

    return teacherIds
      .map((teacherId) => {
        const own = results.filter((row) => row.teacherId === teacherId);
        const ownSessions = sessions.filter((row) => row.teacherId === teacherId);
        const records = ownSessions.flatMap((row) => row.records);
        const ownAttempts = attempts.filter((row) => row.exam.createdById === teacherId);
        const marked = submissions.filter((row) => row.grade?.gradedById === teacherId);
        return {
          teacherId,
          teacherName: names.get(teacherId) ?? teacherId,
          classes: [...classes.values()].filter((row) => row.teacherId === teacherId).map((row) => row.name),
          averagePercent: this.mean(own.map((row) => row.percent)),
          resultCount: own.length,
          rollCallSessions: ownSessions.length,
          presenceRate: records.length
            ? this.round((records.filter((row) => row.status === AttendanceStatus.PRESENT).length / records.length) * 100)
            : null,
          markedSubmissions: marked.length,
          // The backlog is the honest number: papers sat but not yet given a mark.
          unmarkedExamPapers: ownAttempts.filter((row) => row.status === ExamAttemptStatus.SUBMITTED).length,
        };
      })
      .sort((a, b) => b.resultCount - a.resultCount);
  }

  // ------------------------------------------------------------- P4-4 risk

  /**
   * Recomputes every student's risk score. The score is derived, never accumulated:
   * a student who improves drops back down on the next run, which an incrementing
   * counter would never let them do.
   */
  async computeRisk() {
    const [students, results, attendance, submissions, behavior, previous] = await Promise.all([
      this.prisma.user.findMany({ where: { role: Role.STUDENT, isActive: true }, select: { id: true, fullName: true } }),
      this.results(),
      this.prisma.attendanceRecord.findMany({
        where: { session: { period: { kind: PeriodKind.ENTRY }, date: { gte: new Date(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)) } } },
        select: { studentId: true, status: true, session: { select: { date: true } } },
      }),
      this.prisma.assignmentSubmission.findMany({ select: { studentId: true, assignmentId: true } }),
      this.prisma.behaviorReport.findMany({
        where: { occurredOn: { gte: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000) } },
        select: { studentId: true, severity: true },
      }),
      this.prisma.studentRiskScore.findMany(),
    ]);
    const expected = await this.expectedAssignments();
    const previousById = new Map(previous.map((row) => [row.studentId, row]));

    const scored = students.map((student) => {
      // Risk uses school-entry days. Extra lesson registers must affect neither
      // the numerator nor the denominator, and duplicate entry rows count once.
      const days = new Map<string, boolean>();
      for (const record of attendance.filter((row) => row.studentId === student.id)) {
        const day = record.session.date.toISOString().slice(0, 10);
        days.set(day, days.get(day) === true || record.status === AttendanceStatus.ABSENT);
      }
      const absences = [...days.values()].filter(Boolean).length;
      const absenceRate = days.size ? absences / days.size : 0;

      const own = results
        .filter((row) => row.studentId === student.id && row.at)
        .sort((a, b) => (a.at as Date).getTime() - (b.at as Date).getTime());
      const half = Math.floor(own.length / 2);
      const earlier = own.slice(0, half).map((row) => row.percent);
      const recent = own.slice(half).map((row) => row.percent);
      // A negative trend is a fall; only a fall counts against a student.
      const gradeTrend = earlier.length && recent.length ? this.round(this.mean(recent) - this.mean(earlier)) : 0;

      const expectedCount = expected.get(student.id) ?? 0;
      const handedIn = submissions.filter((row) => row.studentId === student.id).length;
      const assignmentCompletion = expectedCount ? Math.min(handedIn / expectedCount, 1) : 1;
      const behaviorFlags = behavior.filter((row) => row.studentId === student.id).reduce((sum, row) => sum + row.severity, 0);

      const factors: RiskFactors = {
        absenceRate: this.round(absenceRate * 100),
        monthlyAbsences: absences,
        gradeTrend,
        recentAverage: recent.length ? this.mean(recent) : null,
        assignmentCompletion: this.round(assignmentCompletion * 100),
        behaviorFlags,
      };

      const score = Math.round(
        Math.min(absenceRate * 2.5, 1) * RISK_WEIGHTS.absence +
          Math.min(Math.max(-gradeTrend, 0) / 20, 1) * RISK_WEIGHTS.trend +
          (1 - assignmentCompletion) * RISK_WEIGHTS.assignments +
          Math.min(behaviorFlags / 10, 1) * RISK_WEIGHTS.behavior,
      );
      return { student, score: Math.max(0, Math.min(score, 100)), band: this.band(score), factors };
    });

    let alerted = 0;
    for (const row of scored) {
      const before = previousById.get(row.student.id);
      await this.prisma.studentRiskScore.upsert({
        where: { studentId: row.student.id },
        create: { studentId: row.student.id, score: row.score, band: row.band, factors: { ...row.factors }, previousScore: null },
        update: { score: row.score, band: row.band, factors: { ...row.factors }, previousScore: before?.score ?? null, computedAt: new Date() },
      });
      // Alert on *becoming* high risk, not on being it — a standing alert every night
      // is how a real warning gets ignored.
      if (row.band === 'HIGH' && before?.band !== 'HIGH') {
        alerted += 1;
        for (const staffId of await this.staffToAlert()) {
          await this.notifications.publish({
            userId: staffId,
            type: 'analytics.at-risk',
            title: `دانش‌آموز در معرض خطر: ${row.student.fullName}`,
            body: `نمره ریسک ${row.score} — غیبت ${row.factors.absenceRate}٪، تحویل تکالیف ${row.factors.assignmentCompletion}٪`,
            link: '/reports',
            dedupeKey: `risk:${row.student.id}:${row.band}`,
            channels: [NotificationChannel.IN_APP],
          });
        }
        await this.prisma.studentRiskScore.update({ where: { studentId: row.student.id }, data: { alertedAt: new Date() } });
      }
      // Falling out of the band withdraws the standing alert, so the list stays true.
      if (row.band !== 'HIGH' && before?.band === 'HIGH') await this.notifications.revoke(`risk:${row.student.id}:HIGH`);
    }
    return { scored: scored.length, alerted, high: scored.filter((row) => row.band === 'HIGH').length };
  }

  async riskList() {
    const rows = await this.prisma.studentRiskScore.findMany({
      include: { student: { select: { id: true, fullName: true } } },
      orderBy: { score: 'desc' },
      take: 200,
    });
    return rows.map((row) => ({ ...row, trend: row.previousScore === null ? null : row.score - row.previousScore }));
  }

  // ------------------------------------------------------------------ helpers

  private isManagement(actor: AuthenticatedUser) {
    return actor.role === Role.ADMIN || actor.role === Role.SUPER_ADMIN;
  }

  private band(score: number) {
    if (score >= RISK_BANDS.HIGH) return 'HIGH';
    return score >= RISK_BANDS.MEDIUM ? 'MEDIUM' : 'LOW';
  }

  /** How many assignments each student was supposed to hand in. */
  private async expectedAssignments(): Promise<Map<string, number>> {
    const [assignments, students] = await Promise.all([
      this.prisma.appRecord.findMany({ where: { sourceTable: 'public.assignments' } }),
      this.prisma.user.findMany({ where: { role: Role.STUDENT, classId: { not: null } }, select: { id: true, classId: true } }),
    ]);
    const perClass = new Map<string, number>();
    for (const row of assignments) {
      const classId = String((row.payload as Record<string, unknown>)['class_id'] ?? '');
      perClass.set(classId, (perClass.get(classId) ?? 0) + 1);
    }
    const expected = new Map<string, number>();
    for (const student of students) {
      expected.set(student.id, perClass.get(String(student.classId)) ?? 0);
    }
    return expected;
  }

  /**
   * Every marked result in the school as a percentage, tagged with the class, subject
   * and teacher it belongs to. One loader for all four reports, so they can never
   * disagree about what "the average" means.
   */
  private async results(): Promise<Result[]> {
    const [classes, grades, assignments, attempts, submissions] = await Promise.all([
      this.classes(),
      this.grades(),
      this.assignmentIndex(),
      this.prisma.examAttempt.findMany({
        where: { status: ExamAttemptStatus.MARKED },
        include: { exam: { select: { classId: true, subjectId: true, createdById: true, scheduledAt: true } } },
      }),
      this.prisma.assignmentSubmission.findMany({ include: { grade: { select: { score: true, maxScore: true, gradedAt: true } } } }),
    ]);

    const fromGrades: Result[] = grades.map((row) => ({
      studentId: row.studentId,
      classId: row.classId || null,
      subjectId: row.subjectId || null,
      teacherId: classes.get(row.classId)?.teacherId ?? null,
      percent: this.round((row.score / GRADE_MAX) * 100),
      at: null,
      source: 'grade',
    }));

    const fromExams: Result[] = attempts.map((row) => ({
      studentId: row.studentId,
      classId: row.exam.classId,
      subjectId: row.exam.subjectId,
      teacherId: row.exam.createdById,
      percent: this.round(this.percent(Number(row.score ?? 0), Number(row.maxScore ?? 0))),
      at: row.markedAt ?? row.submittedAt ?? row.exam.scheduledAt,
      source: 'exam',
    }));

    const fromAssignments: Result[] = submissions.flatMap((row) => {
      if (!row.grade) return [];
      const assignment = assignments.get(row.assignmentId);
      return [{
        studentId: row.studentId,
        classId: assignment?.classId ?? null,
        subjectId: assignment?.subjectId ?? null,
        teacherId: assignment?.teacherId ?? null,
        percent: this.round(this.percent(Number(row.grade.score), Number(row.grade.maxScore))),
        at: row.grade.gradedAt,
        source: 'assignment',
      }];
    });

    return [...fromGrades, ...fromExams, ...fromAssignments];
  }

  private async attendanceByClass(month?: string): Promise<Map<string, number>> {
    const prefix = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : null;
    const start = prefix ? new Date(`${prefix}-01T00:00:00.000Z`) : new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const end = prefix ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1)) : new Date();
    const sessions = await this.prisma.attendanceSession.findMany({
      where: { date: { gte: start, lt: end } },
      include: { records: { select: { status: true } } },
    });
    const grouped = new Map<string, { present: number; total: number }>();
    for (const session of sessions) {
      const row = grouped.get(session.classId) ?? { present: 0, total: 0 };
      row.present += session.records.filter((record) => record.status === AttendanceStatus.PRESENT).length;
      row.total += session.records.length;
      grouped.set(session.classId, row);
    }
    return new Map([...grouped.entries()].map(([classId, row]) => [classId, row.total ? this.round((row.present / row.total) * 100) : 0]));
  }

  private async classes(): Promise<Map<string, ClassRecord>> {
    const rows = await this.prisma.appRecord.findMany({ where: { sourceTable: 'public.classes' } });
    return new Map(
      rows.map((row) => {
        const payload = row.payload as Record<string, unknown>;
        return [row.sourceId, { id: row.sourceId, name: String(payload['name'] ?? row.sourceId), teacherId: payload['teacher_id'] ? String(payload['teacher_id']) : null }];
      }),
    );
  }

  private async subjects(): Promise<Map<string, SubjectRecord>> {
    const rows = await this.prisma.appRecord.findMany({ where: { sourceTable: 'public.subjects' } });
    return new Map(rows.map((row) => [row.sourceId, { id: row.sourceId, name: String((row.payload as Record<string, unknown>)['name'] ?? row.sourceId) }]));
  }

  private async grades(): Promise<GradeRecord[]> {
    const rows = await this.prisma.appRecord.findMany({ where: { sourceTable: 'public.grades' } });
    return rows.map((row) => {
      const payload = row.payload as Record<string, unknown>;
      return {
        studentId: String(payload['student_id'] ?? ''),
        subjectId: String(payload['subject_id'] ?? ''),
        classId: String(payload['class_id'] ?? ''),
        score: Number(payload['score'] ?? 0),
      };
    });
  }

  private async assignmentIndex(): Promise<Map<string, { classId: string; subjectId: string | null; teacherId: string | null }>> {
    const rows = await this.prisma.appRecord.findMany({ where: { sourceTable: 'public.assignments' } });
    return new Map(
      rows.map((row) => {
        const payload = row.payload as Record<string, unknown>;
        return [row.sourceId, {
          classId: String(payload['class_id'] ?? ''),
          subjectId: payload['subject_id'] ? String(payload['subject_id']) : null,
          teacherId: payload['teacher_id'] ? String(payload['teacher_id']) : null,
        }];
      }),
    );
  }

  private async teacherNames(ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } });
    return new Map(rows.map((row) => [row.id, row.fullName]));
  }

  private async staffToAlert(): Promise<string[]> {
    const rows = await this.prisma.user.findMany({
      where: { isActive: true, role: { in: [Role.ADMIN, Role.SUPER_ADMIN] } },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  private group<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
    const grouped = new Map<string, T[]>();
    for (const row of rows) grouped.set(key(row), [...(grouped.get(key(row)) ?? []), row]);
    return grouped;
  }

  private mean(values: number[]) {
    return values.length ? this.round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0;
  }
  private share<T>(rows: T[], predicate: (row: T) => boolean) {
    return rows.length ? this.round((rows.filter(predicate).length / rows.length) * 100) : 0;
  }
  private percent(score: number, maxScore: number) {
    return maxScore > 0 ? (score / maxScore) * 100 : 0;
  }
  private round(value: number) {
    return Math.round(value * 10) / 10;
  }
}
