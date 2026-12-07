import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ActivityKind,
  ConsentStatus,
  EnrollmentStatus,
  NotificationChannel,
  Role,
} from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  ActivityDto,
  BuffetMenuDto,
  BuffetOrderDto,
  ConsentDecisionDto,
  EnrollDto,
} from './welfare.dto';

interface MenuItem {
  id: string;
  name: string;
  price: number;
}

@Injectable()
export class WelfareService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  // -------------------------------------------------------------- activities

  activities(actor: AuthenticatedUser) {
    return this.prisma.activity.findMany({
      where: this.isStaff(actor) ? {} : { isPublished: true },
      include: { _count: { select: { enrollments: true } } },
      orderBy: { startsAt: 'asc' },
      take: 200,
    });
  }

  async activity(id: string, actor: AuthenticatedUser) {
    const activity = await this.prisma.activity.findUnique({
      where: { id },
      include: {
        enrollments: {
          include: { student: { select: { id: true, fullName: true } } },
          orderBy: { position: 'asc' },
        },
        consentForms: {
          include: { student: { select: { id: true, fullName: true } } },
        },
      },
    });
    if (!activity || (!activity.isPublished && !this.isStaff(actor)))
      throw new NotFoundException('برنامه پیدا نشد');
    const enrolled = activity.enrollments.filter(
      (row) => row.status === EnrollmentStatus.ENROLLED,
    );
    return {
      ...activity,
      // Staff see the roll; a family sees the counts and their own place, not who
      // else signed up.
      enrollments: this.isStaff(actor)
        ? activity.enrollments
        : activity.enrollments.filter((row) => row.studentId === actor.id),
      consentForms: this.isStaff(actor) ? activity.consentForms : [],
      seatsTaken: enrolled.length,
      seatsLeft: Math.max(activity.capacity - enrolled.length, 0),
      waitlisted: activity.enrollments.filter(
        (row) => row.status === EnrollmentStatus.WAITLISTED,
      ).length,
    };
  }

  createActivity(body: ActivityDto, actor: AuthenticatedUser) {
    const startsAt = new Date(body.startsAt);
    if (Number.isNaN(startsAt.getTime()))
      throw new BadRequestException('زمان برگزاری نامعتبر است');
    return this.prisma.activity.create({
      data: {
        kind: body.kind,
        title: body.title.trim(),
        description: body.description?.trim() || null,
        location: body.location?.trim() || null,
        startsAt,
        endsAt: body.endsAt ? new Date(body.endsAt) : null,
        capacity: body.capacity,
        fee: body.fee ?? null,
        // A trip needs a signed permission slip; the flag defaults to the honest answer.
        requiresConsent:
          body.requiresConsent ?? body.kind === ActivityKind.TRIP,
        registrationClosesAt: body.registrationClosesAt
          ? new Date(body.registrationClosesAt)
          : null,
        isPublished: body.isPublished ?? false,
        createdById: actor.id,
      },
    });
  }

  async publishActivity(id: string) {
    const activity = await this.prisma.activity.update({
      where: { id },
      data: { isPublished: true },
    });
    return activity;
  }

  /**
   * P5-2. Enrolment past capacity goes onto the waiting list instead of failing, and
   * `position` is assigned once and never renumbered — it is the promise the school
   * made about who is next.
   */
  async enroll(activityId: string, body: EnrollDto, actor: AuthenticatedUser) {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      include: { enrollments: true },
    });
    if (!activity || (!activity.isPublished && !this.isStaff(actor)))
      throw new NotFoundException('برنامه پیدا نشد');
    if (!this.isStaff(actor)) await this.assertActsFor(body.studentId, actor);
    if (
      activity.registrationClosesAt &&
      activity.registrationClosesAt.getTime() < Date.now()
    ) {
      throw new BadRequestException('مهلت ثبت‌نام این برنامه گذشته است');
    }
    const existing = activity.enrollments.find(
      (row) => row.studentId === body.studentId,
    );
    if (existing && existing.status !== EnrollmentStatus.CANCELLED)
      throw new BadRequestException('این دانش‌آموز قبلاً ثبت‌نام کرده است');

    const active = activity.enrollments.filter(
      (row) => row.status !== EnrollmentStatus.CANCELLED,
    );
    const status =
      active.filter((row) => row.status === EnrollmentStatus.ENROLLED).length <
      activity.capacity
        ? EnrollmentStatus.ENROLLED
        : EnrollmentStatus.WAITLISTED;
    const position = activity.enrollments.length
      ? Math.max(...activity.enrollments.map((row) => row.position)) + 1
      : 1;

    const enrollment = existing
      ? await this.prisma.activityEnrollment.update({
          where: { id: existing.id },
          data: { status, enrolledById: actor.id },
        })
      : await this.prisma.activityEnrollment.create({
          data: {
            activityId,
            studentId: body.studentId,
            status,
            position,
            enrolledById: actor.id,
          },
        });

    if (activity.requiresConsent) {
      await this.prisma.consentForm.upsert({
        where: {
          activityId_studentId: { activityId, studentId: body.studentId },
        },
        create: { activityId, studentId: body.studentId },
        update: {},
      });
      for (const parentId of await this.parentsOf(body.studentId)) {
        await this.notifications.publish({
          userId: parentId,
          type: 'welfare.consent',
          title: `رضایت‌نامه لازم است: ${activity.title}`,
          link: '/welfare',
          dedupeKey: `consent:${activityId}:${body.studentId}:${parentId}`,
          channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
        });
      }
    }
    return enrollment;
  }

  /**
   * Withdrawing frees a seat, so the first person on the waiting list is promoted —
   * by `position`, the order they queued in. Without this the list is decoration.
   */
  async cancelEnrollment(enrollmentId: string, actor: AuthenticatedUser) {
    const enrollment = await this.prisma.activityEnrollment.findUnique({
      where: { id: enrollmentId },
      include: { activity: true },
    });
    if (!enrollment) throw new NotFoundException('ثبت‌نام پیدا نشد');
    if (!this.isStaff(actor))
      await this.assertActsFor(enrollment.studentId, actor);

    await this.prisma.activityEnrollment.update({
      where: { id: enrollmentId },
      data: { status: EnrollmentStatus.CANCELLED },
    });
    if (enrollment.status !== EnrollmentStatus.ENROLLED)
      return { promoted: null };

    const next = await this.prisma.activityEnrollment.findFirst({
      where: {
        activityId: enrollment.activityId,
        status: EnrollmentStatus.WAITLISTED,
      },
      orderBy: { position: 'asc' },
    });
    if (!next) return { promoted: null };

    await this.prisma.activityEnrollment.update({
      where: { id: next.id },
      data: { status: EnrollmentStatus.ENROLLED },
    });
    for (const userId of [
      next.studentId,
      ...(await this.parentsOf(next.studentId)),
    ]) {
      await this.notifications.publish({
        userId,
        type: 'welfare.enrollment',
        title: `جای خالی در ${enrollment.activity.title}`,
        body: 'از فهرست انتظار به ثبت‌نام قطعی منتقل شدید.',
        link: '/welfare',
        dedupeKey: `enrollment:${next.id}:${userId}`,
        channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
      });
    }
    return { promoted: next.studentId };
  }

  // ------------------------------------------------------------ P5-3 consent

  async consentForms(actor: AuthenticatedUser) {
    if (this.isStaff(actor)) {
      return this.prisma.consentForm.findMany({
        include: {
          activity: true,
          student: { select: { id: true, fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 300,
      });
    }
    const studentIds =
      actor.role === Role.PARENT ? await this.childIds(actor.id) : [actor.id];
    return this.prisma.consentForm.findMany({
      where: { studentId: { in: studentIds } },
      include: {
        activity: true,
        student: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Only a parent signs, and only once — a decision is a record, not a toggle. */
  async decideConsent(
    id: string,
    body: ConsentDecisionDto,
    actor: AuthenticatedUser,
  ) {
    if (actor.role !== Role.PARENT)
      throw new ForbiddenException('امضای رضایت‌نامه با ولی دانش‌آموز است');
    const form = await this.prisma.consentForm.findUnique({ where: { id } });
    if (!form) throw new NotFoundException('رضایت‌نامه پیدا نشد');
    if (!(await this.childIds(actor.id)).includes(form.studentId))
      throw new ForbiddenException('این رضایت‌نامه مربوط به فرزند شما نیست');
    if (form.status !== ConsentStatus.PENDING)
      throw new BadRequestException('این رضایت‌نامه قبلاً امضا شده است');
    if (body.status === ConsentStatus.PENDING)
      throw new BadRequestException('نتیجه باید موافقت یا مخالفت باشد');

    const decided = await this.prisma.consentForm.update({
      where: { id },
      data: {
        status: body.status,
        signedName: body.signedName.trim(),
        parentId: actor.id,
        decidedAt: new Date(),
        note: body.note?.trim() || null,
      },
    });
    await this.notifications.revoke(
      `consent:${form.activityId}:${form.studentId}:${actor.id}`,
    );
    // A refusal frees the seat: keeping it reserved would deny it to someone waiting.
    if (body.status === ConsentStatus.DECLINED) {
      const enrollment = await this.prisma.activityEnrollment.findUnique({
        where: {
          activityId_studentId: {
            activityId: form.activityId,
            studentId: form.studentId,
          },
        },
      });
      if (enrollment && enrollment.status !== EnrollmentStatus.CANCELLED)
        await this.cancelEnrollment(enrollment.id, actor);
    }
    return decided;
  }

  // ------------------------------------------------------------- P5-4 buffet

  menus(actor: AuthenticatedUser) {
    return this.prisma.buffetMenu.findMany({
      where: {
        ...(this.isStaff(actor) ? {} : { isPublished: true }),
        serveOn: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
      },
      include: { _count: { select: { orders: true } } },
      orderBy: { serveOn: 'asc' },
    });
  }

  async saveMenu(body: BuffetMenuDto, actor: AuthenticatedUser) {
    const serveOn = new Date(`${body.serveOn.slice(0, 10)}T00:00:00.000Z`);
    const orderCutoffAt = new Date(body.orderCutoffAt);
    if (
      Number.isNaN(serveOn.getTime()) ||
      Number.isNaN(orderCutoffAt.getTime())
    )
      throw new BadRequestException('تاریخ نامعتبر است');
    if (orderCutoffAt.getTime() > serveOn.getTime() + 24 * 60 * 60 * 1000) {
      throw new BadRequestException('مهلت سفارش باید پیش از روز سرو باشد');
    }
    if (new Set(body.items.map((item) => item.id)).size !== body.items.length)
      throw new BadRequestException('شناسه اقلام باید یکتا باشد');

    const items = body.items.map((item) => ({
      id: item.id,
      name: item.name.trim(),
      price: item.price,
    }));
    const existing = await this.prisma.buffetMenu.findFirst({
      where: { serveOn },
      select: { id: true },
    });
    if (existing) {
      return this.prisma.buffetMenu.update({
        where: { id: existing.id },
        data: { orderCutoffAt, items, isPublished: body.isPublished ?? false },
      });
    }
    return this.prisma.buffetMenu.create({
      data: {
        serveOn,
        orderCutoffAt,
        items,
        isPublished: body.isPublished ?? false,
        createdById: actor.id,
      },
    });
  }

  /**
   * P5-5. Orders close at the menu's own cutoff — the previous night — because the
   * kitchen buys against this list in the morning.
   */
  async order(menuId: string, body: BuffetOrderDto, actor: AuthenticatedUser) {
    const menu = await this.prisma.buffetMenu.findUnique({
      where: { id: menuId },
    });
    if (!menu || (!menu.isPublished && !this.isStaff(actor)))
      throw new NotFoundException('منو پیدا نشد');
    if (!this.isStaff(actor)) await this.assertActsFor(body.studentId, actor);
    if (menu.orderCutoffAt.getTime() < Date.now())
      throw new BadRequestException('مهلت سفارش این روز گذشته است');

    const items = menu.items as unknown as MenuItem[];
    const item = items.find((row) => row.id === body.itemId);
    if (!item) throw new BadRequestException('این قلم در منوی امروز نیست');

    return this.prisma.buffetOrder.upsert({
      where: {
        menuId_studentId_itemId: {
          menuId,
          studentId: body.studentId,
          itemId: body.itemId,
        },
      },
      // The price is copied now: correcting the menu later must not restate an order.
      create: {
        menuId,
        studentId: body.studentId,
        itemId: item.id,
        itemName: item.name,
        quantity: body.quantity,
        unitPrice: item.price,
        orderedById: actor.id,
      },
      update: { quantity: body.quantity },
    });
  }

  async orders(menuId: string | undefined, actor: AuthenticatedUser) {
    const studentIds = this.isStaff(actor)
      ? null
      : actor.role === Role.PARENT
        ? await this.childIds(actor.id)
        : [actor.id];
    const rows = await this.prisma.buffetOrder.findMany({
      where: {
        ...(menuId ? { menuId } : {}),
        ...(studentIds ? { studentId: { in: studentIds } } : {}),
      },
      include: {
        student: { select: { id: true, fullName: true } },
        menu: { select: { serveOn: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return rows.map((row) => ({
      ...row,
      total: Number(row.unitPrice) * row.quantity,
    }));
  }

  async cancelOrder(id: string, actor: AuthenticatedUser) {
    const order = await this.prisma.buffetOrder.findUnique({
      where: { id },
      include: { menu: true },
    });
    if (!order) throw new NotFoundException('سفارش پیدا نشد');
    if (!this.isStaff(actor)) await this.assertActsFor(order.studentId, actor);
    if (order.menu.orderCutoffAt.getTime() < Date.now())
      throw new BadRequestException('مهلت تغییر سفارش گذشته است');
    await this.prisma.buffetOrder.delete({ where: { id } });
    return { id };
  }

  // ------------------------------------------------------------------ helpers

  private isStaff(actor: AuthenticatedUser) {
    return actor.role !== Role.STUDENT && actor.role !== Role.PARENT;
  }

  private async assertActsFor(studentId: string, actor: AuthenticatedUser) {
    if (actor.role === Role.STUDENT && actor.id === studentId) return;
    if (
      actor.role === Role.PARENT &&
      (await this.childIds(actor.id)).includes(studentId)
    )
      return;
    throw new ForbiddenException('برای این دانش‌آموز نمی‌توانید اقدام کنید');
  }

  private async parentsOf(studentId: string): Promise<string[]> {
    const rows = await this.prisma.appRecord.findMany({
      where: { sourceTable: 'public.parent_students' },
    });
    return rows
      .map((row) => row.payload as Record<string, unknown>)
      .filter((row) => row['student_id'] === studentId)
      .map((row) => String(row['parent_id']));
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
