import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { hash } from 'bcryptjs';
import { PrismaClient } from '../src/generated/prisma/client';
import { Role } from '../src/generated/prisma/enums';
import { syncPermissions } from './permissions';

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value)
    throw new Error(`${name} is required to seed the initial administrator`);
  return value;
}

async function main() {
  const connectionString = required('DATABASE_URL');
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    await prisma.$transaction(async (tx) => {
      await syncPermissions(tx);

      const email = required('SEED_ADMIN_EMAIL').toLowerCase();
      const username = required('SEED_ADMIN_USERNAME').toLowerCase();
      const password = required('SEED_ADMIN_PASSWORD');
      const fullName = required('SEED_ADMIN_NAME');
      if (password.length < 12)
        throw new Error('SEED_ADMIN_PASSWORD must be at least 12 characters');
      const passwordHash = await hash(password, 12);

      await tx.user.upsert({
        where: { email },
        update: { username, fullName, role: Role.SUPER_ADMIN, isActive: true },
        create: {
          email,
          username,
          passwordHash,
          fullName,
          role: Role.SUPER_ADMIN,
        },
      });
    });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
