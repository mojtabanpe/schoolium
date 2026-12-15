import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaService } from '../prisma/prisma.service';
import {
  assertSubdomainAllowed,
  provisionTrialSchool,
} from './provision-trial-school.lib';

const describeLive = process.env['DATABASE_URL'] ? describe : describe.skip;

describeLive('provisionTrialSchool (live PostgreSQL)', () => {
  let prisma: PrismaService;
  const tag = randomUUID().slice(0, 8);

  beforeAll(async () => {
    prisma = new PrismaService(new ConfigService());
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('creates school, default site, admin membership; idempotent re-run; blocks reserved subdomain', async () => {
    const code = `prov-a-${tag}`;
    const subdomain = `prov-a-${tag}`;
    const adminEmail = `prov-a-${tag}@test.local`;
    const adminUsername = `prov-a-${tag}`;

    const first = await provisionTrialSchool(prisma, {
      name: `مدرسه آزمایشی ${tag}`,
      code,
      subdomain,
      city: 'تهران',
      trialEndsAt: new Date('2026-02-01T00:00:00.000Z'),
      adminFullName: 'مدیر آزمایشی',
      adminEmail,
      adminUsername,
    });
    expect(first.createdSchool).toBe(true);
    expect(first.createdAdmin).toBe(true);
    expect(first.passwordPlain).toBeTruthy();

    const slideCount = await prisma.appRecord.count({
      where: { schoolId: first.schoolId, sourceTable: 'public.site_slides' },
    });
    expect(slideCount).toBe(1);

    const second = await provisionTrialSchool(prisma, {
      name: `مدرسه آزمایشی ${tag}`,
      code,
      subdomain,
      city: 'تهران',
      trialEndsAt: new Date('2026-02-01T00:00:00.000Z'),
      adminFullName: 'مدیر آزمایشی',
      adminEmail,
      adminUsername,
    });
    expect(second.schoolId).toBe(first.schoolId);
    expect(second.createdSchool).toBe(false);
    expect(second.passwordRotated).toBe(false);

    await expect(
      provisionTrialSchool(prisma, {
        name: 'دیگر',
        code: `prov-b-${tag}`,
        subdomain: 'dashboard',
        adminFullName: 'x',
        adminEmail: `prov-b-${tag}@test.local`,
        adminUsername: `prov-b-${tag}`,
      }),
    ).rejects.toMatchObject({ code: 'RESERVED_SUBDOMAIN' });

    const schoolB = await provisionTrialSchool(prisma, {
      name: `مدرسه ب ${tag}`,
      code: `prov-b-${tag}`,
      subdomain: `prov-b-${tag}`,
      adminFullName: 'مدیر ب',
      adminEmail: `prov-b-${tag}@test.local`,
      adminUsername: `prov-b-${tag}`,
    });

    const adminAMemberships = await prisma.schoolMembership.findMany({
      where: { userId: first.adminUserId },
    });
    expect(adminAMemberships).toHaveLength(1);
    expect(adminAMemberships[0]?.schoolId).toBe(first.schoolId);

    const adminBMemberships = await prisma.schoolMembership.findMany({
      where: { userId: schoolB.adminUserId },
    });
    expect(adminBMemberships).toHaveLength(1);
    expect(adminBMemberships[0]?.schoolId).toBe(schoolB.schoolId);

    await expect(
      provisionTrialSchool(prisma, {
        name: 'تداخل',
        code: `prov-c-${tag}`,
        subdomain,
        adminFullName: 'مدیر ج',
        adminEmail: `prov-c-${tag}@test.local`,
        adminUsername: `prov-c-${tag}`,
      }),
    ).rejects.toMatchObject({ code: 'SUBDOMAIN_TAKEN' });

    expect(assertSubdomainAllowed).toBeDefined();
  });

  it('writes password only via CLI pattern (file, not returned on re-run)', async () => {
    const code = `prov-pw-${tag}`;
    const subdomain = `prov-pw-${tag}`;
    const passwordFile = join(tmpdir(), `schoolium-provision-${tag}.txt`);

    const created = await provisionTrialSchool(prisma, {
      name: `مدرسه رمز ${tag}`,
      code,
      subdomain,
      adminFullName: 'مدیر',
      adminEmail: `prov-pw-${tag}@test.local`,
      adminUsername: `prov-pw-${tag}`,
    });
    expect(created.passwordPlain).toBeTruthy();
    writeFileSync(passwordFile, `${created.passwordPlain}\n`, { mode: 0o600 });

    const rerun = await provisionTrialSchool(prisma, {
      name: `مدرسه رمز ${tag}`,
      code,
      subdomain,
      adminFullName: 'مدیر',
      adminEmail: `prov-pw-${tag}@test.local`,
      adminUsername: `prov-pw-${tag}`,
    });
    expect(rerun.passwordPlain).toBeUndefined();
    unlinkSync(passwordFile);
  });
});
