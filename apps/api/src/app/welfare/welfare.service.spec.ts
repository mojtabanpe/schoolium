import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ActivityKind, ConsentStatus, EnrollmentStatus, Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { WelfareService } from './welfare.service';

const staff: AuthenticatedUser = { id: 'w1', role: Role.ADMIN, permissions: ['manage_welfare'] } as AuthenticatedUser;
const parent: AuthenticatedUser = { id: 'p1', role: Role.PARENT, permissions: [] } as AuthenticatedUser;
const student: AuthenticatedUser = { id: 's1', role: Role.STUDENT, permissions: [] } as AuthenticatedUser;

describe('WelfareService', () => {
  let service: WelfareService;
  let prisma: Record<string, Record<string, jest.Mock>>;
  let notifications: { publish: jest.Mock; revoke: jest.Mock };

  const activity = (capacity: number, enrollments: unknown[] = [], extra: Record<string, unknown> = {}) => ({
    id: 'act1', title: 'اردوی علمی', kind: ActivityKind.TRIP, capacity, isPublished: true,
    requiresConsent: false, registrationClosesAt: null, enrollments, ...extra,
  });

  beforeEach(async () => {
    prisma = {
      activity: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue(activity(2)), create: jest.fn(), update: jest.fn() },
      activityEnrollment: {
        findUnique: jest.fn(),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(({ data }: { data: unknown }) => Promise.resolve({ id: 'en1', ...(data as object) })),
        update: jest.fn().mockResolvedValue({ id: 'en1' }),
      },
      consentForm: { findMany: jest.fn(), findUnique: jest.fn(), upsert: jest.fn(), update: jest.fn().mockResolvedValue({ id: 'cf1' }) },
      buffetMenu: { findUnique: jest.fn(), findMany: jest.fn(), upsert: jest.fn() },
      buffetOrder: { findUnique: jest.fn(), findMany: jest.fn().mockResolvedValue([]), upsert: jest.fn().mockResolvedValue({ id: 'o1' }), delete: jest.fn() },
      appRecord: { findMany: jest.fn().mockResolvedValue([{ payload: { parent_id: 'p1', student_id: 's1' } }]) },
    };
    notifications = { publish: jest.fn(), revoke: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WelfareService,
        { provide: PrismaService, useValue: prisma },
        { provide: NotificationsService, useValue: notifications },
      ],
    }).compile();
    service = module.get(WelfareService);
  });

  it('waitlists rather than refuses once the activity is full', async () => {
    prisma['activity']['findUnique'].mockResolvedValue(
      activity(1, [{ id: 'e0', studentId: 'sX', status: EnrollmentStatus.ENROLLED, position: 1 }]),
    );
    const enrollment = await service.enroll('act1', { studentId: 's1' }, student);
    expect(enrollment).toMatchObject({ status: EnrollmentStatus.WAITLISTED, position: 2 });
  });

  it('promotes the longest-waiting student when a seat is freed', async () => {
    prisma['activityEnrollment']['findUnique'].mockResolvedValue({
      id: 'en1', activityId: 'act1', studentId: 'sX', status: EnrollmentStatus.ENROLLED, activity: { title: 'اردوی علمی' },
    });
    prisma['activityEnrollment']['findFirst'].mockResolvedValue({ id: 'en2', studentId: 's1', position: 2 });
    const result = await service.cancelEnrollment('en1', staff);
    expect(prisma['activityEnrollment']['findFirst'].mock.calls[0][0].orderBy).toEqual({ position: 'asc' });
    expect(result).toEqual({ promoted: 's1' });
    expect(notifications.publish).toHaveBeenCalledWith(expect.objectContaining({ userId: 's1', type: 'welfare.enrollment' }));
  });

  it('does not promote anyone when a waitlisted place is withdrawn', async () => {
    prisma['activityEnrollment']['findUnique'].mockResolvedValue({
      id: 'en2', activityId: 'act1', studentId: 's1', status: EnrollmentStatus.WAITLISTED, activity: { title: 'اردو' },
    });
    await expect(service.cancelEnrollment('en2', staff)).resolves.toEqual({ promoted: null });
    expect(prisma['activityEnrollment']['findFirst']).not.toHaveBeenCalled();
  });

  it('refuses enrolment after registration has closed, and a second one', async () => {
    prisma['activity']['findUnique'].mockResolvedValue(activity(5, [], { registrationClosesAt: new Date('2020-01-01') }));
    await expect(service.enroll('act1', { studentId: 's1' }, student)).rejects.toBeInstanceOf(BadRequestException);

    prisma['activity']['findUnique'].mockResolvedValue(
      activity(5, [{ id: 'e1', studentId: 's1', status: EnrollmentStatus.ENROLLED, position: 1 }]),
    );
    await expect(service.enroll('act1', { studentId: 's1' }, student)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('raises a consent form and asks the parents when a trip needs one', async () => {
    prisma['activity']['findUnique'].mockResolvedValue(activity(5, [], { requiresConsent: true }));
    await service.enroll('act1', { studentId: 's1' }, student);
    expect(prisma['consentForm']['upsert']).toHaveBeenCalled();
    expect(notifications.publish).toHaveBeenCalledWith(expect.objectContaining({ userId: 'p1', type: 'welfare.consent' }));
  });

  it('records who signed, and only lets a parent sign once', async () => {
    prisma['consentForm']['findUnique'].mockResolvedValue({ id: 'cf1', activityId: 'act1', studentId: 's1', status: ConsentStatus.PENDING });
    prisma['activityEnrollment']['findUnique'].mockResolvedValue(null);
    await service.decideConsent('cf1', { status: ConsentStatus.GRANTED, signedName: 'مادر علی' }, parent);
    expect(prisma['consentForm']['update'].mock.calls[0][0].data).toMatchObject({ signedName: 'مادر علی', parentId: 'p1' });

    prisma['consentForm']['findUnique'].mockResolvedValue({ id: 'cf1', activityId: 'act1', studentId: 's1', status: ConsentStatus.GRANTED });
    await expect(service.decideConsent('cf1', { status: ConsentStatus.DECLINED, signedName: 'x' }, parent)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.decideConsent('cf1', { status: ConsentStatus.GRANTED, signedName: 'x' }, student)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('frees the seat when a parent refuses permission', async () => {
    prisma['consentForm']['findUnique'].mockResolvedValue({ id: 'cf1', activityId: 'act1', studentId: 's1', status: ConsentStatus.PENDING });
    prisma['activityEnrollment']['findUnique']
      .mockResolvedValueOnce({ id: 'en1', status: EnrollmentStatus.ENROLLED })
      .mockResolvedValueOnce({ id: 'en1', activityId: 'act1', studentId: 's1', status: EnrollmentStatus.ENROLLED, activity: { title: 'اردو' } });
    await service.decideConsent('cf1', { status: ConsentStatus.DECLINED, signedName: 'مادر علی' }, parent);
    expect(prisma['activityEnrollment']['update']).toHaveBeenCalledWith({ where: { id: 'en1' }, data: { status: EnrollmentStatus.CANCELLED } });
  });

  it('closes buffet orders at the menu’s own cutoff', async () => {
    prisma['buffetMenu']['findUnique'].mockResolvedValue({
      id: 'm1', isPublished: true, orderCutoffAt: new Date('2020-01-01'), items: [{ id: 'i1', name: 'ساندویچ', price: 50 }],
    });
    await expect(service.order('m1', { studentId: 's1', itemId: 'i1', quantity: 1 }, student)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('copies the price at order time and refuses an item not on the menu', async () => {
    prisma['buffetMenu']['findUnique'].mockResolvedValue({
      id: 'm1', isPublished: true, orderCutoffAt: new Date(Date.now() + 86_400_000), items: [{ id: 'i1', name: 'ساندویچ', price: 50 }],
    });
    await service.order('m1', { studentId: 's1', itemId: 'i1', quantity: 2 }, student);
    expect(prisma['buffetOrder']['upsert'].mock.calls[0][0].create).toMatchObject({ unitPrice: 50, itemName: 'ساندویچ', quantity: 2 });
    await expect(service.order('m1', { studentId: 's1', itemId: 'iX', quantity: 1 }, student)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a menu whose cutoff falls after the day it is served', async () => {
    await expect(
      service.saveMenu({ serveOn: '2026-09-01', orderCutoffAt: '2026-09-05T00:00:00.000Z', items: [{ id: 'i1', name: 'x', price: 1 }] }, staff),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
