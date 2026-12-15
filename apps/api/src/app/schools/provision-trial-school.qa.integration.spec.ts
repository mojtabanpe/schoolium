import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { Role } from '../../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import {
  provisionTrialSchool,
  ProvisionSchoolError,
} from './provision-trial-school.lib';

const describeLive = process.env['DATABASE_URL'] ? describe : describe.skip;

describeLive('provisionTrialSchool QA fixes (live PostgreSQL)', () => {
  let prisma: PrismaService;
  const tag = randomUUID().slice(0, 8);

  beforeAll(async () => {
    prisma = new PrismaService(new ConfigService());
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('1) re-run does not overwrite existing site_settings payloads', async () => {
    const code = `qa-site-${tag}`;
    const subdomain = `qa-site-${tag}`;
    const email = `qa-site-${tag}@test.local`;
    const base = {
      name: 'مدرسه QA سایت',
      code,
      subdomain,
      adminFullName: 'مدیر',
      adminEmail: email,
      adminUsername: `qa-site-${tag}`,
      trialEndsAt: new Date('2027-03-01T23:59:59.999Z'),
    };
    await provisionTrialSchool(prisma, base);
    const school = await prisma.school.findUniqueOrThrow({ where: { code } });
    const phoneRec = await prisma.appRecord.findUniqueOrThrow({
      where: {
        schoolId_sourceTable_sourceId: {
          schoolId: school.id,
          sourceTable: 'public.site_settings',
          sourceId: 'phone',
        },
      },
    });
    const payload = phoneRec.payload as { value?: string };
    await prisma.appRecord.update({
      where: {
        schoolId_sourceTable_sourceId: {
          schoolId: school.id,
          sourceTable: 'public.site_settings',
          sourceId: 'phone',
        },
      },
      data: {
        payload: { ...payload, value: '021-9999', key: 'phone' } as never,
      },
    });

    await provisionTrialSchool(prisma, { ...base, name: base.name });

    const after = await prisma.appRecord.findUniqueOrThrow({
      where: {
        schoolId_sourceTable_sourceId: {
          schoolId: school.id,
          sourceTable: 'public.site_settings',
          sourceId: 'phone',
        },
      },
    });
    expect((after.payload as { value?: string }).value).toBe('021-9999');
  });

  it('2) re-run without trialEndsAt leaves stored trial end unchanged', async () => {
    const code = `qa-trial-${tag}`;
    const subdomain = `qa-trial-${tag}`;
    const trialEnd = new Date('2027-04-10T23:59:59.999Z');
    await provisionTrialSchool(prisma, {
      name: 'مدرسه QA trial',
      code,
      subdomain,
      trialEndsAt: trialEnd,
      adminFullName: 'مدیر',
      adminEmail: `qa-trial-${tag}@test.local`,
      adminUsername: `qa-trial-${tag}`,
    });
    await provisionTrialSchool(prisma, {
      name: 'مدرسه QA trial',
      code,
      subdomain,
      adminFullName: 'مدیر',
      adminEmail: `qa-trial-${tag}@test.local`,
      adminUsername: `qa-trial-${tag}`,
    });
    const school = await prisma.school.findUniqueOrThrow({ where: { code } });
    expect(school.trialEndsAt?.toISOString()).toBe(trialEnd.toISOString());
  });

  it('3) rolls back school when admin already belongs to another school', async () => {
    const otherSchool = await prisma.school.create({
      data: {
        name: 'مدرسه دیگر',
        code: `qa-other-${tag}`,
        subdomain: `qa-other-${tag}`,
        isDemo: true,
        published: true,
      },
    });
    const conflictUser = await prisma.user.create({
      data: {
        email: `qa-conflict-${tag}@test.local`,
        username: `qa-conflict-${tag}`,
        fullName: 'عضو مدرسه دیگر',
        role: Role.TEACHER,
        passwordHash: 'x',
        isActive: true,
      },
    });
    await prisma.schoolMembership.create({
      data: {
        userId: conflictUser.id,
        schoolId: otherSchool.id,
        schoolRole: Role.TEACHER,
      },
    });

    const failCode = `qa-fail-${tag}`;
    await expect(
      provisionTrialSchool(prisma, {
        name: 'مدرسه نیمه‌کاره',
        code: failCode,
        subdomain: `qa-fail-${tag}`,
        adminFullName: 'مدیر',
        adminEmail: conflictUser.email,
        adminUsername: conflictUser.username,
      }),
    ).rejects.toMatchObject({ code: 'ADMIN_CONFLICT' });

    expect(
      await prisma.school.findUnique({ where: { code: failCode } }),
    ).toBeNull();
  });

  it('4) rejects reusing an existing non-admin user with ADMIN_CONFLICT', async () => {
    const student = await prisma.user.create({
      data: {
        email: `qa-stu-${tag}@test.local`,
        username: `qa-stu-${tag}`,
        fullName: 'دانش‌آموز',
        role: Role.STUDENT,
        passwordHash: 'x',
        isActive: true,
      },
    });
    const code = `qa-stu-school-${tag}`;
    await expect(
      provisionTrialSchool(prisma, {
        name: 'مدرسه جدید',
        code,
        subdomain: `qa-stu-school-${tag}`,
        adminFullName: 'مدیر',
        adminEmail: student.email,
        adminUsername: student.username,
      }),
    ).rejects.toMatchObject({ code: 'ADMIN_CONFLICT' });
    expect(await prisma.school.findUnique({ where: { code } })).toBeNull();
  });

  it('5) allows idempotent re-run when same user is ADMIN of the school', async () => {
    const code = `qa-idem-${tag}`;
    const subdomain = `qa-idem-${tag}`;
    const email = `qa-idem-${tag}@test.local`;
    const first = await provisionTrialSchool(prisma, {
      name: 'مدرسه idem',
      code,
      subdomain,
      adminFullName: 'مدیر',
      adminEmail: email,
      adminUsername: `qa-idem-${tag}`,
    });
    const second = await provisionTrialSchool(prisma, {
      name: 'مدرسه idem',
      code,
      subdomain,
      adminFullName: 'مدیر',
      adminEmail: email,
      adminUsername: `qa-idem-${tag}`,
    });
    expect(second.schoolId).toBe(first.schoolId);
    expect(second.createdSchool).toBe(false);
    expect(second.passwordRotated).toBe(false);
  });
});
