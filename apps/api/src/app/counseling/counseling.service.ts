import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CounselingAppointmentStatus, NotificationChannel, Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type { BookAppointmentDto, OpenThreadDto, ReplaceAvailabilityDto, ThreadMessageDto, UpdateAppointmentDto } from './counseling.dto';

/** The permission that makes someone a counsellor as far as this module is concerned. */
export const COUNSELING_PERMISSION = 'manage_counseling';

@Injectable()
export class CounselingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------ availability

  counselors() {
    return this.prisma.user.findMany({
      where: { isActive: true, permissions: { some: { permissionKey: COUNSELING_PERMISSION } } },
      select: { id: true, fullName: true },
      orderBy: { fullName: 'asc' },
    });
  }

  availability(counselorId?: string) {
    return this.prisma.counselorAvailability.findMany({
      where: { isActive: true, ...(counselorId ? { counselorId } : {}) },
      include: { counselor: { select: { id: true, fullName: true } } },
      orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }],
    });
  }

  /** A counsellor publishes their own hours; nobody publishes them for someone else. */
  async replaceAvailability(body: ReplaceAvailabilityDto, actor: AuthenticatedUser) {
    const slots = body.slots.map((slot) => `${slot.weekday}:${slot.startMinute}`);
    if (new Set(slots).size !== slots.length) throw new BadRequestException('بازه‌های تکراری در برنامه');
    if (body.slots.some((slot) => slot.endMinute <= slot.startMinute)) throw new BadRequestException('بازه زمانی نامعتبر است');

    await this.prisma.$transaction(async (tx) => {
      await tx.counselorAvailability.deleteMany({ where: { counselorId: actor.id } });
      for (const slot of body.slots) {
        await tx.counselorAvailability.create({
          data: {
            counselorId: actor.id,
            weekday: slot.weekday,
            startMinute: slot.startMinute,
            endMinute: slot.endMinute,
            slotMinutes: slot.slotMinutes ?? 30,
            isActive: slot.isActive ?? true,
          },
        });
      }
    });
    return this.availability(actor.id);
  }

  /**
   * The bookable slots of one counsellor over the next `days`, with the taken ones
   * removed. Computed rather than stored: availability is a rule, and materialising
   * every slot would need a job to keep the calendar rolling forward.
   */
  async slots(counselorId: string, days = 14) {
    const rules = await this.prisma.counselorAvailability.findMany({ where: { counselorId, isActive: true } });
    const from = new Date();
    const until = new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
    const booked = await this.prisma.counselingAppointment.findMany({
      where: { counselorId, startsAt: { gte: from, lte: until }, status: { not: CounselingAppointmentStatus.CANCELLED } },
      select: { startsAt: true },
    });
    const taken = new Set(booked.map((row) => row.startsAt.toISOString()));

    const open: { startsAt: string; endsAt: string }[] = [];
    for (let day = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate())); day <= until; day = new Date(day.getTime() + 86_400_000)) {
      for (const rule of rules.filter((row) => row.weekday === day.getUTCDay())) {
        for (let minute = rule.startMinute; minute + rule.slotMinutes <= rule.endMinute; minute += rule.slotMinutes) {
          const startsAt = new Date(day.getTime() + minute * 60_000);
          if (startsAt < from || taken.has(startsAt.toISOString())) continue;
          open.push({ startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + rule.slotMinutes * 60_000).toISOString() });
        }
      }
    }
    return open.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }

  async book(body: BookAppointmentDto, actor: AuthenticatedUser) {
    await this.assertActsFor(body.studentId, actor);
    const startsAt = new Date(body.startsAt);
    if (Number.isNaN(startsAt.getTime())) throw new BadRequestException('زمان نوبت نامعتبر است');
    if (startsAt.getTime() < Date.now()) throw new BadRequestException('زمان انتخاب‌شده گذشته است');

    const rule = await this.matchingRule(body.counselorId, startsAt);
    if (!rule) throw new BadRequestException('این زمان در برنامه مشاور نیست');

    try {
      const appointment = await this.prisma.counselingAppointment.create({
        data: {
          counselorId: body.counselorId,
          studentId: body.studentId,
          requestedById: actor.id,
          availabilityId: rule.id,
          startsAt,
          endsAt: new Date(startsAt.getTime() + rule.slotMinutes * 60_000),
          topic: body.topic?.trim() || null,
        },
      });
      await this.notifications.publish({
        userId: body.counselorId,
        type: 'counseling.appointment',
        title: 'درخواست نوبت مشاوره',
        body: startsAt.toISOString().slice(0, 16).replace('T', ' '),
        link: '/counseling',
        dedupeKey: `counseling:appointment:${appointment.id}:${body.counselorId}`,
      });
      return appointment;
    } catch {
      // The unique index is the real lock; two simultaneous bookings land here.
      throw new BadRequestException('این نوبت هم‌اکنون رزرو شد. زمان دیگری انتخاب کنید.');
    }
  }

  async appointments(actor: AuthenticatedUser) {
    const rows = await this.prisma.counselingAppointment.findMany({
      where: await this.appointmentScope(actor),
      include: {
        counselor: { select: { id: true, fullName: true } },
        student: { select: { id: true, fullName: true } },
      },
      orderBy: { startsAt: 'desc' },
      take: 200,
    });
    // The counsellor's private note is theirs alone — not the family's, not anyone's.
    return rows.map((row) => (row.counselorId === actor.id ? row : { ...row, privateNote: null }));
  }

  async updateAppointment(id: string, body: UpdateAppointmentDto, actor: AuthenticatedUser) {
    const appointment = await this.prisma.counselingAppointment.findUnique({ where: { id } });
    if (!appointment) throw new NotFoundException('نوبت پیدا نشد');
    const isCounselor = appointment.counselorId === actor.id;
    const isFamily = appointment.studentId === actor.id || appointment.requestedById === actor.id;
    if (!isCounselor && !isFamily) throw new ForbiddenException('این نوبت مربوط به شما نیست');
    // A family may withdraw a request; confirming or recording the outcome is the
    // counsellor's, and a private note is never written by anyone else.
    if (!isCounselor && body.status !== CounselingAppointmentStatus.CANCELLED) {
      throw new ForbiddenException('تعیین وضعیت نوبت با مشاور است');
    }

    const updated = await this.prisma.counselingAppointment.update({
      where: { id },
      data: {
        status: body.status,
        ...(isCounselor && body.privateNote !== undefined ? { privateNote: body.privateNote.trim() || null } : {}),
      },
    });
    if (isCounselor) {
      await this.notifications.publish({
        userId: appointment.requestedById,
        type: 'counseling.appointment',
        title: 'وضعیت نوبت مشاوره',
        body: `${this.statusLabel(body.status)} — ${appointment.startsAt.toISOString().slice(0, 16).replace('T', ' ')}`,
        link: '/counseling',
        dedupeKey: `counseling:appointment:${id}:status`,
        channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
      });
    }
    return updated;
  }

  // --------------------------------------------------------- P3-2 confidential

  /**
   * Threads the caller is actually part of. There is deliberately no "all threads"
   * branch for an admin: the query itself cannot express it.
   */
  async threads(actor: AuthenticatedUser) {
    return this.prisma.counselingThread.findMany({
      where: await this.threadScope(actor),
      include: {
        counselor: { select: { id: true, fullName: true } },
        student: { select: { id: true, fullName: true } },
        messages: { orderBy: { createdAt: 'asc' }, take: 1 },
        _count: { select: { messages: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async thread(id: string, actor: AuthenticatedUser) {
    const thread = await this.prisma.counselingThread.findFirst({
      where: { id, ...(await this.threadScope(actor)) },
      include: {
        counselor: { select: { id: true, fullName: true } },
        student: { select: { id: true, fullName: true } },
        messages: { include: { sender: { select: { id: true, fullName: true } } }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!thread) throw new NotFoundException('گفت‌وگو پیدا نشد');
    await this.prisma.counselingMessage.updateMany({
      where: { threadId: id, senderId: { not: actor.id }, readAt: null },
      data: { readAt: new Date() },
    });
    return thread;
  }

  async openThread(body: OpenThreadDto, actor: AuthenticatedUser) {
    const isCounselor = actor.permissions.includes(COUNSELING_PERMISSION);
    if (!isCounselor) await this.assertActsFor(body.studentId, actor);
    const counselor = await this.prisma.user.findFirst({
      where: { id: body.counselorId, isActive: true, permissions: { some: { permissionKey: COUNSELING_PERMISSION } } },
    });
    if (!counselor) throw new NotFoundException('مشاور پیدا نشد');

    const thread = await this.prisma.counselingThread.create({
      data: {
        studentId: body.studentId,
        counselorId: body.counselorId,
        subject: body.subject.trim(),
        messages: { create: { senderId: actor.id, body: body.body.trim() } },
      },
      include: { messages: true },
    });
    await this.notifyThread(thread.id, actor);
    return thread;
  }

  async reply(threadId: string, body: ThreadMessageDto, actor: AuthenticatedUser) {
    const thread = await this.prisma.counselingThread.findFirst({ where: { id: threadId, ...(await this.threadScope(actor)) } });
    if (!thread) throw new NotFoundException('گفت‌وگو پیدا نشد');
    if (thread.isClosed) throw new BadRequestException('این گفت‌وگو بسته شده است');
    const message = await this.prisma.counselingMessage.create({ data: { threadId, senderId: actor.id, body: body.body.trim() } });
    await this.prisma.counselingThread.update({ where: { id: threadId }, data: { updatedAt: new Date() } });
    await this.notifyThread(threadId, actor);
    return message;
  }

  async closeThread(threadId: string, actor: AuthenticatedUser) {
    const thread = await this.prisma.counselingThread.findFirst({ where: { id: threadId, counselorId: actor.id } });
    if (!thread) throw new ForbiddenException('بستن گفت‌وگو با مشاور است');
    return this.prisma.counselingThread.update({ where: { id: threadId }, data: { isClosed: true } });
  }

  // ------------------------------------------------------------------ helpers

  /**
   * The other participants of a thread, notified without saying anything about the
   * content — a notification title is visible in places the thread itself is not.
   */
  private async notifyThread(threadId: string, actor: AuthenticatedUser) {
    const thread = await this.prisma.counselingThread.findUnique({ where: { id: threadId } });
    if (!thread) return;
    const recipients = new Set([thread.counselorId, thread.studentId, ...(await this.parentsOf(thread.studentId))]);
    recipients.delete(actor.id);
    for (const userId of recipients) {
      await this.notifications.publish({
        userId,
        type: 'counseling.message',
        title: 'پیام تازه در گفت‌وگوی مشاوره',
        link: '/counseling',
        dedupeKey: `counseling:thread:${threadId}:${userId}`,
      });
    }
  }

  private async matchingRule(counselorId: string, startsAt: Date) {
    const rules = await this.prisma.counselorAvailability.findMany({
      where: { counselorId, isActive: true, weekday: startsAt.getUTCDay() },
    });
    const minute = startsAt.getUTCHours() * 60 + startsAt.getUTCMinutes();
    return rules.find(
      (rule) =>
        minute >= rule.startMinute &&
        minute + rule.slotMinutes <= rule.endMinute &&
        (minute - rule.startMinute) % rule.slotMinutes === 0,
    );
  }

  private async appointmentScope(actor: AuthenticatedUser) {
    if (actor.permissions.includes(COUNSELING_PERMISSION)) return { counselorId: actor.id };
    if (actor.role === Role.PARENT) return { studentId: { in: await this.childIds(actor.id) } };
    return { studentId: actor.id };
  }

  private async threadScope(actor: AuthenticatedUser) {
    if (actor.permissions.includes(COUNSELING_PERMISSION)) return { counselorId: actor.id };
    if (actor.role === Role.PARENT) return { studentId: { in: await this.childIds(actor.id) } };
    return { studentId: actor.id };
  }

  private async assertActsFor(studentId: string, actor: AuthenticatedUser) {
    if (actor.role === Role.STUDENT && actor.id === studentId) return;
    if (actor.role === Role.PARENT && (await this.childIds(actor.id)).includes(studentId)) return;
    throw new ForbiddenException('برای این دانش‌آموز نمی‌توانید درخواست بدهید');
  }

  private statusLabel(status: CounselingAppointmentStatus) {
    return {
      REQUESTED: 'در انتظار تأیید',
      CONFIRMED: 'تأیید شد',
      CANCELLED: 'لغو شد',
      COMPLETED: 'برگزار شد',
      NO_SHOW: 'عدم حضور',
    }[status];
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
