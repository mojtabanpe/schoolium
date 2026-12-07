import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { NotificationChannel, Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type { BehaviorReportDto, UpdateBehaviorReportDto } from './behavior.dto';

/** Filing, editing and reading anyone's reports all sit behind this one permission. */
export const BEHAVIOR_PERMISSION = 'manage_students';

@Injectable()
export class BehaviorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Three views, narrowed in the query rather than the UI:
   *
   * - whoever may administer reports sees all of them, drafts included;
   * - any other staff member sees only the reports they filed themselves — being
   *   staff is not a reason to read a wellbeing note about someone else's student,
   *   and every teacher used to see all of them;
   * - a family sees only what was actually shared with them.
   */
  async list(filter: { studentId?: string }, actor: AuthenticatedUser) {
    const where = this.canAdminister(actor)
      ? { ...(filter.studentId ? { studentId: filter.studentId } : {}) }
      : this.isStaff(actor)
        ? { reportedById: actor.id, ...(filter.studentId ? { studentId: filter.studentId } : {}) }
        : {
            sharedAt: { not: null },
            studentId: actor.role === Role.PARENT ? { in: await this.childIds(actor.id) } : actor.id,
          };
    return this.prisma.behaviorReport.findMany({
      where,
      include: {
        student: { select: { id: true, fullName: true } },
        reportedBy: { select: { id: true, fullName: true } },
      },
      orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
  }

  create(body: BehaviorReportDto, actor: AuthenticatedUser) {
    const occurredOn = new Date(body.occurredOn);
    if (Number.isNaN(occurredOn.getTime())) throw new BadRequestException('تاریخ رویداد نامعتبر است');
    if (occurredOn.getTime() > Date.now()) throw new BadRequestException('تاریخ رویداد در آینده است');
    return this.prisma.behaviorReport.create({
      data: {
        studentId: body.studentId,
        kind: body.kind,
        title: body.title.trim(),
        body: body.body.trim(),
        severity: body.severity ?? 1,
        classId: body.classId ?? null,
        occurredOn,
        reportedById: actor.id,
      },
    });
  }

  /** Editable only while it is still a draft — a shared report is on the record. */
  async update(id: string, body: UpdateBehaviorReportDto, actor: AuthenticatedUser) {
    const report = await this.own(id, actor);
    if (report.sharedAt) throw new BadRequestException('گزارش ارسال‌شده قابل ویرایش نیست');
    return this.prisma.behaviorReport.update({
      where: { id },
      data: {
        title: body.title?.trim() ?? report.title,
        body: body.body?.trim() ?? report.body,
        severity: body.severity ?? report.severity,
      },
    });
  }

  /** Sharing is the irreversible step: it is what the family actually sees. */
  async share(id: string, actor: AuthenticatedUser) {
    const report = await this.own(id, actor);
    if (report.sharedAt) return report;
    const shared = await this.prisma.behaviorReport.update({ where: { id }, data: { sharedAt: new Date() } });
    const student = await this.prisma.user.findUnique({ where: { id: report.studentId }, select: { fullName: true } });
    for (const parentId of await this.parentsOf(report.studentId)) {
      await this.notifications.publish({
        userId: parentId,
        type: 'behavior.report',
        title: `گزارش ${this.kindLabel(report.kind)} — ${student?.fullName ?? ''}`,
        body: report.title,
        link: '/behavior',
        dedupeKey: `behavior:${id}:${parentId}`,
        channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
      });
    }
    await this.notifications.publish({
      userId: report.studentId,
      type: 'behavior.report',
      title: `گزارش ${this.kindLabel(report.kind)}`,
      body: report.title,
      link: '/behavior',
      dedupeKey: `behavior:${id}:${report.studentId}`,
    });
    return shared;
  }

  /** A parent confirming they have read it — the school's evidence that it landed. */
  async acknowledge(id: string, actor: AuthenticatedUser) {
    const report = await this.prisma.behaviorReport.findUnique({ where: { id } });
    if (!report?.sharedAt) throw new NotFoundException('گزارش پیدا نشد');
    const allowed =
      report.studentId === actor.id ||
      (actor.role === Role.PARENT && (await this.childIds(actor.id)).includes(report.studentId));
    if (!allowed) throw new ForbiddenException('این گزارش مربوط به شما نیست');
    return this.prisma.behaviorReport.update({
      where: { id },
      data: { acknowledgedAt: report.acknowledgedAt ?? new Date(), acknowledgedById: report.acknowledgedById ?? actor.id },
    });
  }

  async remove(id: string, actor: AuthenticatedUser) {
    const report = await this.own(id, actor);
    if (report.sharedAt) throw new BadRequestException('گزارش ارسال‌شده قابل حذف نیست');
    await this.prisma.behaviorReport.delete({ where: { id } });
    return { id };
  }

  private async own(id: string, actor: AuthenticatedUser) {
    const report = await this.prisma.behaviorReport.findUnique({ where: { id } });
    if (!report) throw new NotFoundException('گزارش پیدا نشد');
    // A teacher owns their own reports; an admin may act on any of them.
    if (actor.role === Role.TEACHER && report.reportedById !== actor.id) {
      throw new ForbiddenException('این گزارش را شما ثبت نکرده‌اید');
    }
    return report;
  }

  private kindLabel(kind: BehaviorReportDto['kind']) {
    return { DISCIPLINARY: 'انضباطی', ACADEMIC: 'آموزشی', WELLBEING: 'سلامت و رفاه' }[kind];
  }

  private isStaff(actor: AuthenticatedUser) {
    return actor.role !== Role.STUDENT && actor.role !== Role.PARENT;
  }

  private canAdminister(actor: AuthenticatedUser) {
    return actor.role === Role.SUPER_ADMIN || actor.permissions.includes(BEHAVIOR_PERMISSION);
  }

  private async parentsOf(studentId: string): Promise<string[]> {
    const rows = await this.prisma.appRecord.findMany({ where: { sourceTable: 'public.parent_students' } });
    return rows
      .map((row) => row.payload as Record<string, unknown>)
      .filter((row) => row['student_id'] === studentId)
      .map((row) => String(row['parent_id']));
  }

  private async childIds(parentId: string): Promise<string[]> {
    const rows = await this.prisma.appRecord.findMany({ where: { sourceTable: 'public.parent_students' } });
    return rows
      .map((row) => row.payload as Record<string, unknown>)
      .filter((row) => row['parent_id'] === parentId)
      .map((row) => String(row['student_id']));
  }
}
