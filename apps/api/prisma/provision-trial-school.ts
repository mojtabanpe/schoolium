import 'dotenv/config';
import { writeFileSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import {
  assertNewPasswordFile,
  parseTrialEndArg,
  ProvisionCliError,
} from '../src/app/schools/provision-trial-school.cli.util';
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
  --trial-end 2027-02-15 \\
  --password-file /secure/path/admin-password.txt \\
  [--rotate-password]

Writes the initial admin password only to --password-file (mode 0600). Does not print the password.
Idempotent by --code: re-run syncs school + membership without overwriting existing site rows.`);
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

  const trialEndsAt = parseTrialEndArg(arg('--trial-end'));
  const cityArg = arg('--city');
  const city = cityArg !== undefined ? cityArg : undefined;

  const adminEmail =
    arg('--admin-email')?.trim().toLowerCase() ??
    `${subdomain}-admin@school.internal`;
  const adminUsername =
    arg('--admin-username')?.trim().toLowerCase() ??
    `${subdomain}-admin`.slice(0, 64);

  const rotatePassword = hasFlag('--rotate-password');

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    const existingAdmin = await prisma.user.findFirst({
      where: {
        OR: [{ email: adminEmail }, { username: adminUsername }],
      },
    });
    const willWritePassword = rotatePassword || !existingAdmin;
    if (willWritePassword) {
      assertNewPasswordFile(passwordFile);
    }

    const result = await provisionTrialSchool(prisma, {
      name,
      code: code.trim(),
      subdomain,
      city,
      trialEndsAt,
      adminFullName: adminName,
      adminEmail,
      adminUsername,
      rotatePassword,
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
  if (err instanceof ProvisionCliError) {
    console.error(
      JSON.stringify({ ok: false, error: err.message, code: err.code }),
    );
    process.exitCode = 2;
    return;
  }
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
