import { Test, TestingModule } from '@nestjs/testing';
import {
  NotificationChannel,
  NotificationDeliveryStatus,
} from '../../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { IranPayamakService } from './iran-payamak.service';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  let service: NotificationsService;
  let sms: { isConfigured: jest.Mock; send: jest.Mock };
  /** The one outbox row the delivery mocks read and write. */
  let row: Record<string, unknown>;
  let prisma: {
    notification: {
      upsert: jest.Mock;
      create: jest.Mock;
      deleteMany: jest.Mock;
    };
    notificationDelivery: {
      upsert: jest.Mock;
      findUnique: jest.Mock;
      findMany: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
    user: { findUnique: jest.Mock };
  };

  beforeEach(async () => {
    row = {
      id: 'd1',
      channel: NotificationChannel.SMS,
      status: NotificationDeliveryStatus.PENDING,
      destination: '09120000000',
      attempts: 0,
      notification: { title: 'غیبت', body: 'زنگ اول' },
    };
    prisma = {
      notification: {
        upsert: jest.fn().mockResolvedValue({ id: 'n1' }),
        create: jest.fn().mockResolvedValue({ id: 'n1' }),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      notificationDelivery: {
        upsert: jest
          .fn()
          .mockImplementation(({ create }) =>
            Promise.resolve({
              id: create.channel === NotificationChannel.SMS ? 'd1' : 'd0',
              ...create,
            }),
          ),
        findUnique: jest.fn().mockImplementation(() => Promise.resolve(row)),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn().mockImplementation(({ data }) => {
          row = { ...row, ...data };
          return Promise.resolve(row);
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({ phone: '09120000000' }),
      },
    };
    sms = {
      isConfigured: jest.fn(() => false),
      send: jest.fn().mockResolvedValue({}),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: PrismaService, useValue: prisma },
        { provide: IranPayamakService, useValue: sms },
      ],
    }).compile();
    service = module.get(NotificationsService);
  });

  const publish = (channels?: NotificationChannel[]) =>
    service.publish({
      userId: 'u1',
      type: 'attendance',
      title: 'غیبت',
      channels,
    });
  const publishSms = () =>
    publish([NotificationChannel.IN_APP, NotificationChannel.SMS]);

  it('defaults to in-app only and records it as already delivered', async () => {
    await publish();
    expect(prisma.notificationDelivery.upsert).toHaveBeenCalledTimes(1);
    const { create } = prisma.notificationDelivery.upsert.mock.calls[0][0];
    expect(create.channel).toBe(NotificationChannel.IN_APP);
    expect(create.status).toBe(NotificationDeliveryStatus.SENT);
    expect(create.sentAt).toBeInstanceOf(Date);
  });

  it('writes the SMS outbox row as pending, with the phone snapshotted', async () => {
    await publishSms();
    const outbox = prisma.notificationDelivery.upsert.mock.calls
      .map((call) => call[0].create)
      .find((created) => created.channel === NotificationChannel.SMS);
    expect(outbox.status).toBe(NotificationDeliveryStatus.PENDING);
    expect(outbox.sentAt).toBeNull();
    expect(outbox.destination).toBe('09120000000');
  });

  it('sends the SMS at once instead of waiting for the cron', async () => {
    sms.isConfigured.mockReturnValue(true);
    await publishSms();
    await service.whenIdle();
    expect(sms.send).toHaveBeenCalledWith('09120000000', 'غیبت\nزنگ اول');
    expect(row.status).toBe(NotificationDeliveryStatus.SENT);
    expect(row.sentAt).toBeInstanceOf(Date);
  });

  it('leaves the row queued when no gateway is configured', async () => {
    await publishSms();
    await service.whenIdle();
    expect(sms.send).not.toHaveBeenCalled();
    expect(row.status).toBe(NotificationDeliveryStatus.PENDING);
  });

  /** Roll-call must not fail because a parent's SMS did. */
  it('records a provider failure on the row without failing publish', async () => {
    sms.isConfigured.mockReturnValue(true);
    sms.send.mockRejectedValue(new Error('اعتبار پنل کافی نیست'));
    await expect(publishSms()).resolves.toMatchObject({ id: 'n1' });
    await service.whenIdle();
    expect(row.status).toBe(NotificationDeliveryStatus.FAILED);
    expect(row.lastError).toBe('اعتبار پنل کافی نیست');
  });

  it('never sends a row another path already claimed', async () => {
    sms.isConfigured.mockReturnValue(true);
    prisma.notificationDelivery.updateMany.mockResolvedValue({ count: 0 });
    await publishSms();
    await service.whenIdle();
    expect(sms.send).not.toHaveBeenCalled();
  });

  it('skips a row with no destination rather than attempting it', async () => {
    sms.isConfigured.mockReturnValue(true);
    row.destination = null;
    prisma.user.findUnique.mockResolvedValue({ phone: null });
    await publishSms();
    await service.whenIdle();
    expect(sms.send).not.toHaveBeenCalled();
    expect(row.status).toBe(NotificationDeliveryStatus.SKIPPED);
  });

  it('has the cron leave alone a delivery the immediate sender still owns', async () => {
    sms.isConfigured.mockReturnValue(true);
    expect(await service.deliverSms()).toBe('صف پیامک خالی بود');
    const { where } = prisma.notificationDelivery.findMany.mock.calls[0][0];
    // Only rows older than the one-minute handoff window are picked up here.
    const age = Date.now() - (where.createdAt.lt as Date).getTime();
    expect(age).toBeGreaterThanOrEqual(60_000);
    expect(age).toBeLessThan(65_000);
  });

  it('reports the gateway rather than draining when it is not configured', async () => {
    expect(await service.deliverSms()).toBe(
      'درگاه پیامک تنظیم نشده است؛ صف بدون تغییر باقی ماند',
    );
    expect(prisma.notificationDelivery.findMany).not.toHaveBeenCalled();
  });

  it('does not look up a phone number when no SMS channel is requested', async () => {
    await publish();
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('marks a deduped notification unread again instead of duplicating it', async () => {
    await service.publish({
      userId: 'u1',
      type: 'attendance',
      title: 'غیبت',
      dedupeKey: 'k1',
    });
    expect(prisma.notification.create).not.toHaveBeenCalled();
    expect(prisma.notification.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { dedupeKey: 'k1' },
        update: expect.objectContaining({ readAt: null }),
      }),
    );
  });

  it('revokes by dedupe key', async () => {
    await service.revoke('k1');
    expect(prisma.notification.deleteMany).toHaveBeenCalledWith({
      where: { dedupeKey: 'k1' },
    });
  });

  it('scopes outbox queries and counts by schoolId for A/B isolation', async () => {
    const SCHOOL_A = '11111111-1111-4111-8111-111111111111';
    const groupBy = jest.fn().mockResolvedValue([]);
    (prisma.notificationDelivery as Record<string, jest.Mock>)['groupBy'] =
      groupBy;

    await service.outbox(NotificationChannel.SMS, undefined, SCHOOL_A);

    expect(prisma.notificationDelivery.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          notification: { schoolId: SCHOOL_A },
          channel: NotificationChannel.SMS,
        }),
      }),
    );
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { notification: { schoolId: SCHOOL_A } },
      }),
    );
  });
});
