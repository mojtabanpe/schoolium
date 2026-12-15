import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client';
import { Role } from '../../generated/prisma/enums';
import { PROVISION_RESERVED_SUBDOMAINS } from '../tenant/reserved-subdomains';

const SUBDOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

/** `undefined` = leave existing value unchanged (re-run). */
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
      | 'MISSING_PASSWORD'
      | 'ADMIN_CONFLICT',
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
  if (PROVISION_RESERVED_SUBDOMAINS.has(s)) {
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
        subtitle: 'پیش‌ثبت‌نام و اطلاعات مهم مدرسه را از همین صفحه دنبال کنید.',
        cta_label: 'پیش‌ثبت‌نام',
        cta_url: '/preregister',
        sort_order: 1,
        is_active: true,
        created_at: nowIso,
      },
    },
  ];
}

type Tx = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends'
>;

async function assertAdminAssignable(
  tx: Tx,
  schoolId: string | null,
  adminEmail: string,
  adminUsername: string,
): Promise<{
  existingUserId: string | null;
  mayReuseAdmin: boolean;
}> {
  const byEmail = await tx.user.findUnique({ where: { email: adminEmail } });
  const byUsername = await tx.user.findUnique({
    where: { username: adminUsername },
  });

  if (byEmail && byUsername && byEmail.id !== byUsername.id) {
    throw new ProvisionSchoolError(
      'ایمیل و نام کاربری متعلق به دو حساب مختلف هستند.',
      'ADMIN_CONFLICT',
    );
  }

  const existing = byEmail ?? byUsername;
  if (!existing) {
    return { existingUserId: null, mayReuseAdmin: false };
  }

  if (!schoolId) {
    throw new ProvisionSchoolError(
      'این ایمیل یا نام کاربری از قبل در سامانه ثبت شده است؛ برای مدرسهٔ جدید حساب تازه انتخاب کنید.',
      'ADMIN_CONFLICT',
    );
  }

  const membership = await tx.schoolMembership.findUnique({
    where: {
      userId_schoolId: { userId: existing.id, schoolId },
    },
  });
  if (!membership || membership.schoolRole !== Role.ADMIN) {
    throw new ProvisionSchoolError(
      'تنها مدیر فعلی همین مدرسه می‌تواند دوباره با همین مشخصات تأیید شود.',
      'ADMIN_CONFLICT',
    );
  }

  const foreignMemberships = await tx.schoolMembership.count({
    where: {
      userId: existing.id,
      schoolId: { not: schoolId },
    },
  });
  if (foreignMemberships > 0) {
    throw new ProvisionSchoolError(
      'کاربر مدیر از قبل عضو مدرسهٔ دیگری است؛ برای این مدرسه کاربر جدا انتخاب کنید.',
      'ADMIN_CONFLICT',
    );
  }

  return { existingUserId: existing.id, mayReuseAdmin: true };
}

async function ensureDefaultSiteRecords(
  tx: Tx,
  schoolId: string,
  schoolName: string,
  nowIso: string,
): Promise<void> {
  for (const rec of buildDefaultSiteAppRecords(schoolId, schoolName, nowIso)) {
    const exists = await tx.appRecord.findUnique({
      where: {
        schoolId_sourceTable_sourceId: {
          schoolId,
          sourceTable: rec.sourceTable,
          sourceId: rec.sourceId,
        },
      },
      select: { schoolId: true },
    });
    if (!exists) {
      await tx.appRecord.create({
        data: {
          schoolId,
          sourceTable: rec.sourceTable,
          sourceId: rec.sourceId,
          payload: rec.payload as never,
        },
      });
    }
  }
}

function schoolUpdateData(input: ProvisionTrialSchoolInput): {
  name: string;
  subdomain: string;
  city?: string | null;
  isDemo: boolean;
  published?: boolean;
  trialEndsAt?: Date | null;
} {
  const data: {
    name: string;
    subdomain: string;
    city?: string | null;
    isDemo: boolean;
    published?: boolean;
    trialEndsAt?: Date | null;
  } = {
    name: input.name.trim(),
    subdomain: normalizeSubdomain(input.subdomain),
    isDemo: false,
  };
  if (input.city !== undefined) {
    data.city = input.city?.trim() || null;
  }
  if (input.published !== undefined) {
    data.published = input.published;
  }
  if (input.trialEndsAt !== undefined) {
    data.trialEndsAt = input.trialEndsAt;
  }
  return data;
}

function schoolCreateData(input: ProvisionTrialSchoolInput, code: string) {
  return {
    name: input.name.trim(),
    code,
    subdomain: normalizeSubdomain(input.subdomain),
    city: input.city !== undefined ? input.city?.trim() || null : null,
    isDemo: false,
    published: input.published !== undefined ? input.published : true,
    trialEndsAt: input.trialEndsAt !== undefined ? input.trialEndsAt : null,
  };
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

  const adminEmail = input.adminEmail.trim().toLowerCase();
  const adminUsername = input.adminUsername.trim().toLowerCase();
  const targetSchoolId = existingByCode?.id ?? null;

  await assertAdminAssignable(
    prisma,
    targetSchoolId,
    adminEmail,
    adminUsername,
  );

  return prisma.$transaction(async (tx) => {
    await assertAdminAssignable(tx, targetSchoolId, adminEmail, adminUsername);

    let createdSchool = false;
    const school = existingByCode
      ? await tx.school.update({
          where: { id: existingByCode.id },
          data: schoolUpdateData(input),
        })
      : await (async () => {
          createdSchool = true;
          return tx.school.create({
            data: schoolCreateData(input, code),
          });
        })();

    const nowIso = new Date().toISOString();
    await ensureDefaultSiteRecords(tx, school.id, input.name.trim(), nowIso);

    const adminState = await assertAdminAssignable(
      tx,
      school.id,
      adminEmail,
      adminUsername,
    );

    let createdAdmin = false;
    let passwordRotated = false;
    let adminUserId: string;
    let adminUsernameOut: string;
    let passwordPlainOut: string | undefined;

    if (!adminState.existingUserId) {
      const passwordPlain = input.passwordPlain ?? randomProvisionPassword();
      if (!passwordPlain) {
        throw new ProvisionSchoolError(
          'رمز اولیهٔ مدیر لازم است.',
          'MISSING_PASSWORD',
        );
      }
      const { hash } = await import('bcryptjs');
      const passwordHash = await hash(passwordPlain, 12);
      const created = await tx.user.create({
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
      passwordPlainOut = passwordPlain;
      adminUserId = created.id;
      adminUsernameOut = created.username;
    } else {
      const existingId = adminState.existingUserId;
      if (input.rotatePassword) {
        const passwordPlain = input.passwordPlain ?? randomProvisionPassword();
        const { hash } = await import('bcryptjs');
        const passwordHash = await hash(passwordPlain, 12);
        const updated = await tx.user.update({
          where: { id: existingId },
          data: {
            fullName: input.adminFullName.trim(),
            passwordHash,
            isActive: true,
            isDemo: false,
          },
        });
        passwordRotated = true;
        passwordPlainOut = passwordPlain;
        adminUserId = updated.id;
        adminUsernameOut = updated.username;
      } else {
        const updated = await tx.user.update({
          where: { id: existingId },
          data: { fullName: input.adminFullName.trim(), isDemo: false },
        });
        adminUserId = updated.id;
        adminUsernameOut = updated.username;
      }
    }

    await tx.schoolMembership.upsert({
      where: {
        userId_schoolId: {
          userId: adminUserId,
          schoolId: school.id,
        },
      },
      update: { schoolRole: Role.ADMIN },
      create: {
        userId: adminUserId,
        schoolId: school.id,
        schoolRole: Role.ADMIN,
      },
    });

    return {
      schoolId: school.id,
      code: school.code,
      subdomain: school.subdomain,
      adminUserId,
      adminUsername: adminUsernameOut,
      createdSchool,
      createdAdmin,
      passwordRotated,
      passwordPlain: passwordRotated ? passwordPlainOut : undefined,
    };
  });
}
