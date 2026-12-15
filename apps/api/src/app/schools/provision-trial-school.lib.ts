import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client';
import { Role } from '../../generated/prisma/enums';
import { RESERVED_SUBDOMAINS } from '../tenant/reserved-subdomains';

const SUBDOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

export interface ProvisionTrialSchoolInput {
  name: string;
  code: string;
  subdomain: string;
  city?: string | null;
  trialEndsAt?: Date | null;
  adminFullName: string;
  adminEmail: string;
  adminUsername: string;
  /** When set, written on first admin create or when rotatePassword is true. */
  passwordPlain?: string;
  rotatePassword?: boolean;
  published?: boolean;
}

export interface ProvisionTrialSchoolResult {
  schoolId: string;
  code: string;
  subdomain: string;
  adminUserId: string;
  adminUsername: string;
  createdSchool: boolean;
  createdAdmin: boolean;
  passwordRotated: boolean;
  /** Present only when passwordRotated; never log this value. */
  passwordPlain?: string;
}

export class ProvisionSchoolError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'INVALID_SUBDOMAIN'
      | 'RESERVED_SUBDOMAIN'
      | 'SUBDOMAIN_TAKEN'
      | 'CODE_TAKEN'
      | 'MISSING_PASSWORD',
  ) {
    super(message);
    this.name = 'ProvisionSchoolError';
  }
}

export function normalizeSubdomain(raw: string): string {
  return raw.trim().toLowerCase();
}

export function assertSubdomainAllowed(subdomain: string): void {
  const s = normalizeSubdomain(subdomain);
  if (!s || s.length > 64 || !SUBDOMAIN_RE.test(s)) {
    throw new ProvisionSchoolError(
      'ساب‌دامنه باید فقط حروف کوچک انگلیسی، عدد و خط تیره باشد.',
      'INVALID_SUBDOMAIN',
    );
  }
  if (RESERVED_SUBDOMAINS.has(s)) {
    throw new ProvisionSchoolError(
      `ساب‌دامنه «${s}» رزرو است و برای مدرسه قابل استفاده نیست.`,
      'RESERVED_SUBDOMAIN',
    );
  }
}

export function randomProvisionPassword(): string {
  return randomBytes(18).toString('base64url');
}

export function buildDefaultSiteAppRecords(
  schoolId: string,
  schoolName: string,
  nowIso: string,
): Array<{
  sourceTable: string;
  sourceId: string;
  payload: Record<string, unknown>;
}> {
  const slideId = `default-hero-${schoolId}`;
  return [
    ...[
      ['school_name', schoolName],
      ['hero_title', `به ${schoolName} خوش آمدید`],
      ['hero_subtitle', 'اطلاعات تماس و ثبت‌نام را از منوی سایت دنبال کنید.'],
      ['address', ''],
      ['phone', ''],
      ['email', ''],
      ['postal_code', ''],
      ['working_hours', ''],
    ].map(([key, value]) => ({
      sourceTable: 'public.site_settings',
      sourceId: key,
      payload: { key, value, updated_at: nowIso },
    })),
    {
      sourceTable: 'public.site_slides',
      sourceId: slideId,
      payload: {
        id: slideId,
        title: schoolName,
        subtitle: 'سایت مدرسه با قالب پیش‌فرض اسکولیوم',
        cta_label: 'پیش‌ثبت‌نام',
        cta_url: '/preregister',
        sort_order: 1,
        is_active: true,
        created_at: nowIso,
      },
    },
  ];
}

export async function provisionTrialSchool(
  prisma: PrismaClient,
  input: ProvisionTrialSchoolInput,
): Promise<ProvisionTrialSchoolResult> {
  const code = input.code.trim();
  const subdomain = normalizeSubdomain(input.subdomain);
  assertSubdomainAllowed(subdomain);

  const existingByCode = await prisma.school.findUnique({ where: { code } });
  const existingBySub = await prisma.school.findUnique({
    where: { subdomain },
  });

  if (
    existingBySub &&
    (!existingByCode || existingBySub.id !== existingByCode.id)
  ) {
    throw new ProvisionSchoolError(
      `ساب‌دامنه «${subdomain}» قبلاً ثبت شده است.`,
      'SUBDOMAIN_TAKEN',
    );
  }

  let createdSchool = false;
  const school = existingByCode
    ? await prisma.school.update({
        where: { id: existingByCode.id },
        data: {
          name: input.name.trim(),
          subdomain,
          city: input.city?.trim() || null,
          isDemo: false,
          published: input.published ?? true,
          trialEndsAt: input.trialEndsAt ?? null,
        },
      })
    : await (async () => {
        createdSchool = true;
        return prisma.school.create({
          data: {
            name: input.name.trim(),
            code,
            subdomain,
            city: input.city?.trim() || null,
            isDemo: false,
            published: input.published ?? true,
            trialEndsAt: input.trialEndsAt ?? null,
          },
        });
      })();

  const nowIso = new Date().toISOString();
  for (const rec of buildDefaultSiteAppRecords(
    school.id,
    input.name.trim(),
    nowIso,
  )) {
    await prisma.appRecord.upsert({
      where: {
        schoolId_sourceTable_sourceId: {
          schoolId: school.id,
          sourceTable: rec.sourceTable,
          sourceId: rec.sourceId,
        },
      },
      update: { payload: rec.payload as never },
      create: {
        schoolId: school.id,
        sourceTable: rec.sourceTable,
        sourceId: rec.sourceId,
        payload: rec.payload as never,
      },
    });
  }

  const adminEmail = input.adminEmail.trim().toLowerCase();
  const adminUsername = input.adminUsername.trim().toLowerCase();
  let existingAdmin = await prisma.user.findFirst({
    where: {
      OR: [{ email: adminEmail }, { username: adminUsername }],
    },
  });

  let createdAdmin = false;
  let passwordRotated = false;

  if (!existingAdmin) {
    const passwordPlain = input.passwordPlain ?? randomProvisionPassword();
    if (!passwordPlain) {
      throw new ProvisionSchoolError(
        'رمز اولیهٔ مدیر لازم است.',
        'MISSING_PASSWORD',
      );
    }
    const { hash } = await import('bcryptjs');
    const passwordHash = await hash(passwordPlain, 12);
    existingAdmin = await prisma.user.create({
      data: {
        email: adminEmail,
        username: adminUsername,
        fullName: input.adminFullName.trim(),
        role: Role.ADMIN,
        isDemo: false,
        isActive: true,
        passwordHash,
      },
    });
    createdAdmin = true;
    passwordRotated = true;
    input.passwordPlain = passwordPlain;
  } else if (input.rotatePassword) {
    const passwordPlain = input.passwordPlain ?? randomProvisionPassword();
    const { hash } = await import('bcryptjs');
    const passwordHash = await hash(passwordPlain, 12);
    existingAdmin = await prisma.user.update({
      where: { id: existingAdmin.id },
      data: {
        fullName: input.adminFullName.trim(),
        passwordHash,
        isActive: true,
        isDemo: false,
      },
    });
    passwordRotated = true;
    input.passwordPlain = passwordPlain;
  } else {
    await prisma.user.update({
      where: { id: existingAdmin.id },
      data: { fullName: input.adminFullName.trim(), isDemo: false },
    });
  }

  const otherMemberships = await prisma.schoolMembership.findMany({
    where: {
      userId: existingAdmin.id,
      schoolId: { not: school.id },
    },
  });
  if (otherMemberships.length > 0) {
    throw new ProvisionSchoolError(
      'کاربر مدیر از قبل عضو مدرسهٔ دیگری است؛ برای این مدرسه کاربر جدا انتخاب کنید.',
      'CODE_TAKEN',
    );
  }

  await prisma.schoolMembership.upsert({
    where: {
      userId_schoolId: {
        userId: existingAdmin.id,
        schoolId: school.id,
      },
    },
    update: { schoolRole: Role.ADMIN },
    create: {
      userId: existingAdmin.id,
      schoolId: school.id,
      schoolRole: Role.ADMIN,
    },
  });

  return {
    schoolId: school.id,
    code: school.code,
    subdomain: school.subdomain,
    adminUserId: existingAdmin.id,
    adminUsername: existingAdmin.username,
    createdSchool,
    createdAdmin,
    passwordRotated,
    passwordPlain: passwordRotated ? input.passwordPlain : undefined,
  };
}
