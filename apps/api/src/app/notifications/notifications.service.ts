import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type Notification } from '../../generated/prisma/client';
import {
  NotificationChannel,
  NotificationDeliveryStatus,
} from '../../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { IranPayamakService } from './iran-payamak.service';

/**
 * How long a delivery belongs to the immediate send started by `publish()`. The cron
 * ignores anything younger than this, so the two paths cannot send the same message
 * twice; the provider call times out after 10s, so the window is far wider than any
 * attempt. A process that dies mid-attempt leaves the row `PENDING`, and the cron
 * picks it up once the window passes.
 */
const IMMEDIATE_HANDOFF_MS = 60_000;

const EXAM_NOTIFICATION = Prisma.sql`COALESCE(n.type = 'exam.published' AND n.dedupe_key LIKE 'exam:published:%', false)`;
const VISIBLE_NOTIFICATION = Prisma.sql`
  FROM dashboard_notifications n
  LEFT JOIN exams e ON e.id = CASE
    WHEN ${EXAM_NOTIFICATION}
      AND split_part(n.dedupe_key, ':', 3) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN split_part(n.dedupe_key, ':', 3)::uuid
  END AND e.is_published
`;

export const examNotificationTime = new Intl.DateTimeFormat(
  'fa-IR-u-ca-persian',
  {
    timeZone: 'Asia/Tehran',
    dateStyle: 'short',
    timeStyle: 'short',
    hourCycle: 'h23',
  },
);

/** A notification to deliver. `dedupeKey` makes publishing idempotent. */
export interface PublishNotification {
  userId: string;
  schoolId?: string | null;
  type: string;
  title: string;
  body?: string | null;
  link?: string | null;
  dedupeKey?: string | null;
  /**
   * Defaults to in-app only. An `SMS` channel is written to the outbox and sent at
   * once, in the background — see `publish`.
   */
  channels?: NotificationChannel[];
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  /**
   * The immediate sends, one after another. Publishing is not held up by the provider
   * — roll-call writes a notification per parent, and awaiting a 10s HTTP call each
   * would turn one request into minutes — but the sends themselves are serialised, so
   * a class's worth of messages cannot open 200 connections to the gateway at once.
   *
   * In-process, like the overlap guard in `JobsService`, and sound for the same
   * reason: the API runs as a single process (`compose.production.yaml`). Scaled out,
   * each process would drain its own publishes, which is still correct — the handoff
   * window below is per row, not per process — but the serialisation would be per
   * process rather than global.
   */
  private sendChain: Promise<void> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaService,
    private readonly sms: IranPayamakService,
  ) {}

  /**
   * Write a notification and its deliveries, then start sending the SMS one at once.
   *
   * The outbox row is still written first and the send is a background attempt on top
   * of it: the row is what makes delivery survive a crash, a provider outage or an
   * unconfigured gateway, and `notifications.sms-delivery` remains the net that
   * retries whatever the immediate attempt did not get out. What changed is that a
   * message no longer waits up to a minute for that cron, and does not queue behind a
   * backlog of older ones — the school asked for every SMS to leave immediately.
   *
   * Re-publishing the same `dedupeKey` updates the text and marks it unread again
   * rather than stacking duplicates, which is what a changed roll-call or a
   * rescheduled event wants. Its delivery row is left as it is, so a message already
   * sent is not sent a second time.
   */
  async publish(input: PublishNotification) {
    const channels = [
      ...new Set(input.channels ?? [NotificationChannel.IN_APP]),
    ];
    let resolvedSchoolId = input.schoolId;
    if (resolvedSchoolId === undefined) {
      const membership = await this.prisma.schoolMembership?.findFirst({
        where: { userId: input.userId },
        orderBy: { createdAt: 'asc' },
        select: { schoolId: true },
      });
      resolvedSchoolId = membership?.schoolId;
    }
    const data = {
      userId: input.userId,
      ...(resolvedSchoolId !== undefined ? { schoolId: resolvedSchoolId } : {}),
      type: input.type,
      title: input.title,
      body: input.body ?? null,
      link: input.link ?? null,
    };
    const notification = input.dedupeKey
      ? await this.prisma.notification.upsert({
          where: { dedupeKey: input.dedupeKey },
          create: { ...data, dedupeKey: input.dedupeKey },
          update: { ...data, readAt: null },
        })
      : await this.prisma.notification.create({ data });

    // Phone is snapshotted per delivery: a number changed after the fact must not
    // silently redirect a message that was queued for the old one.
    const needsDestination = channels.includes(NotificationChannel.SMS);
    const phone = needsDestination
      ? ((
          await this.prisma.user.findUnique({
            where: { id: input.userId },
            select: { phone: true },
          })
        )?.phone ?? null)
      : null;

    for (const channel of channels) {
      const inApp = channel === NotificationChannel.IN_APP;
      const delivery = await this.prisma.notificationDelivery.upsert({
        where: {
          notificationId_channel: { notificationId: notification.id, channel },
        },
        create: {
          notificationId: notification.id,
          channel,
          destination: inApp ? null : phone,
          status: inApp
            ? NotificationDeliveryStatus.SENT
            : NotificationDeliveryStatus.PENDING,
          sentAt: inApp ? new Date() : null,
        },
        update: {},
      });
      if (
        channel === NotificationChannel.SMS &&
        delivery.status === NotificationDeliveryStatus.PENDING
      ) {
        this.sendNow(delivery.id);
      }
    }
    return notification;
  }

  /**
   * Wait for the immediate sender to run dry. Used by the tests, and available to a
   * caller that needs the send to have happened — deliberately **not** hooked into
   * shutdown: a container stop must not wait on the gateway, and anything still
   * unsent stays `PENDING` for `notifications.sms-delivery` to pick up.
   */
  whenIdle(): Promise<void> {
    return this.sendChain;
  }

  /**
   * Queue one delivery onto the serial sender and return. Deliberately not awaited by
   * `publish`: the caller gets its response back without waiting for the gateway, and
   * a provider error is recorded on the row rather than failing the request that
   * happened to raise the notification — a parent's SMS must not make roll-call fail.
   */
  private sendNow(deliveryId: string) {
    if (!this.sms.isConfigured()) return;
    this.sendChain = this.sendChain
      .then(() => this.sendDelivery(deliveryId))
      .then(
        () => undefined,
        (error: unknown) => {
          // `sendDelivery` records provider failures itself; this catches the
          // unexpected (a dead database) so the chain survives for the next message.
          this.logger.error(
            `Immediate SMS delivery ${deliveryId} failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        },
      );
  }

  /**
   * Send one outbox row, whichever path asked for it. Claimed with a conditional
   * `updateMany` on the status it was read with, so the immediate path and the cron
   * cannot both take the same row: the loser updates 0 rows and gives up.
   */
  private async sendDelivery(
    deliveryId: string,
  ): Promise<'sent' | 'failed' | 'skipped' | 'taken'> {
    const delivery = await this.prisma.notificationDelivery.findUnique({
      where: { id: deliveryId },
      include: { notification: { select: { title: true, body: true } } },
    });
    if (!delivery || delivery.channel !== NotificationChannel.SMS)
      return 'taken';
    if (
      delivery.status !== NotificationDeliveryStatus.PENDING &&
      !(
        delivery.status === NotificationDeliveryStatus.FAILED &&
        delivery.attempts < 3
      )
    ) {
      return 'taken';
    }

    if (!delivery.destination) {
      await this.prisma.notificationDelivery.update({
        where: { id: delivery.id },
        data: {
          status: NotificationDeliveryStatus.SKIPPED,
          attempts: { increment: 1 },
          lastError: 'شماره موبایل مقصد ثبت نشده است',
        },
      });
      return 'skipped';
    }

    const claimed = await this.prisma.notificationDelivery.updateMany({
      where: {
        id: delivery.id,
        status: delivery.status,
        attempts: delivery.attempts,
      },
      data: { attempts: { increment: 1 } },
    });
    if (!claimed.count) return 'taken';

    const text = [delivery.notification.title, delivery.notification.body]
      .filter(Boolean)
      .join('\n');
    try {
      await this.sms.send(delivery.destination, text);
      await this.prisma.notificationDelivery.update({
        where: { id: delivery.id },
        data: {
          status: NotificationDeliveryStatus.SENT,
          lastError: null,
          sentAt: new Date(),
        },
      });
      return 'sent';
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.prisma.notificationDelivery.update({
        where: { id: delivery.id },
        data: {
          status: NotificationDeliveryStatus.FAILED,
          lastError: message.slice(0, 2_000),
        },
      });
      return 'failed';
    }
  }

  /** Withdraw a deduped notification — the condition that raised it no longer holds. */
  async revoke(dedupeKey: string) {
    await this.prisma.notification.deleteMany({ where: { dedupeKey } });
  }

  async list(userId: string, schoolId?: string): Promise<Notification[]> {
    const schoolFilter = schoolId
      ? Prisma.sql`AND n.school_id = ${schoolId}::uuid`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<
      (Notification & { examId: string | null; examTime: Date | null })[]
    >`
      SELECT n.id, n.school_id AS "schoolId", n.user_id AS "userId", n.type, n.title, n.body, n.link,
             n.dedupe_key AS "dedupeKey", n.read_at AS "readAt", n.created_at AS "createdAt",
             e.id AS "examId", e.scheduled_at AS "examTime"
      ${VISIBLE_NOTIFICATION}
      WHERE n.user_id = ${userId}::uuid ${schoolFilter} AND (NOT ${EXAM_NOTIFICATION} OR e.id IS NOT NULL)
      ORDER BY n.created_at DESC LIMIT 100
    `;
    return rows.map(({ examId, examTime, ...row }) => ({
      ...row,
      body: examId
        ? examTime
          ? examNotificationTime.format(examTime)
          : null
        : row.body,
    }));
  }

  async unreadCount(userId: string, schoolId?: string): Promise<number> {
    const schoolFilter = schoolId
      ? Prisma.sql`AND n.school_id = ${schoolId}::uuid`
      : Prisma.empty;
    const [row] = await this.prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS count
      ${VISIBLE_NOTIFICATION}
      WHERE n.user_id = ${userId}::uuid ${schoolFilter} AND n.read_at IS NULL
        AND (NOT ${EXAM_NOTIFICATION} OR e.id IS NOT NULL)
    `;
    return Number(row.count);
  }

  markRead(id: string, userId: string, schoolId?: string) {
    return this.prisma.notification.update({
      where: { id, userId, ...(schoolId ? { schoolId } : {}) },
      data: { readAt: new Date() },
    });
  }

  async markAllRead(userId: string, schoolId?: string) {
    const { count } = await this.prisma.notification.updateMany({
      where: { userId, readAt: null, ...(schoolId ? { schoolId } : {}) },
      data: { readAt: new Date() },
    });
    return { count };
  }

  /**
   * Drop read in-app notifications older than `days`. A notification with a `PENDING`
   * delivery is kept however old it is — `notifications.sms-delivery` drains the SMS
   * queue once a minute, but it stands still for as long as the gateway is
   * unconfigured, and discarding those would lose messages the school still owes a
   * parent.
   */
  async prune(days = 90) {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const { count } = await this.prisma.notification.deleteMany({
      where: {
        createdAt: { lt: cutoff },
        readAt: { not: null },
        deliveries: { none: { status: NotificationDeliveryStatus.PENDING } },
      },
    });
    return count;
  }

  /**
   * The retry net behind `publish`'s immediate send, not the normal path any more.
   * It picks up what the immediate attempt could not get out: messages written while
   * the gateway was unconfigured or down, failures with attempts left, and anything
   * whose process died mid-send.
   *
   * Rows younger than `IMMEDIATE_HANDOFF_MS` are left alone — they still belong to
   * the sender started by `publish`, and taking one here would risk sending it twice.
   * The batch is bounded so one slow provider run cannot monopolise the worker.
   */
  async deliverSms(batchSize = 50) {
    if (!this.sms.isConfigured())
      return 'درگاه پیامک تنظیم نشده است؛ صف بدون تغییر باقی ماند';

    const deliveries = await this.prisma.notificationDelivery.findMany({
      where: {
        channel: NotificationChannel.SMS,
        createdAt: { lt: new Date(Date.now() - IMMEDIATE_HANDOFF_MS) },
        OR: [
          { status: NotificationDeliveryStatus.PENDING },
          { status: NotificationDeliveryStatus.FAILED, attempts: { lt: 3 } },
        ],
      },
      orderBy: { createdAt: 'asc' },
      take: batchSize,
      select: { id: true },
    });

    const counts = { sent: 0, failed: 0, skipped: 0, taken: 0 };
    for (const { id } of deliveries) counts[await this.sendDelivery(id)] += 1;
    if (!deliveries.length) return 'صف پیامک خالی بود';
    return `${counts.sent} پیامک ارسال شد، ${counts.failed} ناموفق و ${counts.skipped} بدون مقصد بود`;
  }

  /**
   * Operator view of the delivery queue and its provider outcomes.
   */
  async outbox(
    channel?: NotificationChannel,
    status?: NotificationDeliveryStatus,
    schoolId?: string,
  ) {
    const tenantFilter = schoolId ? { notification: { schoolId } } : {};
    const deliveries = await this.prisma.notificationDelivery.findMany({
      where: {
        ...tenantFilter,
        ...(channel ? { channel } : {}),
        ...(status ? { status } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        notification: {
          select: {
            type: true,
            title: true,
            body: true,
            user: { select: { id: true, fullName: true } },
          },
        },
      },
    });
    const counts = await this.prisma.notificationDelivery.groupBy({
      where: tenantFilter,
      by: ['channel', 'status'],
      _count: { _all: true },
    });
    return {
      deliveries,
      counts: counts.map((row) => ({
        channel: row.channel,
        status: row.status,
        count: row._count._all,
      })),
    };
  }
}
