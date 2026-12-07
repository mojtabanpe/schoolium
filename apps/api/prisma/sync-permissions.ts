import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { syncPermissions } from './permissions';

/**
 * Syncs the permission catalogue and nothing else. Needs only `DATABASE_URL`, so it can
 * run on every production deploy — unlike the full seed, which also creates the first
 * super admin and therefore needs `SEED_ADMIN_*`.
 */
async function main() {
  const connectionString = process.env['DATABASE_URL']?.trim();
  if (!connectionString) throw new Error('DATABASE_URL is required to sync permissions');

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    const { permissions, grants } = await prisma.$transaction((tx) => syncPermissions(tx));
    console.log(`Synced ${permissions} permissions and ${grants} role grants.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
