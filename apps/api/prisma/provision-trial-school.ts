import 'dotenv/config';
import { writeFileSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import {
  assertSubdomainAllowed,
  normalizeSubdomain,
  provisionTrialSchool,
  ProvisionSchoolError,
} from '../src/app/schools/provision-trial-school.lib';

function usage(): never {
  console.error(`Usage: pnpm exec tsx prisma/provision-trial-school.ts \\
  --name "نام مدرسه" \\
  --code SCH-UNIQUE-001 \\
  --subdomain school-subdomain \\
  --city "شهر" \\
  --admin-name "نام مدیر" \\
  --admin-email admin@school.internal \\
  --admin-username admin_user \\
  --trial-end 2026-02-15 \\
  --password-file /secure/path/admin-password.txt \\
  [--rotate-password]

Writes the initial admin password only to --password-file (mode 0600). Does not print the password.
Idempotent by --code: re-run updates school fields and ensures default site + ADMIN membership.`);
  process.exit(1);
}

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  if (i === -1 || i === process.argv.length - 1) return undefined;
  return process.argv[i + 1];
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

async function main() {
  const name = arg('--name');
  const code = arg('--code');
  const subdomainRaw = arg('--subdomain');
  const adminName = arg('--admin-name');
  const passwordFile = arg('--password-file');

  if (!name || !code || !subdomainRaw || !adminName || !passwordFile) {
    usage();
  }

  const subdomain = normalizeSubdomain(subdomainRaw);
  assertSubdomainAllowed(subdomain);

  const connectionString = process.env['DATABASE_URL']?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL is required');
  }

  const trialEndRaw = arg('--trial-end');
  const trialEndsAt = trialEndRaw
    ? new Date(`${trialEndRaw.trim()}T23:59:59.999Z`)
    : null;
  if (trialEndRaw && Number.isNaN(trialEndsAt?.getTime())) {
    throw new Error('--trial-end must be YYYY-MM-DD');
  }

  const adminEmail =
    arg('--admin-email')?.trim().toLowerCase() ??
    `${subdomain}-admin@school.internal`;
  const adminUsername =
    arg('--admin-username')?.trim().toLowerCase() ??
    `${subdomain}-admin`.slice(0, 64);

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    const result = await provisionTrialSchool(prisma, {
      name,
      code: code.trim(),
      subdomain,
      city: arg('--city') ?? null,
      trialEndsAt,
      adminFullName: adminName,
      adminEmail,
      adminUsername,
      rotatePassword: hasFlag('--rotate-password'),
    });

    if (result.passwordRotated && result.passwordPlain) {
      writeFileSync(passwordFile, `${result.passwordPlain}\n`, {
        mode: 0o600,
      });
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          schoolId: result.schoolId,
          code: result.code,
          subdomain: result.subdomain,
          adminUserId: result.adminUserId,
          adminUsername: result.adminUsername,
          createdSchool: result.createdSchool,
          createdAdmin: result.createdAdmin,
          passwordWritten: result.passwordRotated,
          passwordFile: result.passwordRotated ? passwordFile : null,
          siteUrl: `https://${result.subdomain}.schoolium.ir`,
          dashboardUrl: 'https://dashboard.schoolium.ir',
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  if (err instanceof ProvisionSchoolError) {
    console.error(
      JSON.stringify({ ok: false, error: err.message, code: err.code }),
    );
    process.exitCode = 2;
    return;
  }
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
