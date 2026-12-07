import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { CounselingAppointmentStatus, Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { COUNSELING_PERMISSION, CounselingService } from './counseling.service';

const counselor: AuthenticatedUser = { id: 'c1', role: Role.ADMIN, permissions: [COUNSELING_PERMISSION] } as AuthenticatedUser;
const student: AuthenticatedUser = { id: 's1', role: Role.STUDENT, permissions: [] } as AuthenticatedUser;
const parent: AuthenticatedUser = { id: 'p1', role: Role.PARENT, permissions: [] } as AuthenticatedUser;
const superAdmin: AuthenticatedUser = { id: 'root', role: Role.SUPER_ADMIN, permissions: [] } as AuthenticatedUser;

describe('CounselingService', () => {
  let service: CounselingService;
  let prisma: Record<string, Record<string, jest.Mock>>;
  let notifications: { publish: jest.Mock; revoke: jest.Mock };

  beforeEach(async () => {
    prisma = {
      counselorAvailability: {
        findMany: jest.fn().mockResolvedValue([{ id: 'av1', counselorId: 'c1', weekday: 1, startMinute: 540, endMinute: 660, slotMinutes: 30 }]),
        deleteMany: jest.fn(),
        create: jest.fn(),
      },
      counselingAppointment: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        create: jest.fn().mockResolvedValue({ id: 'ap1' }),
        update: jest.fn().mockResolvedValue({ id: 'ap1' }),
      },
      counselingThread: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue({ id: 'th1', counselorId: 'c1', studentId: 's1', isClosed: false }),
        findUnique: jest.fn().mockResolvedValue({ id: 'th1', counselorId: 'c1', studentId: 's1' }),
        create: jest.fn().mockResolvedValue({ id: 'th1' }),
        update: jest.fn(),
      },
      counselingMessage: { create: jest.fn().mockResolvedValue({ id: 'm1' }), updateMany: jest.fn() },
      user: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue({ id: 'c1' }) },
      appRecord: { findMany: jest.fn().mockResolvedValue([{ payload: { parent_id: 'p1', student_id: 's1' } }]) },
      $transaction: jest.fn(),
    };
    prisma['$transaction'].mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
    notifications = { publish: jest.fn(), revoke: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CounselingService,
        { provide: PrismaService, useValue: prisma },
        { provide: NotificationsService, useValue: notifications },
      ],
    }).compile();
    service = module.get(CounselingService);
  });

  /** The whole point of P3-2: management is not a participant, however senior. */
  it('scopes threads to the caller and gives a super admin no way in', async () => {
    await service.threads(superAdmin);
    expect(prisma['counselingThread']['findMany'].mock.calls[0][0].where).toEqual({ studentId: 'root' });

    await service.threads(counselor);
    expect(prisma['counselingThread']['findMany'].mock.calls[1][0].where).toEqual({ counselorId: 'c1' });

    await service.threads(parent);
    expect(prisma['counselingThread']['findMany'].mock.calls[2][0].where).toEqual({ studentId: { in: ['s1'] } });
  });

  it('reads a thread through the same scope, so a stranger gets a not-found', async () => {
    prisma['counselingThread']['findFirst'].mockResolvedValue(null);
    await expect(service.thread('th1', superAdmin)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma['counselingThread']['findFirst'].mock.calls[0][0].where).toMatchObject({ id: 'th1', studentId: 'root' });
  });

  it('keeps the counsellor’s private note out of the family’s copy', async () => {
    prisma['counselingAppointment']['findMany'].mockResolvedValue([
      { id: 'ap1', counselorId: 'c1', studentId: 's1', privateNote: 'محرمانه' },
    ]);
    const asFamily = await service.appointments(parent);
    expect(asFamily[0].privateNote).toBeNull();
    const asCounselor = await service.appointments(counselor);
    expect(asCounselor[0].privateNote).toBe('محرمانه');
  });

  it('books only a time the counsellor actually published', async () => {
    // Monday 09:30 UTC is inside 09:00–11:00 and on a 30-minute boundary.
    const monday = new Date(Date.now() + 7 * 86_400_000);
    monday.setUTCDate(monday.getUTCDate() + ((1 - monday.getUTCDay() + 7) % 7));
    monday.setUTCHours(9, 30, 0, 0);
    await expect(service.book({ counselorId: 'c1', studentId: 's1', startsAt: monday.toISOString() }, student)).resolves.toEqual({ id: 'ap1' });

    monday.setUTCHours(9, 20, 0, 0);
    await expect(service.book({ counselorId: 'c1', studentId: 's1', startsAt: monday.toISOString() }, student)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a booking in the past and one for someone else’s child', async () => {
    await expect(service.book({ counselorId: 'c1', studentId: 's1', startsAt: '2020-01-06T09:30:00.000Z' }, student)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.book({ counselorId: 'c1', studentId: 'sX', startsAt: new Date(Date.now() + 86_400_000).toISOString() }, parent)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('turns a lost race for the same slot into a clear message', async () => {
    prisma['counselingAppointment']['create'].mockRejectedValue(new Error('unique constraint'));
    const monday = new Date(Date.now() + 7 * 86_400_000);
    monday.setUTCDate(monday.getUTCDate() + ((1 - monday.getUTCDay() + 7) % 7));
    monday.setUTCHours(9, 30, 0, 0);
    await expect(service.book({ counselorId: 'c1', studentId: 's1', startsAt: monday.toISOString() }, student)).rejects.toThrow('رزرو شد');
  });

  it('lets a family cancel but not confirm, and never write the private note', async () => {
    prisma['counselingAppointment']['findUnique'].mockResolvedValue({
      id: 'ap1', counselorId: 'c1', studentId: 's1', requestedById: 'p1', startsAt: new Date(),
    });
    await expect(service.updateAppointment('ap1', { status: CounselingAppointmentStatus.CONFIRMED }, parent)).rejects.toBeInstanceOf(ForbiddenException);
    await service.updateAppointment('ap1', { status: CounselingAppointmentStatus.CANCELLED, privateNote: 'x' }, parent);
    expect(prisma['counselingAppointment']['update'].mock.calls[0][0].data).not.toHaveProperty('privateNote');
  });

  it('drops slots that are already taken', async () => {
    const monday = new Date(Date.now() + 86_400_000);
    monday.setUTCDate(monday.getUTCDate() + ((1 - monday.getUTCDay() + 7) % 7));
    monday.setUTCHours(9, 0, 0, 0);
    prisma['counselingAppointment']['findMany'].mockResolvedValue([{ startsAt: monday }]);
    const open = await service.slots('c1', 10);
    expect(open.some((slot) => slot.startsAt === monday.toISOString())).toBe(false);
    expect(open.length).toBeGreaterThan(0);
  });

  it('tells the other participants without quoting the message', async () => {
    await service.reply('th1', { body: 'سلام' }, student);
    const titles = notifications.publish.mock.calls.map((call) => call[0]);
    expect(titles.map((row) => row.userId).sort()).toEqual(['c1', 'p1']);
    expect(titles.every((row) => !row.body)).toBe(true);
  });

  it('refuses a reply to a closed thread', async () => {
    prisma['counselingThread']['findFirst'].mockResolvedValue({ id: 'th1', isClosed: true });
    await expect(service.reply('th1', { body: 'x' }, student)).rejects.toBeInstanceOf(BadRequestException);
  });
});
