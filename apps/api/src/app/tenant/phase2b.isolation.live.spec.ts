import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import {
  AttachmentOwnerType,
  BehaviorReportKind,
  InvoiceStatus,
  PeriodKind,
  Role,
  SuggestionCategory,
} from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { DataService } from '../data/data.service';
import { MessagesService } from '../messages/messages.service';
import { PrismaService } from '../prisma/prisma.service';
import { TenantService } from './tenant.service';
import { runWithSchoolId } from './tenant-context';

const describeLive = process.env['DATABASE_URL'] ? describe : describe.skip;

describeLive('Phase 2B multi-tenant A/B isolation (live PostgreSQL)', () => {
  let prisma: PrismaService;
  let messages: MessagesService;

  const tag = randomUUID().slice(0, 8);
  const schoolAId = randomUUID();
  const schoolBId = randomUUID();
  const adminAId = randomUUID();
  const adminBId = randomUUID();
  const studentAId = randomUUID();
  const studentBId = randomUUID();
  const classAId = randomUUID();
  const subjectAId = randomUUID();

  const adminA: AuthenticatedUser = {
    id: adminAId,
    email: `p2b-admin-a-${tag}@test.local`,
    username: `p2b-admin-a-${tag}`,
    fullName: 'مدیر مدرسه الف',
    role: Role.ADMIN,
    permissions: ['manage_messages'],
    schoolId: schoolAId,
  };
  const adminB: AuthenticatedUser = {
    id: adminBId,
    email: `p2b-admin-b-${tag}@test.local`,
    username: `p2b-admin-b-${tag}`,
    fullName: 'مدیر مدرسه ب',
    role: Role.ADMIN,
    permissions: ['manage_messages'],
    schoolId: schoolBId,
  };

  beforeAll(async () => {
    prisma = new PrismaService(new ConfigService());
    await prisma.$connect();
    const tenant = new TenantService(prisma);
    messages = new MessagesService(new DataService(prisma, tenant), prisma);

    await prisma.school.createMany({
      data: [
        {
          id: schoolAId,
          code: `p2b-a-${tag}`,
          name: `Phase2B School A ${tag}`,
          subdomain: `p2b-a-${tag}`,
          published: true,
        },
        {
          id: schoolBId,
          code: `p2b-b-${tag}`,
          name: `Phase2B School B ${tag}`,
          subdomain: `p2b-b-${tag}`,
          published: true,
        },
      ],
    });

    await prisma.user.createMany({
      data: [
        {
          id: adminAId,
          email: adminA.email,
          username: adminA.username,
          passwordHash: 'test-hash',
          fullName: adminA.fullName,
          role: Role.ADMIN,
        },
        {
          id: adminBId,
          email: adminB.email,
          username: adminB.username,
          passwordHash: 'test-hash',
          fullName: adminB.fullName,
          role: Role.ADMIN,
        },
        {
          id: studentAId,
          email: `p2b-stu-a-${tag}@test.local`,
          username: `p2b-stu-a-${tag}`,
          passwordHash: 'test-hash',
          fullName: 'دانش‌آموز مدرسه الف',
          role: Role.STUDENT,
          classId: classAId,
        },
        {
          id: studentBId,
          email: `p2b-stu-b-${tag}@test.local`,
          username: `p2b-stu-b-${tag}`,
          passwordHash: 'test-hash',
          fullName: 'دانش‌آموز مدرسه ب',
          role: Role.STUDENT,
        },
      ],
    });

    await prisma.schoolMembership.createMany({
      data: [
        { userId: adminAId, schoolId: schoolAId, schoolRole: Role.ADMIN },
        { userId: studentAId, schoolId: schoolAId, schoolRole: Role.STUDENT },
        { userId: adminBId, schoolId: schoolBId, schoolRole: Role.ADMIN },
        { userId: studentBId, schoolId: schoolBId, schoolRole: Role.STUDENT },
      ],
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.school.deleteMany({
      where: { id: { in: [schoolAId, schoolBId] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [adminAId, adminBId, studentAId, studentBId] } },
    });
    await prisma.$disconnect();
  });

  it('isolates GET /api/messages/recipients so School A and School B never see each other users', async () => {
    const recA = await runWithSchoolId(
      schoolAId,
      async () => await messages.recipients(adminA),
    );
    const recB = await runWithSchoolId(
      schoolBId,
      async () => await messages.recipients(adminB),
    );

    const idsA = recA.map((u) => u.id);
    const idsB = recB.map((u) => u.id);

    expect(idsA).toContain(studentAId);
    expect(idsA).not.toContain(studentBId);
    expect(idsA).not.toContain(adminBId);

    expect(idsB).toContain(studentBId);
    expect(idsB).not.toContain(studentAId);
    expect(idsB).not.toContain(adminAId);
  });

  it('isolates finance (TuitionPlan, Invoice) between School A and School B, including findUnique by UUID', async () => {
    const { plan, invoice } = await runWithSchoolId(schoolAId, async () => {
      const createdPlan = await prisma.tuitionPlan.create({
        data: {
          title: `شهریه پایه الف ${tag}`,
          academicYear: '1405-1406',
          createdById: adminAId,
        },
      });
      const createdInvoice = await prisma.invoice.create({
        data: {
          studentId: studentAId,
          planId: createdPlan.id,
          title: `فاکتور الف ${tag}`,
          amount: 10_000_000,
          dueDate: new Date('2027-01-15T00:00:00Z'),
          status: InvoiceStatus.ISSUED,
          issuedById: adminAId,
        },
      });
      return { plan: createdPlan, invoice: createdInvoice };
    });

    expect(plan.schoolId).toBe(schoolAId);
    expect(invoice.schoolId).toBe(schoolAId);

    const seenByB = await runWithSchoolId(schoolBId, async () => ({
      plans: await prisma.tuitionPlan.findMany(),
      invoices: await prisma.invoice.findMany(),
      invoiceById: await prisma.invoice.findUnique({
        where: { id: invoice.id },
        select: { id: true, title: true },
      }),
    }));

    expect(seenByB.plans).toHaveLength(0);
    expect(seenByB.invoices).toHaveLength(0);
    expect(seenByB.invoiceById).toBeNull();
  });

  it('isolates academics (SchoolPeriod with same sortOrder, ClassSubject, WeeklyScheduleEntry) between School A and School B', async () => {
    const periodA = await runWithSchoolId(
      schoolAId,
      async () =>
        await prisma.schoolPeriod.create({
          data: {
            name: 'زنگ اول الف',
            kind: PeriodKind.CLASS,
            startMinute: 480,
            endMinute: 540,
            sortOrder: 1,
          },
        }),
    );

    // School B can create its own sortOrder: 1 without colliding with School A
    const periodB = await runWithSchoolId(
      schoolBId,
      async () =>
        await prisma.schoolPeriod.create({
          data: {
            name: 'زنگ اول ب',
            kind: PeriodKind.CLASS,
            startMinute: 480,
            endMinute: 540,
            sortOrder: 1,
          },
        }),
    );

    await runWithSchoolId(schoolAId, async () => {
      await prisma.classSubject.create({
        data: { classId: classAId, subjectId: subjectAId, teacherId: adminAId },
      });
      await prisma.weeklyScheduleEntry.create({
        data: {
          classId: classAId,
          subjectId: subjectAId,
          weekday: 0,
          periodId: periodA.id,
          teacherId: adminAId,
        },
      });
    });

    const bAcademics = await runWithSchoolId(schoolBId, async () => ({
      periods: await prisma.schoolPeriod.findMany(),
      classSubjects: await prisma.classSubject.findMany(),
      schedule: await prisma.weeklyScheduleEntry.findMany(),
    }));

    expect(bAcademics.periods.map((p) => p.id)).toEqual([periodB.id]);
    expect(bAcademics.classSubjects).toHaveLength(0);
    expect(bAcademics.schedule).toHaveLength(0);
  });

  it('isolates behavior, suggestions, welfare (BuffetMenu with same serveOn), student profiles, materials, and attachments', async () => {
    const serveDate = new Date('2027-02-01T00:00:00.000Z');

    await runWithSchoolId(schoolAId, async () => {
      await prisma.behaviorReport.create({
        data: {
          studentId: studentAId,
          reportedById: adminAId,
          kind: BehaviorReportKind.ACADEMIC,
          title: 'تقدیر الف',
          body: 'عملکرد عالی',
          occurredOn: serveDate,
        },
      });
      await prisma.suggestion.create({
        data: {
          authorId: studentAId,
          category: SuggestionCategory.EDUCATION,
          title: 'پیشنهاد الف',
          body: 'متن پیشنهاد مدرسه الف',
        },
      });
      await prisma.buffetMenu.create({
        data: {
          serveOn: serveDate,
          orderCutoffAt: new Date('2027-01-31T18:00:00.000Z'),
          items: [{ id: 'i1', name: 'میان وعده الف', price: 50000 }],
          isPublished: true,
          createdById: adminAId,
        },
      });
      await prisma.studentProfile.create({
        data: { studentId: studentAId, nationalId: '1234567890' },
      });
      await prisma.courseMaterial.create({
        data: {
          title: 'جزوه الف',
          uploadedById: adminAId,
        },
      });
      await prisma.attachment.create({
        data: {
          ownerType: AttachmentOwnerType.STUDENT_DOCUMENT,
          ownerId: studentAId,
          path: `schools/${schoolAId}/doc.pdf`,
          fileName: 'doc.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 1024,
          uploadedById: adminAId,
        },
      });
    });

    // School B can also create a BuffetMenu on the same serveDate without colliding
    const menuB = await runWithSchoolId(
      schoolBId,
      async () =>
        await prisma.buffetMenu.create({
          data: {
            serveOn: serveDate,
            orderCutoffAt: new Date('2027-01-31T18:00:00.000Z'),
            items: [{ id: 'i2', name: 'میان وعده ب', price: 60000 }],
            isPublished: true,
            createdById: adminBId,
          },
        }),
    );

    const seenByB = await runWithSchoolId(schoolBId, async () => ({
      behaviors: await prisma.behaviorReport.findMany(),
      suggestions: await prisma.suggestion.findMany(),
      menus: await prisma.buffetMenu.findMany(),
      profiles: await prisma.studentProfile.findMany(),
      materials: await prisma.courseMaterial.findMany(),
      attachments: await prisma.attachment.findMany(),
    }));

    expect(seenByB.behaviors).toHaveLength(0);
    expect(seenByB.suggestions).toHaveLength(0);
    expect(seenByB.menus.map((m) => m.id)).toEqual([menuB.id]);
    expect(seenByB.profiles).toHaveLength(0);
    expect(seenByB.materials).toHaveLength(0);
    expect(seenByB.attachments).toHaveLength(0);
  });
});
