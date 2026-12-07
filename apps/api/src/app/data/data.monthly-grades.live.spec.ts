import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { TenantService } from '../tenant/tenant.service';
import { DataService } from './data.service';

const describeLive = process.env['DATABASE_URL'] ? describe : describe.skip;

describeLive(
  'DataService.upsertMonthlyGrades (live PostgreSQL A/B isolation)',
  () => {
    let prisma: PrismaService;
    let dataService: DataService;

    const runTag = randomUUID().slice(0, 8);
    const schoolAId = randomUUID();
    const schoolBId = randomUUID();
    const classId = randomUUID();
    const subjectId = randomUUID();
    const studentAId = randomUUID();
    const studentBId = randomUUID();
    const adminA: AuthenticatedUser = {
      id: randomUUID(),
      email: `admin-a-${runTag}@test.local`,
      username: `admin-a-${runTag}`,
      fullName: 'مدیر مدرسه الف',
      role: Role.ADMIN,
      permissions: ['manage_grades'],
      schoolId: schoolAId,
    };

    beforeAll(async () => {
      prisma = new PrismaService(new ConfigService());
      await prisma.$connect();
      dataService = new DataService(prisma, new TenantService(prisma));

      await prisma.school.createMany({
        data: [
          {
            id: schoolAId,
            code: `test-mg-a-${runTag}`,
            name: `Test School A ${runTag}`,
            subdomain: `test-mg-a-${runTag}`,
            published: true,
          },
          {
            id: schoolBId,
            code: `test-mg-b-${runTag}`,
            name: `Test School B ${runTag}`,
            subdomain: `test-mg-b-${runTag}`,
            published: true,
          },
        ],
      });

      await prisma.user.createMany({
        data: [
          {
            id: studentAId,
            email: `stu-a-${runTag}@test.local`,
            username: `stu-a-${runTag}`,
            passwordHash: 'not-used-in-test',
            fullName: 'دانش‌آموز مدرسه الف',
            role: Role.STUDENT,
            classId,
          },
          {
            id: studentBId,
            email: `stu-b-${runTag}@test.local`,
            username: `stu-b-${runTag}`,
            passwordHash: 'not-used-in-test',
            fullName: 'دانش‌آموز مدرسه ب',
            role: Role.STUDENT,
            classId,
          },
        ],
      });

      await prisma.schoolMembership.createMany({
        data: [
          { userId: studentAId, schoolId: schoolAId, schoolRole: Role.STUDENT },
          { userId: studentBId, schoolId: schoolBId, schoolRole: Role.STUDENT },
        ],
      });
    });

    afterAll(async () => {
      if (!prisma) return;
      await prisma.appRecord.deleteMany({
        where: { schoolId: { in: [schoolAId, schoolBId] } },
      });
      await prisma.schoolMembership.deleteMany({
        where: { schoolId: { in: [schoolAId, schoolBId] } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: [studentAId, studentBId] } },
      });
      await prisma.school.deleteMany({
        where: { id: { in: [schoolAId, schoolBId] } },
      });
      await prisma.$disconnect();
    });

    it('upserts a monthly grade for a student in the same school and persists it under schoolAId', async () => {
      const result = await dataService.execute(
        {
          table: 'monthly_grades',
          operation: 'upsert',
          values: [
            {
              class_id: classId,
              student_id: studentAId,
              subject_id: subjectId,
              month: '1405-09',
              assessment_slot: 1,
              score: 18.5,
            },
          ],
        },
        adminA,
        schoolAId,
      );

      expect(result.error).toBeNull();
      expect(Array.isArray(result.data)).toBe(true);
      const rows = result.data as Record<string, unknown>[];
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        student_id: studentAId,
        class_id: classId,
        subject_id: subjectId,
        month: '1405-09',
        assessment_slot: 1,
        score: 18.5,
      });

      const persisted = await prisma.appRecord.findMany({
        where: { schoolId: schoolAId, sourceTable: 'public.monthly_grades' },
      });
      expect(persisted).toHaveLength(1);
    });

    it('rejects upserting a monthly grade for a student belonging to another school (School B)', async () => {
      await expect(
        dataService.execute(
          {
            table: 'monthly_grades',
            operation: 'upsert',
            values: [
              {
                class_id: classId,
                student_id: studentBId,
                subject_id: subjectId,
                month: '1405-09',
                assessment_slot: 1,
                score: 20,
              },
            ],
          },
          adminA,
          schoolAId,
        ),
      ).rejects.toThrow('دانش‌آموز در کلاس انتخاب‌شده ثبت نشده است');

      const leaked = await prisma.appRecord.findMany({
        where: { schoolId: schoolBId, sourceTable: 'public.monthly_grades' },
      });
      expect(leaked).toHaveLength(0);
    });
  },
);
