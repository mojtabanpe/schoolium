import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';
import { PrismaClient, Role } from '../src/generated/prisma/client';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

async function main() {
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) {
    console.log('SEED_ADMIN_PASSWORD is not set — skipping admin seed.');
    return;
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const username = process.env.SEED_ADMIN_USERNAME ?? 'admin';
  await prisma.user.upsert({
    where: { username },
    update: {},
    create: {
      username,
      email: process.env.SEED_ADMIN_EMAIL ?? 'admin@example.com',
      displayName: process.env.SEED_ADMIN_NAME ?? 'مدیر ارشد',
      passwordHash,
      role: Role.SUPER_ADMIN,
    },
  });
  console.log(`Seeded super admin "${username}".`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
