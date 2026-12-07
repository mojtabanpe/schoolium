import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';
import { PrismaClient, Role, SchoolRole } from '../src/generated/prisma/client';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

async function seedAdmin() {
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

/**
 * Fixed public demo user (role ADMIN, never SUPER_ADMIN). The password is random and
 * never disclosed: sign-in happens only through POST /auth/demo, and the API's demo
 * guard keeps this user read-only and scoped to DEMO_SCHOOL_CODE.
 */
async function seedDemoUser() {
  const username = process.env.DEMO_USERNAME ?? 'demo';
  const passwordHash = await bcrypt.hash(randomUUID(), 10);
  await prisma.user.upsert({
    where: { username },
    update: { role: Role.ADMIN, isActive: true },
    create: {
      username,
      email: `${username}@example.com`,
      displayName: 'کاربر دمو',
      passwordHash,
      role: Role.ADMIN,
    },
  });
  console.log(`Seeded demo user "${username}" (ADMIN, read-only).`);
}

interface SampleSchool {
  code: string;
  name: string;
  city: string;
  teachers: { fullName: string; nationalId: string }[];
  classes: { name: string; subject: string; capacity: number }[];
  students: { fullName: string; gradeLevel: string }[];
}

const SAMPLE_SCHOOLS: SampleSchool[] = [
  {
    code: 'SCH-001',
    name: 'دبستان شهید رجایی',
    city: 'تهران',
    teachers: [
      { fullName: 'مریم احمدی', nationalId: '0012345678' },
      { fullName: 'رضا کریمی', nationalId: '0087654321' },
    ],
    classes: [
      { name: 'کلاس ۵/الف', subject: 'ریاضی', capacity: 28 },
      { name: 'کلاس ۵/ب', subject: 'علوم', capacity: 26 },
      { name: 'کلاس ۶/الف', subject: 'فارسی', capacity: 30 },
    ],
    students: [
      { fullName: 'علی رضایی', gradeLevel: 'پایه پنجم' },
      { fullName: 'زهرا حسینی', gradeLevel: 'پایه پنجم' },
      { fullName: 'محمد نادری', gradeLevel: 'پایه پنجم' },
      { fullName: 'فاطمه قاسمی', gradeLevel: 'پایه ششم' },
      { fullName: 'امیر یوسفی', gradeLevel: 'پایه ششم' },
      { fullName: 'سارا موسوی', gradeLevel: 'پایه ششم' },
    ],
  },
  {
    code: 'SCH-002',
    name: 'دبیرستان فرزانگان',
    city: 'اصفهان',
    teachers: [
      { fullName: 'سمیرا موسوی', nationalId: '0112233445' },
      { fullName: 'حسین تهرانی', nationalId: '0199887766' },
    ],
    classes: [
      { name: 'کلاس ۷/الف', subject: 'ریاضی', capacity: 32 },
      { name: 'کلاس ۷/ب', subject: 'علوم', capacity: 30 },
      { name: 'کلاس ۸/الف', subject: 'فیزیک', capacity: 28 },
    ],
    students: [
      { fullName: 'پارسا کریمی', gradeLevel: 'پایه هفتم' },
      { fullName: 'ریحانه صادقی', gradeLevel: 'پایه هفتم' },
      { fullName: 'نیما اکبری', gradeLevel: 'پایه هفتم' },
      { fullName: 'هدیه مرادی', gradeLevel: 'پایه هشتم' },
      { fullName: 'سینا جعفری', gradeLevel: 'پایه هشتم' },
      { fullName: 'مانلی رضوی', gradeLevel: 'پایه هشتم' },
    ],
  },
  {
    code: 'SCH-003',
    name: 'مدارس نمونه دولتی علامه',
    city: 'شیراز',
    teachers: [
      { fullName: 'الهام صادقی', nationalId: '0223344556' },
      { fullName: 'کامران رستمی', nationalId: '0266554433' },
    ],
    classes: [
      { name: 'کلاس ۹/الف', subject: 'ریاضی', capacity: 24 },
      { name: 'کلاس ۱۰/ب', subject: 'آمار و احتمال', capacity: 22 },
    ],
    students: [
      { fullName: 'آرش نیکو', gradeLevel: 'پایه نهم' },
      { fullName: 'ترانه سلطانی', gradeLevel: 'پایه نهم' },
      { fullName: 'بهرام تقوی', gradeLevel: 'پایه دهم' },
      { fullName: 'درسا کاظمی', gradeLevel: 'پایه دهم' },
      { fullName: 'رضا بهرامی', gradeLevel: 'پایه دهم' },
    ],
  },
];

async function seedSampleData() {
  const startsAt = new Date('2025-09-23T07:30:00.000Z');
  for (const s of SAMPLE_SCHOOLS) {
    const school = await prisma.school.upsert({
      where: { code: s.code },
      update: { name: s.name, city: s.city },
      create: { code: s.code, name: s.name, city: s.city },
    });

    const existingClasses = await prisma.schoolClass.count({
      where: { schoolId: school.id },
    });
    if (existingClasses > 0) {
      console.log(`Sample data for ${s.code} already present — skipping.`);
      continue;
    }

    const teachers = [];
    for (const t of s.teachers) {
      teachers.push(
        await prisma.teacher.create({
          data: {
            schoolId: school.id,
            fullName: t.fullName,
            nationalId: t.nationalId,
          },
        }),
      );
    }

    const students = [];
    for (const st of s.students) {
      students.push(
        await prisma.student.create({
          data: {
            schoolId: school.id,
            fullName: st.fullName,
            gradeLevel: st.gradeLevel,
          },
        }),
      );
    }

    const classes = [];
    for (let i = 0; i < s.classes.length; i++) {
      const c = s.classes[i];
      classes.push(
        await prisma.schoolClass.create({
          data: {
            schoolId: school.id,
            teacherId: teachers[i % teachers.length].id,
            name: c.name,
            subject: c.subject,
            capacity: c.capacity,
            startsAt,
          },
        }),
      );
    }

    // Deterministic enrollment: skip a student in a class when (i + j) % 3 === 0.
    let enrollmentCount = 0;
    for (let ci = 0; ci < classes.length; ci++) {
      for (let si = 0; si < students.length; si++) {
        if ((ci + si) % 3 === 0) continue;
        await prisma.enrollment.create({
          data: { classId: classes[ci].id, studentId: students[si].id },
        });
        enrollmentCount++;
      }
    }

    // Grades: two scores (weights 1 and 2) for every enrolled student in every class.
    const enrollments = await prisma.enrollment.findMany({
      where: { classId: { in: classes.map((c) => c.id) } },
    });
    let gradeCount = 0;
    for (const e of enrollments) {
      const scores: { score: number; weight: number }[] = [
        { score: 15 + ((e.studentId.charCodeAt(0) % 5) + 1), weight: 1 },
        { score: 12 + ((e.studentId.charCodeAt(1) % 7) + 1), weight: 2 },
      ];
      for (const g of scores) {
        await prisma.grade.create({
          data: {
            studentId: e.studentId,
            classId: e.classId,
            score: Math.min(20, Number(g.score.toFixed(2))),
            weight: g.weight,
          },
        });
        gradeCount++;
      }
    }

    console.log(
      `Seeded ${s.code}: ${teachers.length} teachers, ${students.length} students, ` +
        `${classes.length} classes, ${enrollmentCount} enrollments, ${gradeCount} grades.`,
    );
  }
}

/**
 * Tenant memberships (idempotent):
 * - the demo user becomes an ADMIN member of the demo school, so the
 *   membership-based tenancy layer and the demo pin agree;
 * - optionally (SEED_SCHOOL_ADMIN_PASSWORD) a school-level admin for SCH-001:
 *   platform role ADMIN, member of exactly one school — useful for QA of
 *   cross-school isolation. The platform super admin needs no membership.
 */
async function seedMemberships() {
  const demoSchoolCode = process.env.DEMO_SCHOOL_CODE ?? 'SCH-001';
  const demoSchool = await prisma.school.findUnique({
    where: { code: demoSchoolCode },
  });
  if (!demoSchool) {
    console.log(
      `Demo school ${demoSchoolCode} not found — skipping memberships.`,
    );
    return;
  }
  const demoUsername = process.env.DEMO_USERNAME ?? 'demo';
  const demoUser = await prisma.user.findUnique({
    where: { username: demoUsername },
  });
  if (demoUser) {
    await prisma.schoolMembership.upsert({
      where: {
        userId_schoolId: { userId: demoUser.id, schoolId: demoSchool.id },
      },
      update: { schoolRole: SchoolRole.ADMIN },
      create: {
        userId: demoUser.id,
        schoolId: demoSchool.id,
        schoolRole: SchoolRole.ADMIN,
      },
    });
    console.log(`Membership: "${demoUsername}" → ${demoSchoolCode} (ADMIN).`);
  }

  const password = process.env.SEED_SCHOOL_ADMIN_PASSWORD;
  if (!password) {
    console.log(
      'SEED_SCHOOL_ADMIN_PASSWORD is not set — skipping school admin seed.',
    );
    return;
  }
  const username = process.env.SEED_SCHOOL_ADMIN_USERNAME ?? 'schadmin';
  const passwordHash = await bcrypt.hash(password, 10);
  const schoolAdmin = await prisma.user.upsert({
    where: { username },
    update: { role: Role.ADMIN, isActive: true },
    create: {
      username,
      email: process.env.SEED_SCHOOL_ADMIN_EMAIL ?? `${username}@example.com`,
      displayName: process.env.SEED_SCHOOL_ADMIN_NAME ?? 'مدیر مدرسه',
      passwordHash,
      role: Role.ADMIN,
    },
  });
  await prisma.schoolMembership.upsert({
    where: {
      userId_schoolId: { userId: schoolAdmin.id, schoolId: demoSchool.id },
    },
    update: { schoolRole: SchoolRole.ADMIN },
    create: {
      userId: schoolAdmin.id,
      schoolId: demoSchool.id,
      schoolRole: SchoolRole.ADMIN,
    },
  });
  console.log(`Seeded school admin "${username}" → ${demoSchoolCode} (ADMIN).`);
}

/**
 * Sample public site for the demo school (subdomain "rajaei"; "demo" itself is
 * reserved). Idempotent: an existing site/news is never overwritten. Content is
 * sample text — no phone/address and no figures.
 */
async function seedDemoSite() {
  const demoSchoolCode = process.env.DEMO_SCHOOL_CODE ?? 'SCH-001';
  const school = await prisma.school.findUnique({
    where: { code: demoSchoolCode },
  });
  if (!school) return;
  await prisma.schoolSite.upsert({
    where: { schoolId: school.id },
    update: {},
    create: {
      schoolId: school.id,
      subdomain: 'rajaei',
      tagline: 'نمونهٔ سایت اختصاصی مدرسه',
      about:
        'این صفحه نمونه‌ای از سایت اختصاصی مدرسه با تمپلیت پیش‌فرض اسکولیوم است.\nمدیر مدرسه متن معرفی، اخبار و اطلاعات تماس را از پنل «سایت مدرسه» ویرایش می‌کند.',
      published: true,
    },
  });
  if (
    (await prisma.schoolNews.count({ where: { schoolId: school.id } })) === 0
  ) {
    await prisma.schoolNews.createMany({
      data: [
        {
          schoolId: school.id,
          title: 'نمونه خبر: آغاز سال تحصیلی',
          body: 'این یک خبر نمونه است. مدیر مدرسه خبرهای واقعی را از پنل اضافه می‌کند.',
        },
        {
          schoolId: school.id,
          title: 'نمونه اطلاعیه',
          body: 'اطلاعیه‌ها و رویدادهای مدرسه در همین بخش نمایش داده می‌شوند.',
        },
      ],
    });
  }
  console.log(`Seeded demo site "rajaei" for ${demoSchoolCode}.`);
}

async function main() {
  await seedAdmin();
  await seedDemoUser();
  await seedSampleData();
  await seedMemberships();
  await seedDemoSite();
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
