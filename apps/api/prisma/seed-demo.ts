import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { hash } from 'bcryptjs';
import { PrismaClient } from '../src/generated/prisma/client';
import {
  ActivityKind,
  AttendanceStatus,
  BehaviorReportKind,
  ChequeStatus,
  ConsentStatus,
  CounselingAppointmentStatus,
  EnrollmentEventKind,
  EnrollmentStatus,
  ExamAttemptStatus,
  ExamKind,
  ExcuseStatus,
  GradeKind,
  InvoiceStatus,
  MaterialAudience,
  PaymentMethod,
  PeriodKind,
  QuestionKind,
  Role,
  SuggestionCategory,
  SuggestionStatus,
} from '../src/generated/prisma/enums';
import { syncPermissions } from './permissions';

/**
 * Idempotent synthetic demo seed for Schoolium Phase 1.
 * Every record is explicitly synthetic / labeled as demo data — zero real school
 * data, zero personal data, zero hardcoded passwords, and zero external secrets.
 *
 * Admin account creation requires `SEED_ADMIN_PASSWORD` in the environment; without
 * it, no super-admin account is created. Demo and sample users receive random
 * per-user password hashes (and `AuthService.login` rejects password login for
 * `isDemo: true`).
 */

const IDS = {
  school: '10000000-0000-4000-8000-000000000001',
  class1: '20000000-0000-4000-8000-000000000001',
  class2: '20000000-0000-4000-8000-000000000002',
  class3: '20000000-0000-4000-8000-000000000003',
  subjMath: '21000000-0000-4000-8000-000000000001',
  subjPhysics: '21000000-0000-4000-8000-000000000002',
  subjCode: '21000000-0000-4000-8000-000000000003',
  subjLit: '21000000-0000-4000-8000-000000000004',
  subjChem: '21000000-0000-4000-8000-000000000005',
  subjEng: '21000000-0000-4000-8000-000000000006',
  slide1: '31000000-0000-4000-8000-000000000001',
  slide2: '31000000-0000-4000-8000-000000000002',
  field1: '32000000-0000-4000-8000-000000000001',
  field2: '32000000-0000-4000-8000-000000000002',
  field3: '32000000-0000-4000-8000-000000000003',
  fac1: '33000000-0000-4000-8000-000000000001',
  fac2: '33000000-0000-4000-8000-000000000002',
  fac3: '33000000-0000-4000-8000-000000000003',
  honor1: '34000000-0000-4000-8000-000000000001',
  honor2: '34000000-0000-4000-8000-000000000002',
  staffCard1: '35000000-0000-4000-8000-000000000001',
  staffCard2: '35000000-0000-4000-8000-000000000002',
  staffCard3: '35000000-0000-4000-8000-000000000003',
  article1: '36000000-0000-4000-8000-000000000001',
  article2: '36000000-0000-4000-8000-000000000002',
  article3: '36000000-0000-4000-8000-000000000003',
  ann1: '37000000-0000-4000-8000-000000000001',
  ann2: '37000000-0000-4000-8000-000000000002',
  ann3: '37000000-0000-4000-8000-000000000003',
  meeting1: '38000000-0000-4000-8000-000000000001',
  meeting2: '38000000-0000-4000-8000-000000000002',
  meeting3: '38000000-0000-4000-8000-000000000003',
  periodEntry: '40000000-0000-4000-8000-000000000001',
  period1: '40000000-0000-4000-8000-000000000002',
  period2: '40000000-0000-4000-8000-000000000003',
  period3: '40000000-0000-4000-8000-000000000004',
  tuitionPlan1: '41000000-0000-4000-8000-000000000001',
  tuitionPlan2: '41000000-0000-4000-8000-000000000002',
  tuitionOpt1: '41100000-0000-4000-8000-000000000001',
  tuitionOpt2: '41100000-0000-4000-8000-000000000002',
  tuitionOpt3: '41100000-0000-4000-8000-000000000003',
  activity1: '42000000-0000-4000-8000-000000000001',
  activity2: '42000000-0000-4000-8000-000000000002',
  activity3: '42000000-0000-4000-8000-000000000003',
  assignment1: '43000000-0000-4000-8000-000000000001',
  assignment2: '43000000-0000-4000-8000-000000000002',
  assignment3: '43000000-0000-4000-8000-000000000003',
  assignment4: '43000000-0000-4000-8000-000000000004',
  rubric1: '43100000-0000-4000-8000-000000000001',
  bank1: '44000000-0000-4000-8000-000000000001',
  bank2: '44000000-0000-4000-8000-000000000002',
  q1: '44100000-0000-4000-8000-000000000001',
  q2: '44100000-0000-4000-8000-000000000002',
  q3: '44100000-0000-4000-8000-000000000003',
  q4: '44100000-0000-4000-8000-000000000004',
  exam1: '44200000-0000-4000-8000-000000000001',
  exam2: '44200000-0000-4000-8000-000000000002',
  counselThread1: '45000000-0000-4000-8000-000000000001',
  counselThread2: '45000000-0000-4000-8000-000000000002',
  behavior1: '46000000-0000-4000-8000-000000000001',
  behavior2: '46000000-0000-4000-8000-000000000002',
  behavior3: '46000000-0000-4000-8000-000000000003',
  behavior4: '46000000-0000-4000-8000-000000000004',
  invoice1: '47000000-0000-4000-8000-000000000001',
  invoice2: '47000000-0000-4000-8000-000000000002',
  invoice3: '47000000-0000-4000-8000-000000000003',
  invoice4: '47000000-0000-4000-8000-000000000004',
  payment1: '47100000-0000-4000-8000-000000000001',
  payment2: '47100000-0000-4000-8000-000000000002',
  buffet1: '48000000-0000-4000-8000-000000000001',
  buffet2: '48000000-0000-4000-8000-000000000002',
  suggestion1: '49000000-0000-4000-8000-000000000001',
  suggestion2: '49000000-0000-4000-8000-000000000002',
  suggestion3: '49000000-0000-4000-8000-000000000003',
  suggestion4: '49000000-0000-4000-8000-000000000004',
  material1: '50000000-0000-4000-8000-000000000001',
  material2: '50000000-0000-4000-8000-000000000002',
  material3: '50000000-0000-4000-8000-000000000003',
  material4: '50000000-0000-4000-8000-000000000004',
  excuse1: '51000000-0000-4000-8000-000000000001',
  excuse2: '51000000-0000-4000-8000-000000000002',
} as const;

function randomPasswordHash(): Promise<string> {
  return hash(randomBytes(32).toString('hex'), 10);
}

async function upsertRecord(
  prisma: PrismaClient,
  table: string,
  sourceId: string,
  data: Record<string, unknown>,
) {
  const sourceTable = table.startsWith('public.') ? table : `public.${table}`;
  const payload = table === 'site_settings' ? data : { id: sourceId, ...data };
  await prisma.appRecord.upsert({
    where: {
      schoolId_sourceTable_sourceId: {
        schoolId: IDS.school,
        sourceTable,
        sourceId,
      },
    },
    update: { payload: payload as never },
    create: {
      schoolId: IDS.school,
      sourceTable,
      sourceId,
      payload: payload as never,
    },
  });
}

function utcDay(offsetDays = 0): Date {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

async function main() {
  const connectionString = process.env['DATABASE_URL']?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL is required');
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    await syncPermissions(prisma);

    // 1. Sample School
    const school = await prisma.school.upsert({
      where: { code: 'SCH-DEMO-001' },
      update: {
        name: 'مدرسه نمونه اسکولیوم (دمو)',
        subdomain: 'demo',
        city: 'تهران',
        isDemo: true,
        published: true,
      },
      create: {
        id: IDS.school,
        name: 'مدرسه نمونه اسکولیوم (دمو)',
        code: 'SCH-DEMO-001',
        subdomain: 'demo',
        city: 'تهران',
        isDemo: true,
        published: true,
      },
    });

    // 2. Demo user: Role.ADMIN (never SUPER_ADMIN), random unusable password hash.
    // Match by username OR email so upgrading from `master` (where `demo` had
    // `demo@example.com`) updates cleanly instead of colliding on `username`.
    const existingDemo = await prisma.user.findFirst({
      where: {
        OR: [{ username: 'demo' }, { email: 'demo@schoolium.ir' }],
      },
    });
    const demoUser = existingDemo
      ? await prisma.user.update({
          where: { id: existingDemo.id },
          data: {
            email: 'demo@schoolium.ir',
            username: 'demo',
            fullName: 'بازدیدکننده دمو (مدیر مدرسه — فقط خواندنی)',
            role: Role.ADMIN,
            isActive: true,
            isDemo: true,
            phone: null,
          },
        })
      : await prisma.user.create({
          data: {
            email: 'demo@schoolium.ir',
            username: 'demo',
            passwordHash: await randomPasswordHash(),
            fullName: 'بازدیدکننده دمو (مدیر مدرسه — فقط خواندنی)',
            role: Role.ADMIN,
            isActive: true,
            isDemo: true,
            phone: null,
          },
        });
    // Ensure demo user is scoped exclusively to the synthetic demo school
    // (removing any legacy membership to migrated schools like SCH-001).
    await prisma.schoolMembership.deleteMany({
      where: { userId: demoUser.id, schoolId: { not: school.id } },
    });

    // Optional local QA super-admin ONLY when SEED_ADMIN_PASSWORD is explicitly provided
    const adminPassEnv = process.env['SEED_ADMIN_PASSWORD']?.trim();
    let qaAdmin: { id: string; role: Role } | null = null;
    if (adminPassEnv) {
      const adminPassHash = await hash(adminPassEnv, 10);
      const existingAdmin = await prisma.user.findFirst({
        where: {
          OR: [{ username: 'admin' }, { email: 'admin@schoolium.ir' }],
        },
      });
      qaAdmin = existingAdmin
        ? await prisma.user.update({
            where: { id: existingAdmin.id },
            data: {
              username: 'admin',
              passwordHash: adminPassHash,
              fullName: 'مدیرکل آزمایشی اسکولیوم',
              role: Role.SUPER_ADMIN,
              isActive: true,
              isDemo: false,
            },
          })
        : await prisma.user.create({
            data: {
              email: 'admin@schoolium.ir',
              username: 'admin',
              passwordHash: adminPassHash,
              fullName: 'مدیرکل آزمایشی اسکولیوم',
              role: Role.SUPER_ADMIN,
              isActive: true,
              isDemo: false,
            },
          });
    } else {
      console.log(
        'SEED_ADMIN_PASSWORD not set; skipping super-admin creation.',
      );
    }

    // Synthetic school roster (random password per user, clearly labeled)
    const sampleUsersSpec: Array<{
      email: string;
      username: string;
      fullName: string;
      role: Role;
      classId?: string;
    }> = [
      {
        email: 'teacher1@demo.schoolium.ir',
        username: 'teacher1',
        fullName: 'مریم آموزشی (معلم ریاضی — نمونه)',
        role: Role.TEACHER,
      },
      {
        email: 'teacher2@demo.schoolium.ir',
        username: 'teacher2',
        fullName: 'رضا علمی (معلم فیزیک — نمونه)',
        role: Role.TEACHER,
      },
      {
        email: 'teacher3@demo.schoolium.ir',
        username: 'teacher3',
        fullName: 'سهراب فنی (معلم کامپیوتر — نمونه)',
        role: Role.TEACHER,
      },
      {
        email: 'staff1@demo.schoolium.ir',
        username: 'staff1',
        fullName: 'نگار اجرایی (معاون آموزشی — نمونه)',
        role: Role.STAFF,
      },
      {
        email: 'counselor1@demo.schoolium.ir',
        username: 'counselor1',
        fullName: 'دکتر پارسا مشاور (مشاور تحصیلی — نمونه)',
        role: Role.STAFF,
      },
      {
        email: 'student1@demo.schoolium.ir',
        username: 'student1',
        fullName: 'سارا نمونه یک (دانش‌آموز دمو)',
        role: Role.STUDENT,
        classId: IDS.class1,
      },
      {
        email: 'student2@demo.schoolium.ir',
        username: 'student2',
        fullName: 'آرش نمونه دو (دانش‌آموز دمو)',
        role: Role.STUDENT,
        classId: IDS.class1,
      },
      {
        email: 'student3@demo.schoolium.ir',
        username: 'student3',
        fullName: 'کیان نمونه سه (دانش‌آموز دمو)',
        role: Role.STUDENT,
        classId: IDS.class1,
      },
      {
        email: 'student4@demo.schoolium.ir',
        username: 'student4',
        fullName: 'ملیکا نمونه چهار (دانش‌آموز دمو)',
        role: Role.STUDENT,
        classId: IDS.class1,
      },
      {
        email: 'student5@demo.schoolium.ir',
        username: 'student5',
        fullName: 'نیما نمونه پنج (دانش‌آموز دمو)',
        role: Role.STUDENT,
        classId: IDS.class2,
      },
      {
        email: 'student6@demo.schoolium.ir',
        username: 'student6',
        fullName: 'رها نمونه شش (دانش‌آموز دمو)',
        role: Role.STUDENT,
        classId: IDS.class2,
      },
      {
        email: 'student7@demo.schoolium.ir',
        username: 'student7',
        fullName: 'پویا نمونه هفت (دانش‌آموز دمو)',
        role: Role.STUDENT,
        classId: IDS.class2,
      },
      {
        email: 'student8@demo.schoolium.ir',
        username: 'student8',
        fullName: 'هستی نمونه هشت (دانش‌آموز دمو)',
        role: Role.STUDENT,
        classId: IDS.class2,
      },
      {
        email: 'student9@demo.schoolium.ir',
        username: 'student9',
        fullName: 'دانیال نمونه نه (دانش‌آموز دمو)',
        role: Role.STUDENT,
        classId: IDS.class3,
      },
      {
        email: 'student10@demo.schoolium.ir',
        username: 'student10',
        fullName: 'تارا نمونه ده (دانش‌آموز دمو)',
        role: Role.STUDENT,
        classId: IDS.class3,
      },
      {
        email: 'student11@demo.schoolium.ir',
        username: 'student11',
        fullName: 'ماهان نمونه یازده (دانش‌آموز دمو)',
        role: Role.STUDENT,
        classId: IDS.class3,
      },
      {
        email: 'student12@demo.schoolium.ir',
        username: 'student12',
        fullName: 'نسترن نمونه دوازده (دانش‌آموز دمو)',
        role: Role.STUDENT,
        classId: IDS.class3,
      },
      {
        email: 'parent1@demo.schoolium.ir',
        username: 'parent1',
        fullName: 'ولی نمونه یک (دمو)',
        role: Role.PARENT,
      },
      {
        email: 'parent2@demo.schoolium.ir',
        username: 'parent2',
        fullName: 'ولی نمونه دو (دمو)',
        role: Role.PARENT,
      },
      {
        email: 'parent3@demo.schoolium.ir',
        username: 'parent3',
        fullName: 'ولی نمونه سه (دمو)',
        role: Role.PARENT,
      },
      {
        email: 'parent4@demo.schoolium.ir',
        username: 'parent4',
        fullName: 'ولی نمونه چهار (دمو)',
        role: Role.PARENT,
      },
      {
        email: 'parent5@demo.schoolium.ir',
        username: 'parent5',
        fullName: 'ولی نمونه پنج (دمو)',
        role: Role.PARENT,
      },
      {
        email: 'parent6@demo.schoolium.ir',
        username: 'parent6',
        fullName: 'ولی نمونه شش (دمو)',
        role: Role.PARENT,
      },
    ];

    const U: Record<string, { id: string; fullName: string; role: Role }> = {};
    for (const spec of sampleUsersSpec) {
      const row = await prisma.user.upsert({
        where: { email: spec.email },
        update: {
          fullName: spec.fullName,
          role: spec.role,
          classId: spec.classId ?? null,
          isActive: true,
        },
        create: {
          email: spec.email,
          username: spec.username,
          passwordHash: await randomPasswordHash(),
          fullName: spec.fullName,
          role: spec.role,
          classId: spec.classId ?? null,
          isActive: true,
        },
      });
      U[spec.username] = { id: row.id, fullName: row.fullName, role: row.role };
    }

    // Grant manage_counseling to counselor1
    await prisma.userPermission.upsert({
      where: {
        userId_permissionKey: {
          userId: U['counselor1'].id,
          permissionKey: 'manage_counseling',
        },
      },
      update: {},
      create: {
        userId: U['counselor1'].id,
        permissionKey: 'manage_counseling',
      },
    });

    // Link all demo users to sample school
    const allMembers = [
      demoUser,
      ...(qaAdmin ? [qaAdmin] : []),
      ...Object.values(U),
    ];
    for (const u of allMembers) {
      await prisma.schoolMembership.upsert({
        where: { userId_schoolId: { userId: u.id, schoolId: school.id } },
        update: { schoolRole: u.role },
        create: { userId: u.id, schoolId: school.id, schoolRole: u.role },
      });
    }

    const nowIso = new Date().toISOString();
    const authorId = U['staff1'].id;

    // Parent-Student links
    const parentLinks: Array<[string, string, string]> = [
      ['parent1', 'student1', '60000000-0000-4000-8000-000000000001'],
      ['parent2', 'student2', '60000000-0000-4000-8000-000000000002'],
      ['parent3', 'student5', '60000000-0000-4000-8000-000000000003'],
      ['parent4', 'student6', '60000000-0000-4000-8000-000000000004'],
      ['parent5', 'student9', '60000000-0000-4000-8000-000000000005'],
      ['parent6', 'student10', '60000000-0000-4000-8000-000000000006'],
    ];
    for (const [p, s, id] of parentLinks) {
      await upsertRecord(prisma, 'parent_students', id, {
        parent_id: U[p].id,
        student_id: U[s].id,
        created_at: nowIso,
      });
    }

    // 3. Public Site Content (synthetic demo records; no third-party social handles)
    const siteSettingsEntries: Array<[string, string]> = [
      ['address', 'تهران، خیابان نمونه، پلاک ۱ (دادهٔ آزمایشی دمو)'],
      ['phone', '021-00000000'],
      ['email', 'demo@schoolium.ir'],
      ['postal_code', '0000000000'],
      ['working_hours', 'شنبه تا چهارشنبه ۷:۳۰ تا ۱۴:۰۰ (نمونه دمو)'],
      ['instagram', ''],
      ['instagram_url', ''],
      ['telegram_url', ''],
      ['rubika', ''],
      ['rubika_url', ''],
    ];
    for (const [key, value] of siteSettingsEntries) {
      await upsertRecord(prisma, 'site_settings', key, {
        key,
        value,
        updated_at: nowIso,
      });
    }

    await upsertRecord(prisma, 'site_slides', IDS.slide1, {
      title: 'خوش آمدید به مدرسه نمونه اسکولیوم (نسخهٔ دمو)',
      subtitle:
        'تمام بخش‌های سایت عمومی و پنل یکپارچه از یک مرکز مدیریت می‌شوند',
      cta_label: 'پیش‌ثبت‌نام آنلاین',
      cta_url: '/preregister',
      sort_order: 1,
      is_active: true,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'site_slides', IDS.slide2, {
      title: 'کلاس آنلاین، آزمون و پروندهٔ دیجیتال دانش‌آموز',
      subtitle: 'دادهٔ آزمایشی جهت نمایش اسلایدر صفحهٔ اصلی مدرسه',
      cta_label: 'آشنایی با امکانات',
      cta_url: '/#facilities',
      sort_order: 2,
      is_active: true,
      created_at: nowIso,
    });

    await upsertRecord(prisma, 'study_fields', IDS.field1, {
      slug: 'math-physics-demo',
      title: 'ریاضی و فیزیک (نمونه دمو)',
      category: 'high',
      image_url: null,
      description:
        'این متن یک نمونهٔ آزمایشی برای نمایش صفحهٔ جزئیات رشته در قالب عمومی اسکولیوم است.',
      sort_order: 1,
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    });
    await upsertRecord(prisma, 'study_fields', IDS.field2, {
      slug: 'experimental-science-demo',
      title: 'علوم تجربی (نمونه دمو)',
      category: 'high',
      image_url: null,
      description:
        'این متن یک نمونهٔ آزمایشی برای نمایش صفحهٔ جزئیات رشتهٔ علوم تجربی است.',
      sort_order: 2,
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    });
    await upsertRecord(prisma, 'study_fields', IDS.field3, {
      slug: 'computer-network-demo',
      title: 'شبکه و نرم‌افزار رایانه (نمونه دمو)',
      category: 'vocational',
      image_url: null,
      description:
        'این متن یک نمونهٔ آزمایشی برای نمایش صفحهٔ جزئیات رشتهٔ کامپیوتر است.',
      sort_order: 3,
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    });

    await upsertRecord(prisma, 'facilities', IDS.fac1, {
      parent_id: null,
      slug: 'science-lab-demo',
      title: 'آزمایشگاه علوم (نمونه دمو)',
      icon_url: null,
      icon_path: null,
      summary:
        'فضای آزمایشگاهی استاندارد برای دروس فیزیک، شیمی و زیست (دادهٔ آزمایشی).',
      content:
        '<p>شرح کامل امکانات آزمایشگاه در نسخهٔ واقعی توسط مدیر مدرسه وارد می‌شود.</p>',
      sort_order: 1,
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    });
    await upsertRecord(prisma, 'facilities', IDS.fac2, {
      parent_id: null,
      slug: 'computer-lab-demo',
      title: 'کارگاه کامپیوتر و رباتیک (نمونه دمو)',
      icon_url: null,
      icon_path: null,
      summary:
        'تجهیزات کارگاهی برای آموزش عملی برنامه‌نویسی و فناوری (دادهٔ آزمایشی).',
      content:
        '<p>شرح کامل کارگاه کامپیوتر در نسخهٔ واقعی توسط مدیر مدرسه وارد می‌شود.</p>',
      sort_order: 2,
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    });
    await upsertRecord(prisma, 'facilities', IDS.fac3, {
      parent_id: null,
      slug: 'library-demo',
      title: 'کتابخانه و سالن مطالعه (نمونه دمو)',
      icon_url: null,
      icon_path: null,
      summary: 'محیط آرام مطالعه و منابع کمک‌آموزشی (دادهٔ آزمایشی).',
      content:
        '<p>شرح کامل کتابخانه در نسخهٔ واقعی توسط مدیر مدرسه وارد می‌شود.</p>',
      sort_order: 3,
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    });

    await upsertRecord(prisma, 'site_honors', IDS.honor1, {
      title: 'افتخار علمی نمونه ۱ (دادهٔ آزمایشی دمو)',
      category: 'المپیاد و پژوهش',
      year: '۱۴۰۵',
      description: 'نمونهٔ ثبت افتخارات مدرسه در وب‌سایت عمومی اسکولیوم.',
      sort_order: 1,
      is_active: true,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'site_honors', IDS.honor2, {
      title: 'افتخار ورزشی نمونه ۲ (دادهٔ آزمایشی دمو)',
      category: 'مسابقات ورزشی',
      year: '۱۴۰۵',
      description: 'نمونهٔ ثبت دستاوردهای فرهنگی و ورزشی در صفحهٔ اصلی.',
      sort_order: 2,
      is_active: true,
      created_at: nowIso,
    });

    await upsertRecord(prisma, 'site_staff', IDS.staffCard1, {
      full_name: 'دکتر الف. نمونه (دمو)',
      role_title: 'مدیر مدرسه (نمونه)',
      credentials: 'معرفی آزمایشی کادر مدیریت در وب‌سایت نمونه اسکولیوم.',
      photo_url: '',
      photo_path: null,
      sort_order: 1,
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    });
    await upsertRecord(prisma, 'site_staff', IDS.staffCard2, {
      full_name: 'مریم آموزشی (دمو)',
      role_title: 'معاون آموزشی (نمونه)',
      credentials: 'معرفی آزمایشی کادر آموزشی در وب‌سایت نمونه اسکولیوم.',
      photo_url: '',
      photo_path: null,
      sort_order: 2,
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    });
    await upsertRecord(prisma, 'site_staff', IDS.staffCard3, {
      full_name: 'رضا علمی (دمو)',
      role_title: 'مشاور تحصیلی (نمونه)',
      credentials: 'معرفی آزمایشی بخش مشاوره در وب‌سایت نمونه اسکولیوم.',
      photo_url: '',
      photo_path: null,
      sort_order: 3,
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    });

    await upsertRecord(prisma, 'articles', IDS.article1, {
      title:
        'آغاز ثبت‌نام سال تحصیلی جدید در مدرسه نمونه اسکولیوم (خبر آزمایشی)',
      summary:
        'این یک خبر آزمایشی برای نمایش بخش اخبار و اطلاعیه‌های وب‌سایت عمومی مدرسه است.',
      content:
        'متن کامل خبر آزمایشی: خانواده‌های گرامی می‌توانند از طریق بخش پیش‌ثبت‌نام آنلاین درخواست خود را ثبت کنند و وضعیت آن را در پنل پیگیری نمایند.',
      category: 'اطلاعیه',
      published: true,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'articles', IDS.article2, {
      title:
        'برگزاری کارگاه آشنایی با کلاس آنلاین و آزمون‌های هوشمند (خبر آزمایشی)',
      summary:
        'گزارش نمونه از امکانات سامانهٔ یکپارچهٔ اسکولیوم برای معلمان و دانش‌آموزان.',
      content:
        'این متن صرفاً دادهٔ نمایشی دمو است و توسط مدیر مدرسه از بخش «اخبار و مقالات» در پنل مدیریت ویرایش می‌شود.',
      category: 'آموزشی',
      published: true,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'articles', IDS.article3, {
      title:
        'راهنمای استفاده از پروندهٔ دیجیتال دانش‌آموز برای اولیا (خبر آزمایشی)',
      summary:
        'چگونه اولیا گزارش حضور و غیاب، نمرات و شهریه را آنلاین مشاهده می‌کنند.',
      content:
        'اولیا با ورود به پنل اختصاصی خود می‌توانند گزارش‌های آموزشی، انضباطی و مالی فرزند خود را به‌صورت لحظه‌ای دنبال کنند.',
      category: 'راهنما',
      published: true,
      created_at: nowIso,
    });

    await upsertRecord(prisma, 'announcements', IDS.ann1, {
      title: 'اطلاعیهٔ نمونه: بازگشایی پنل دمو برای بررسی امکانات',
      content:
        'این اطلاعیه به‌صورت آزمایشی ثبت شده است. در حالت دمو تمامی بخش‌های پنل مدرسه قابل مشاهده هستند.',
      target_role: 'all',
      is_published: true,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'announcements', IDS.ann2, {
      title: 'اطلاعیهٔ نمونه: برنامهٔ امتحانات میان‌ترم (آزمایشی)',
      content:
        'برنامهٔ آزمایشی امتحانات در بخش آزمون‌ها و تقویم آموزشی قابل مشاهده است.',
      target_role: 'student',
      is_published: true,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'announcements', IDS.ann3, {
      title: 'اطلاعیهٔ نمونه: جلسهٔ هم‌اندیشی اولیا و مربیان',
      content: 'جلسهٔ نمونه برای نمایش اطلاعیه‌های ویژهٔ اولیا در پنل مدرسه.',
      target_role: 'parent',
      is_published: true,
      created_at: nowIso,
    });

    await upsertRecord(
      prisma,
      'site_occasions',
      '39000000-0000-4000-8000-000000000001',
      {
        title: 'هفتهٔ پژوهش و فناوری (مناسبت نمونه)',
        description:
          'مناسبت آزمایشی برای نمایش تقویم مناسبت‌های وب‌سایت مدرسه.',
        date: utcDay(5).toISOString().slice(0, 10),
        is_active: true,
        created_at: nowIso,
      },
    );
    await upsertRecord(
      prisma,
      'site_promos',
      '39100000-0000-4000-8000-000000000001',
      {
        title: 'اطلاعیهٔ پاپ‌آپ نمونه (غیرفعال در پیش‌فرض)',
        body: 'نمونهٔ مدیریت بنر و پاپ‌آپ اطلاع‌رسانی در پنل اسکولیوم.',
        is_active: false,
        created_at: nowIso,
      },
    );

    // Admissions & Newsletter sample rows
    await upsertRecord(
      prisma,
      'student_preregistrations',
      '39200000-0000-4000-8000-000000000001',
      {
        student_name: 'پدرام متقاضی یک (نمونه دمو)',
        parent_name: 'ولی متقاضی یک (نمونه)',
        phone: '021-00000001',
        grade_level: 'دهم',
        study_field: 'ریاضی و فیزیک',
        status: 'pending',
        created_at: nowIso,
      },
    );
    await upsertRecord(
      prisma,
      'student_preregistrations',
      '39200000-0000-4000-8000-000000000002',
      {
        student_name: 'مهسا متقاضی دو (نمونه دمو)',
        parent_name: 'ولی متقاضی دو (نمونه)',
        phone: '021-00000002',
        grade_level: 'یازدهم',
        study_field: 'شبکه و نرم‌افزار رایانه',
        status: 'reviewed',
        created_at: nowIso,
      },
    );
    await upsertRecord(
      prisma,
      'teacher_applications',
      '39300000-0000-4000-8000-000000000001',
      {
        full_name: 'متقاضی تدریس نمونه یک (دمو)',
        phone: '021-00000003',
        subject: 'ریاضی و آمار',
        degree: 'کارشناسی ارشد',
        status: 'pending',
        created_at: nowIso,
      },
    );
    await upsertRecord(
      prisma,
      'teacher_applications',
      '39300000-0000-4000-8000-000000000002',
      {
        full_name: 'متقاضی تدریس نمونه دو (دمو)',
        phone: '021-00000004',
        subject: 'شیمی و آزمایشگاه',
        degree: 'کارشناسی',
        status: 'reviewed',
        created_at: nowIso,
      },
    );
    await upsertRecord(
      prisma,
      'newsletter_subscribers',
      '39400000-0000-4000-8000-000000000001',
      {
        email: 'subscriber1@demo.schoolium.ir',
        created_at: nowIso,
      },
    );
    await upsertRecord(
      prisma,
      'newsletter_subscribers',
      '39400000-0000-4000-8000-000000000002',
      {
        email: 'subscriber2@demo.schoolium.ir',
        created_at: nowIso,
      },
    );

    // 4. Classes, Subjects, Curriculum & Timetable
    await upsertRecord(prisma, 'classes', IDS.class1, {
      name: 'دهم ریاضی الف (نمونه دمو)',
      grade_level: 'دهم',
      academic_year: '1405-1406',
      capacity: 25,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'classes', IDS.class2, {
      name: 'یازدهم کامپیوتر ب (نمونه دمو)',
      grade_level: 'یازدهم',
      academic_year: '1405-1406',
      capacity: 24,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'classes', IDS.class3, {
      name: 'دوازدهم تجربی ج (نمونه دمو)',
      grade_level: 'دوازدهم',
      academic_year: '1405-1406',
      capacity: 24,
      created_at: nowIso,
    });

    const subjects: Array<[string, string, string]> = [
      [IDS.subjMath, 'ریاضی ۱ (نمونه)', 'DEMO-MATH'],
      [IDS.subjPhysics, 'فیزیک ۱ (نمونه)', 'DEMO-PHYS'],
      [IDS.subjCode, 'توسعه نرم‌افزار (نمونه)', 'DEMO-CODE'],
      [IDS.subjLit, 'ادبیات فارسی (نمونه)', 'DEMO-LIT'],
      [IDS.subjChem, 'شیمی آزمایشگاهی (نمونه)', 'DEMO-CHEM'],
      [IDS.subjEng, 'زبان انگلیسی (نمونه)', 'DEMO-ENG'],
    ];
    for (const [id, name, code] of subjects) {
      await upsertRecord(prisma, 'subjects', id, {
        name,
        code,
        created_at: nowIso,
      });
    }

    // Periods
    const periods: Array<{
      id: string;
      name: string;
      kind: PeriodKind;
      start: number;
      end: number;
      sort: number;
    }> = [
      {
        id: IDS.periodEntry,
        name: 'ورود صبحگاهی (نمونه)',
        kind: PeriodKind.ENTRY,
        start: 450,
        end: 465,
        sort: 0,
      },
      {
        id: IDS.period1,
        name: 'زنگ اول (نمونه)',
        kind: PeriodKind.CLASS,
        start: 480,
        end: 570,
        sort: 1,
      },
      {
        id: IDS.period2,
        name: 'زنگ دوم (نمونه)',
        kind: PeriodKind.CLASS,
        start: 585,
        end: 675,
        sort: 2,
      },
      {
        id: IDS.period3,
        name: 'زنگ سوم (نمونه)',
        kind: PeriodKind.CLASS,
        start: 690,
        end: 780,
        sort: 3,
      },
    ];
    for (const p of periods) {
      await prisma.schoolPeriod.upsert({
        where: {
          schoolId_sortOrder: { schoolId: IDS.school, sortOrder: p.sort },
        },
        update: {
          name: p.name,
          kind: p.kind,
          startMinute: p.start,
          endMinute: p.end,
        },
        create: {
          id: p.id,
          schoolId: IDS.school,
          name: p.name,
          kind: p.kind,
          startMinute: p.start,
          endMinute: p.end,
          sortOrder: p.sort,
        },
      });
    }

    const dbPeriods = await prisma.schoolPeriod.findMany({
      orderBy: { sortOrder: 'asc' },
    });
    const periodBySort = new Map(dbPeriods.map((p) => [p.sortOrder, p.id]));
    const p1Id = periodBySort.get(1) ?? IDS.period1;
    const p2Id = periodBySort.get(2) ?? IDS.period2;
    const p3Id = periodBySort.get(3) ?? IDS.period3;

    // ClassSubject curriculum
    const curriculum: Array<[string, string, string, string, number]> = [
      [IDS.class1, IDS.subjMath, 'ریاضی ۱ (نمونه)', U['teacher1'].id, 4],
      [IDS.class1, IDS.subjPhysics, 'فیزیک ۱ (نمونه)', U['teacher2'].id, 3],
      [IDS.class1, IDS.subjLit, 'ادبیات فارسی (نمونه)', U['teacher1'].id, 2],
      [
        IDS.class2,
        IDS.subjCode,
        'توسعه نرم‌افزار (نمونه)',
        U['teacher3'].id,
        6,
      ],
      [IDS.class2, IDS.subjMath, 'ریاضی ۱ (نمونه)', U['teacher1'].id, 3],
      [
        IDS.class3,
        IDS.subjChem,
        'شیمی آزمایشگاهی (نمونه)',
        U['teacher2'].id,
        4,
      ],
      [IDS.class3, IDS.subjEng, 'زبان انگلیسی (نمونه)', U['teacher3'].id, 3],
    ];
    for (const [
      classId,
      subjectId,
      subjectName,
      teacherId,
      weeklyHours,
    ] of curriculum) {
      await prisma.classSubject.upsert({
        where: { classId_subjectId: { classId, subjectId } },
        update: { subjectName, teacherId, weeklyHours },
        create: { classId, subjectId, subjectName, teacherId, weeklyHours },
      });
    }

    // WeeklyScheduleEntry (6=Saturday, 0=Sunday, 1=Monday)
    const scheduleEntries: Array<[string, number, string, string, string]> = [
      [IDS.class1, 6, p1Id, IDS.subjMath, U['teacher1'].id],
      [IDS.class1, 6, p2Id, IDS.subjPhysics, U['teacher2'].id],
      [IDS.class1, 0, p1Id, IDS.subjLit, U['teacher1'].id],
      [IDS.class2, 6, p1Id, IDS.subjCode, U['teacher3'].id],
      [IDS.class2, 0, p2Id, IDS.subjMath, U['teacher1'].id],
      [IDS.class3, 1, p1Id, IDS.subjChem, U['teacher2'].id],
      [IDS.class3, 1, p3Id, IDS.subjEng, U['teacher3'].id],
    ];
    for (const [
      classId,
      weekday,
      periodId,
      subjectId,
      teacherId,
    ] of scheduleEntries) {
      await prisma.weeklyScheduleEntry.upsert({
        where: { classId_weekday_periodId: { classId, weekday, periodId } },
        update: { subjectId, teacherId },
        create: { classId, weekday, periodId, subjectId, teacherId },
      });
    }

    // 5. Attendance Sessions, Records & Excuses
    const today = utcDay(0);
    const yesterday = utcDay(-1);
    const attSession1 = await prisma.attendanceSession.upsert({
      where: {
        classId_periodId_date: {
          classId: IDS.class1,
          periodId: p1Id,
          date: today,
        },
      },
      update: { teacherId: U['teacher1'].id },
      create: {
        classId: IDS.class1,
        periodId: p1Id,
        date: today,
        teacherId: U['teacher1'].id,
        createdById: U['teacher1'].id,
      },
    });
    const attSession2 = await prisma.attendanceSession.upsert({
      where: {
        classId_periodId_date: {
          classId: IDS.class2,
          periodId: p1Id,
          date: yesterday,
        },
      },
      update: { teacherId: U['teacher3'].id },
      create: {
        classId: IDS.class2,
        periodId: p1Id,
        date: yesterday,
        teacherId: U['teacher3'].id,
        createdById: U['teacher3'].id,
      },
    });
    const attRecords: Array<[string, string, AttendanceStatus, string]> = [
      [
        attSession1.id,
        U['student1'].id,
        AttendanceStatus.PRESENT,
        'حضور به‌موقع (نمونه)',
      ],
      [
        attSession1.id,
        U['student2'].id,
        AttendanceStatus.LATE,
        'تأخیر ۱۰ دقیقه‌ای (نمونه)',
      ],
      [
        attSession1.id,
        U['student3'].id,
        AttendanceStatus.ABSENT,
        'غیبت بدون اطلاع (نمونه)',
      ],
      [
        attSession1.id,
        U['student4'].id,
        AttendanceStatus.EXCUSED,
        'غیبت موجه پزشکی (نمونه)',
      ],
      [
        attSession2.id,
        U['student5'].id,
        AttendanceStatus.PRESENT,
        'حضور کامل (نمونه)',
      ],
      [
        attSession2.id,
        U['student6'].id,
        AttendanceStatus.PRESENT,
        'حضور کامل (نمونه)',
      ],
      [
        attSession2.id,
        U['student7'].id,
        AttendanceStatus.ABSENT,
        'غیبت (نمونه)',
      ],
      [
        attSession2.id,
        U['student8'].id,
        AttendanceStatus.PRESENT,
        'حضور کامل (نمونه)',
      ],
    ];
    const attRecordByKey = new Map<string, string>();
    for (const [sessionId, studentId, status, note] of attRecords) {
      const rec = await prisma.attendanceRecord.upsert({
        where: { sessionId_studentId: { sessionId, studentId } },
        update: { status, note },
        create: {
          sessionId,
          studentId,
          status,
          note,
          recordedById: U['teacher1'].id,
        },
      });
      attRecordByKey.set(`${sessionId}:${studentId}`, rec.id);
    }

    const excusedRecId = attRecordByKey.get(
      `${attSession1.id}:${U['student4'].id}`,
    );
    if (excusedRecId) {
      await prisma.absenceExcuse.upsert({
        where: { recordId: excusedRecId },
        update: {
          reason: 'گواهی پزشکی نمونه جهت غیبت روز گذشته (دادهٔ آزمایشی)',
          status: ExcuseStatus.APPROVED,
        },
        create: {
          recordId: excusedRecId,
          reason: 'گواهی پزشکی نمونه جهت غیبت روز گذشته (دادهٔ آزمایشی)',
          status: ExcuseStatus.APPROVED,
          submittedById: U['parent1'].id,
          reviewedById: U['staff1'].id,
          reviewedAt: new Date(),
        },
      });
    }
    const absentRecId = attRecordByKey.get(
      `${attSession1.id}:${U['student3'].id}`,
    );
    if (absentRecId) {
      await prisma.absenceExcuse.upsert({
        where: { recordId: absentRecId },
        update: {
          reason: 'درخواست توجیه غیبت در انتظار بررسی معاون (نمونه)',
          status: ExcuseStatus.PENDING,
        },
        create: {
          recordId: absentRecId,
          reason: 'درخواست توجیه غیبت در انتظار بررسی معاون (نمونه)',
          status: ExcuseStatus.PENDING,
          submittedById: U['parent2'].id,
        },
      });
    }

    // 6. Assignments, Submissions, Rubric & Grades
    const dueSoon = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const dueNextWeek = new Date(Date.now() + 7 * 86_400_000).toISOString();
    await upsertRecord(prisma, 'assignments', IDS.assignment1, {
      title: 'تمرین فصل اول ریاضی — معادلات درجه دوم (نمونه دمو)',
      description:
        'حل ۵ تمرین نمونه از فصل اول و بارگذاری پاسخ (دادهٔ آزمایشی).',
      class_id: IDS.class1,
      subject_id: IDS.subjMath,
      teacher_id: U['teacher1'].id,
      due_date: dueSoon,
      max_score: 20,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'assignments', IDS.assignment2, {
      title: 'گزارش آزمایشگاه فیزیک — حرکت شتاب‌دار (نمونه دمو)',
      description:
        'تنظیم جدول داده‌های آزمایشگاهی و رسم نمودار سرعت-زمان (نمونه).',
      class_id: IDS.class1,
      subject_id: IDS.subjPhysics,
      teacher_id: U['teacher2'].id,
      due_date: dueNextWeek,
      max_score: 20,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'assignments', IDS.assignment3, {
      title: 'پروژهٔ کوچک HTML و CSS — صفحهٔ معرفی کتاب (نمونه دمو)',
      description: 'طراحی یک صفحهٔ واکنش‌گرا با ساختار معنایی (دادهٔ آزمایشی).',
      class_id: IDS.class2,
      subject_id: IDS.subjCode,
      teacher_id: U['teacher3'].id,
      due_date: dueSoon,
      max_score: 20,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'assignments', IDS.assignment4, {
      title: 'خلاصه‌نویسی درس شیمی آلی (نمونه دمو)',
      description: 'ارائهٔ خلاصهٔ ساختارهای مولکولی فصل دوم (دادهٔ آزمایشی).',
      class_id: IDS.class3,
      subject_id: IDS.subjChem,
      teacher_id: U['teacher2'].id,
      due_date: dueNextWeek,
      max_score: 20,
      created_at: nowIso,
    });

    await prisma.rubric.upsert({
      where: { id: IDS.rubric1 },
      update: { title: 'روبریک ارزیابی تمرین‌های ریاضی (نمونه)' },
      create: {
        id: IDS.rubric1,
        title: 'روبریک ارزیابی تمرین‌های ریاضی (نمونه)',
        description: 'معیارهای نمونه برای نمره‌دهی دقیق تکالیف.',
        subjectId: IDS.subjMath,
        createdById: U['teacher1'].id,
        criteria: {
          create: [
            { title: 'درستی راه‌حل (نمونه)', maxScore: 12, sortOrder: 1 },
            { title: 'نظم و توضیح مراحل (نمونه)', maxScore: 8, sortOrder: 2 },
          ],
        },
      },
    });

    const sub1 = await prisma.assignmentSubmission.upsert({
      where: {
        assignmentId_studentId: {
          assignmentId: IDS.assignment1,
          studentId: U['student1'].id,
        },
      },
      update: {
        text: 'پاسخ آزمایشی تمرین ریاضی — همهٔ مراحل حل شد (نمونه دمو).',
      },
      create: {
        assignmentId: IDS.assignment1,
        studentId: U['student1'].id,
        text: 'پاسخ آزمایشی تمرین ریاضی — همهٔ مراحل حل شد (نمونه دمو).',
      },
    });
    await prisma.submissionGrade.upsert({
      where: { submissionId: sub1.id },
      update: {
        score: 19,
        maxScore: 20,
        feedback: 'بسیار منظم و دقیق (بازخورد نمونه).',
      },
      create: {
        submissionId: sub1.id,
        kind: GradeKind.SIMPLE,
        score: 19,
        maxScore: 20,
        feedback: 'بسیار منظم و دقیق (بازخورد نمونه).',
        gradedById: U['teacher1'].id,
      },
    });
    const sub2 = await prisma.assignmentSubmission.upsert({
      where: {
        assignmentId_studentId: {
          assignmentId: IDS.assignment1,
          studentId: U['student2'].id,
        },
      },
      update: {
        text: 'پاسخ آزمایشی دانش‌آموز دوم برای تمرین ریاضی (نمونه دمو).',
      },
      create: {
        assignmentId: IDS.assignment1,
        studentId: U['student2'].id,
        text: 'پاسخ آزمایشی دانش‌آموز دوم برای تمرین ریاضی (نمونه دمو).',
        isLate: true,
      },
    });
    await prisma.submissionGrade.upsert({
      where: { submissionId: sub2.id },
      update: {
        score: 16.5,
        maxScore: 20,
        feedback: 'راه‌حل درست است؛ تمرین چهارم نیاز به مرور دارد (نمونه).',
      },
      create: {
        submissionId: sub2.id,
        kind: GradeKind.SIMPLE,
        score: 16.5,
        maxScore: 20,
        feedback: 'راه‌حل درست است؛ تمرین چهارم نیاز به مرور دارد (نمونه).',
        gradedById: U['teacher1'].id,
      },
    });
    await prisma.assignmentSubmission.upsert({
      where: {
        assignmentId_studentId: {
          assignmentId: IDS.assignment3,
          studentId: U['student5'].id,
        },
      },
      update: { text: 'لینک پروژهٔ نمونه HTML/CSS ثبت شد (دادهٔ آزمایشی).' },
      create: {
        assignmentId: IDS.assignment3,
        studentId: U['student5'].id,
        text: 'لینک پروژهٔ نمونه HTML/CSS ثبت شد (دادهٔ آزمایشی).',
      },
    });

    // Grades & Monthly Grades
    const gradeRows: Array<[string, string, string, string, number, string]> = [
      [
        '61000000-0000-4000-8000-000000000001',
        U['student1'].id,
        IDS.class1,
        IDS.subjMath,
        19.5,
        'ارزشیابی مستمر مهر (نمونه)',
      ],
      [
        '61000000-0000-4000-8000-000000000002',
        U['student2'].id,
        IDS.class1,
        IDS.subjMath,
        17,
        'ارزشیابی مستمر مهر (نمونه)',
      ],
      [
        '61000000-0000-4000-8000-000000000003',
        U['student3'].id,
        IDS.class1,
        IDS.subjPhysics,
        15.5,
        'آزمون کلاسی فیزیک (نمونه)',
      ],
      [
        '61000000-0000-4000-8000-000000000004',
        U['student4'].id,
        IDS.class1,
        IDS.subjPhysics,
        18.75,
        'آزمون کلاسی فیزیک (نمونه)',
      ],
      [
        '61000000-0000-4000-8000-000000000005',
        U['student5'].id,
        IDS.class2,
        IDS.subjCode,
        20,
        'پروژه عملی برنامه‌نویسی (نمونه)',
      ],
      [
        '61000000-0000-4000-8000-000000000006',
        U['student6'].id,
        IDS.class2,
        IDS.subjCode,
        18.5,
        'پروژه عملی برنامه‌نویسی (نمونه)',
      ],
      [
        '61000000-0000-4000-8000-000000000007',
        U['student9'].id,
        IDS.class3,
        IDS.subjChem,
        18,
        'ارزشیابی شیمی (نمونه)',
      ],
      [
        '61000000-0000-4000-8000-000000000008',
        U['student10'].id,
        IDS.class3,
        IDS.subjEng,
        19,
        'ارزشیابی زبان انگلیسی (نمونه)',
      ],
    ];
    for (const [id, studentId, classId, subjectId, score, title] of gradeRows) {
      await upsertRecord(prisma, 'grades', id, {
        student_id: studentId,
        class_id: classId,
        subject_id: subjectId,
        score,
        max_score: 20,
        title,
        term: 'نیم‌سال اول',
        created_at: nowIso,
      });
    }

    // 7. Exams, Question Banks & Attempts
    await prisma.questionBank.upsert({
      where: { id: IDS.bank1 },
      update: { title: 'بانک سوال ریاضی دهم (نمونه دمو)' },
      create: {
        id: IDS.bank1,
        title: 'بانک سوال ریاضی دهم (نمونه دمو)',
        subjectId: IDS.subjMath,
        description: 'مجموعه سوالات نمونه برای نمایش بانک سوال در اسکولیوم.',
        ownerId: U['teacher1'].id,
      },
    });
    await prisma.questionBank.upsert({
      where: { id: IDS.bank2 },
      update: { title: 'بانک سوال برنامه‌نویسی وب (نمونه دمو)' },
      create: {
        id: IDS.bank2,
        title: 'بانک سوال برنامه‌نویسی وب (نمونه دمو)',
        subjectId: IDS.subjCode,
        description: 'سوالات تستی و تشریحی نمونه برای هنرستان.',
        ownerId: U['teacher3'].id,
      },
    });

    await prisma.question.upsert({
      where: { id: IDS.q1 },
      update: { text: 'حاصل معادله ۲x + ۴ = ۱۲ کدام است؟ (سوال نمونه)' },
      create: {
        id: IDS.q1,
        bankId: IDS.bank1,
        kind: QuestionKind.MULTIPLE_CHOICE,
        text: 'حاصل معادله ۲x + ۴ = ۱۲ کدام است؟ (سوال نمونه)',
        options: [
          { id: 'a', text: '۲' },
          { id: 'b', text: '۴' },
          { id: 'c', text: '۶' },
          { id: 'd', text: '۸' },
        ],
        correctOptionId: 'b',
        topic: 'معادلات خطی',
        defaultPoints: 2,
        createdById: U['teacher1'].id,
      },
    });
    await prisma.question.upsert({
      where: { id: IDS.q2 },
      update: {
        text: 'مفهوم دامنه و برد تابع را با یک مثال توضیح دهید (سوال نمونه).',
      },
      create: {
        id: IDS.q2,
        bankId: IDS.bank1,
        kind: QuestionKind.FREE_RESPONSE,
        text: 'مفهوم دامنه و برد تابع را با یک مثال توضیح دهید (سوال نمونه).',
        topic: 'توابع',
        defaultPoints: 4,
        createdById: U['teacher1'].id,
      },
    });
    await prisma.question.upsert({
      where: { id: IDS.q3 },
      update: {
        text: 'کدام تگ HTML برای تعریف تیتر اصلی صفحه استفاده می‌شود؟ (سوال نمونه)',
      },
      create: {
        id: IDS.q3,
        bankId: IDS.bank2,
        kind: QuestionKind.MULTIPLE_CHOICE,
        text: 'کدام تگ HTML برای تعریف تیتر اصلی صفحه استفاده می‌شود؟ (سوال نمونه)',
        options: [
          { id: 'a', text: '<p>' },
          { id: 'b', text: '<h1>' },
          { id: 'c', text: '<span>' },
          { id: 'd', text: '<div>' },
        ],
        correctOptionId: 'b',
        topic: 'HTML معنایی',
        defaultPoints: 2,
        createdById: U['teacher3'].id,
      },
    });

    await prisma.exam.upsert({
      where: { id: IDS.exam1 },
      update: {
        title: 'آزمون میان‌ترم ریاضی ۱ (نمونه دمو)',
        isPublished: true,
      },
      create: {
        id: IDS.exam1,
        kind: ExamKind.EXAM,
        title: 'آزمون میان‌ترم ریاضی ۱ (نمونه دمو)',
        classId: IDS.class1,
        classIds: [IDS.class1],
        subjectId: IDS.subjMath,
        scheduledAt: new Date(Date.now() + 2 * 86_400_000),
        durationMinutes: 45,
        isPublished: true,
        createdById: U['teacher1'].id,
      },
    });
    await prisma.exam.upsert({
      where: { id: IDS.exam2 },
      update: { title: 'کوئیز هفتگی توسعه وب (نمونه دمو)', isPublished: true },
      create: {
        id: IDS.exam2,
        kind: ExamKind.QUIZ,
        title: 'کوئیز هفتگی توسعه وب (نمونه دمو)',
        classId: IDS.class2,
        classIds: [IDS.class2],
        subjectId: IDS.subjCode,
        scheduledAt: new Date(Date.now() + 4 * 86_400_000),
        durationMinutes: 20,
        isPublished: true,
        createdById: U['teacher3'].id,
      },
    });

    await prisma.examQuestion.upsert({
      where: { examId_questionId: { examId: IDS.exam1, questionId: IDS.q1 } },
      update: { points: 2, sortOrder: 1 },
      create: {
        examId: IDS.exam1,
        questionId: IDS.q1,
        points: 2,
        sortOrder: 1,
      },
    });
    await prisma.examQuestion.upsert({
      where: { examId_questionId: { examId: IDS.exam1, questionId: IDS.q2 } },
      update: { points: 4, sortOrder: 2 },
      create: {
        examId: IDS.exam1,
        questionId: IDS.q2,
        points: 4,
        sortOrder: 2,
      },
    });
    await prisma.examQuestion.upsert({
      where: { examId_questionId: { examId: IDS.exam2, questionId: IDS.q3 } },
      update: { points: 2, sortOrder: 1 },
      create: {
        examId: IDS.exam2,
        questionId: IDS.q3,
        points: 2,
        sortOrder: 1,
      },
    });

    await prisma.examAttempt.upsert({
      where: {
        examId_studentId: { examId: IDS.exam1, studentId: U['student1'].id },
      },
      update: { status: ExamAttemptStatus.MARKED, score: 5.5, maxScore: 6 },
      create: {
        examId: IDS.exam1,
        studentId: U['student1'].id,
        status: ExamAttemptStatus.MARKED,
        submittedAt: new Date(),
        markedAt: new Date(),
        markedById: U['teacher1'].id,
        score: 5.5,
        maxScore: 6,
        feedback: 'عملکرد عالی در آزمون نمونه.',
      },
    });

    // 8. Messages & Notifications
    const msgRows: Array<[string, string, string, string, string]> = [
      [
        '62000000-0000-4000-8000-000000000001',
        U['teacher1'].id,
        demoUser.id,
        'گزارش هفتگی کلاس دهم ریاضی (پیام نمونه)',
        'سلام؛ حضور و تحویل تکالیف کلاس دهم ریاضی در این هفته منظم بوده است. (دادهٔ آزمایشی دمو)',
      ],
      [
        '62000000-0000-4000-8000-000000000002',
        U['parent1'].id,
        demoUser.id,
        'سوال دربارهٔ برنامهٔ اردوی علمی (پیام نمونه)',
        'با سلام، لطفاً زمان حرکت اردوی علمی نمونه را اطلاع‌رسانی بفرمایید. (دادهٔ آزمایشی دمو)',
      ],
      [
        '62000000-0000-4000-8000-000000000003',
        demoUser.id,
        U['parent1'].id,
        'پاسخ: برنامهٔ اردوی علمی (پیام نمونه)',
        'سلام؛ جزئیات کامل و فرم رضایت‌نامه در بخش رفاه و فوق‌برنامه قرار گرفته است. (نمونه)',
      ],
      [
        '62000000-0000-4000-8000-000000000004',
        U['staff1'].id,
        demoUser.id,
        'آماده‌سازی کارنامه‌های میان‌ترم (پیام نمونه)',
        'نمرات مستمر همهٔ کلاس‌ها برای نمایش در کارنامه ثبت شده است. (دادهٔ آزمایشی)',
      ],
    ];
    for (const [id, senderId, receiverId, subject, body] of msgRows) {
      await upsertRecord(prisma, 'messages', id, {
        sender_id: senderId,
        receiver_id: receiverId,
        subject,
        body,
        is_read: false,
        created_at: nowIso,
      });
    }

    const notifCount = await prisma.notification.count({
      where: { userId: demoUser.id },
    });
    if (notifCount === 0) {
      await prisma.notification.createMany({
        data: [
          {
            userId: demoUser.id,
            type: 'demo_welcome',
            title: 'خوش آمدید به نسخهٔ دموی اسکولیوم',
            body: 'تمامی داده‌های این پنل ساختگی و جهت بررسی امکانات سامانه هستند.',
          },
          {
            userId: demoUser.id,
            type: 'attendance',
            title: 'گزارش حضور و غیاب امروز ثبت شد (نمونه)',
            body: 'کلاس دهم ریاضی الف: ۳ حاضر/تأخیر و ۱ غایب ثبت شده است.',
          },
          {
            userId: demoUser.id,
            type: 'finance',
            title: 'پرداخت جدید شهریه ثبت شد (نمونه)',
            body: 'قسط اول شهریهٔ یکی از دانش‌آموزان نمونه تسویه شد.',
          },
        ],
      });
    }

    // 9. Counseling (Availability, Appointments, Threads)
    const avail1 = await prisma.counselorAvailability.upsert({
      where: {
        counselorId_weekday_startMinute: {
          counselorId: U['counselor1'].id,
          weekday: 6,
          startMinute: 540,
        },
      },
      update: { endMinute: 720, slotMinutes: 30, isActive: true },
      create: {
        counselorId: U['counselor1'].id,
        weekday: 6,
        startMinute: 540,
        endMinute: 720,
        slotMinutes: 30,
        isActive: true,
      },
    });
    const apptStart = new Date(utcDay(2).getTime() + 9 * 3_600_000);
    const apptEnd = new Date(apptStart.getTime() + 30 * 60_000);
    await prisma.counselingAppointment.upsert({
      where: {
        counselorId_startsAt: {
          counselorId: U['counselor1'].id,
          startsAt: apptStart,
        },
      },
      update: {
        status: CounselingAppointmentStatus.CONFIRMED,
        topic: 'برنامه‌ریزی درسی میان‌ترم (نوبت نمونه)',
      },
      create: {
        counselorId: U['counselor1'].id,
        studentId: U['student1'].id,
        requestedById: U['parent1'].id,
        availabilityId: avail1.id,
        startsAt: apptStart,
        endsAt: apptEnd,
        status: CounselingAppointmentStatus.CONFIRMED,
        topic: 'برنامه‌ریزی درسی میان‌ترم (نوبت نمونه)',
      },
    });
    await prisma.counselingThread.upsert({
      where: { id: IDS.counselThread1 },
      update: { subject: 'مشاوره انتخاب رشته و برنامه‌ریزی (نمونه)' },
      create: {
        id: IDS.counselThread1,
        studentId: U['student1'].id,
        counselorId: U['counselor1'].id,
        subject: 'مشاوره انتخاب رشته و برنامه‌ریزی (نمونه)',
        messages: {
          create: [
            {
              senderId: U['student1'].id,
              body: 'سلام؛ برای برنامه‌ریزی مطالعهٔ ریاضی و فیزیک راهنمایی می‌خواستم (نمونه).',
            },
            {
              senderId: U['counselor1'].id,
              body: 'سلام؛ در جلسهٔ پیش‌رو جدول مطالعهٔ هفتگی را با هم تنظیم می‌کنیم (نمونه).',
            },
          ],
        },
      },
    });

    // 10. Behavior Reports & Risk Scores
    await prisma.behaviorReport.upsert({
      where: { id: IDS.behavior1 },
      update: { title: 'مشارکت فعال در کارگاه آزمایشگاه (گزارش نمونه)' },
      create: {
        id: IDS.behavior1,
        studentId: U['student1'].id,
        kind: BehaviorReportKind.ACADEMIC,
        title: 'مشارکت فعال در کارگاه آزمایشگاه (گزارش نمونه)',
        body: 'همکاری بسیار خوب در انجام آزمایش‌های گروهی و ارائهٔ گزارش دقیق (دادهٔ آزمایشی).',
        severity: 1,
        classId: IDS.class1,
        occurredOn: yesterday,
        reportedById: U['teacher2'].id,
        sharedAt: new Date(),
      },
    });
    await prisma.behaviorReport.upsert({
      where: { id: IDS.behavior2 },
      update: { title: 'پیگیری تأخیرهای صبحگاهی (گزارش نمونه)' },
      create: {
        id: IDS.behavior2,
        studentId: U['student2'].id,
        kind: BehaviorReportKind.DISCIPLINARY,
        title: 'پیگیری تأخیرهای صبحگاهی (گزارش نمونه)',
        body: 'توصیه به هماهنگی با اولیا برای حضور به‌موقع در زنگ اول (دادهٔ آزمایشی).',
        severity: 2,
        classId: IDS.class1,
        occurredOn: today,
        reportedById: U['staff1'].id,
        sharedAt: new Date(),
      },
    });
    await prisma.behaviorReport.upsert({
      where: { id: IDS.behavior3 },
      update: { title: 'پیشنهاد گفت‌وگو با مشاور تحصیلی (گزارش نمونه)' },
      create: {
        id: IDS.behavior3,
        studentId: U['student5'].id,
        kind: BehaviorReportKind.WELLBEING,
        title: 'پیشنهاد گفت‌وگو با مشاور تحصیلی (گزارش نمونه)',
        body: 'نیاز به همراهی بیشتر برای مدیریت استرس پیش از امتحانات (دادهٔ آزمایشی).',
        severity: 2,
        classId: IDS.class2,
        occurredOn: yesterday,
        reportedById: U['teacher3'].id,
      },
    });

    await prisma.studentRiskScore.upsert({
      where: { studentId: U['student3'].id },
      update: {
        score: 62,
        band: 'medium',
        factors: { absences: 3, lateSubmissions: 1, note: 'دادهٔ آزمایشی' },
      },
      create: {
        studentId: U['student3'].id,
        score: 62,
        band: 'medium',
        previousScore: 45,
        factors: { absences: 3, lateSubmissions: 1, note: 'دادهٔ آزمایشی' },
      },
    });
    await prisma.studentRiskScore.upsert({
      where: { studentId: U['student1'].id },
      update: {
        score: 12,
        band: 'low',
        factors: { absences: 0, lateSubmissions: 0, note: 'دادهٔ آزمایشی' },
      },
      create: {
        studentId: U['student1'].id,
        score: 12,
        band: 'low',
        previousScore: 15,
        factors: { absences: 0, lateSubmissions: 0, note: 'دادهٔ آزمایشی' },
      },
    });

    // 11. Finance (Tuition Plans, Options, Invoices, Payments, Cheques)
    await prisma.tuitionPlan.upsert({
      where: { id: IDS.tuitionPlan1 },
      update: {
        title: 'طرح شهریه متوسطه دوم ۱۴۰۵-۱۴۰۶ (نمونه دمو)',
        academicYear: '1405-1406',
      },
      create: {
        id: IDS.tuitionPlan1,
        title: 'طرح شهریه متوسطه دوم ۱۴۰۵-۱۴۰۶ (نمونه دمو)',
        academicYear: '1405-1406',
        createdById: authorId,
      },
    });
    await prisma.tuitionPlan.upsert({
      where: { id: IDS.tuitionPlan2 },
      update: {
        title: 'طرح شهریه هنرستان فنی ۱۴۰۵-۱۴۰۶ (نمونه دمو)',
        academicYear: '1405-1406',
      },
      create: {
        id: IDS.tuitionPlan2,
        title: 'طرح شهریه هنرستان فنی ۱۴۰۵-۱۴۰۶ (نمونه دمو)',
        academicYear: '1405-1406',
        createdById: authorId,
      },
    });

    await prisma.tuitionPlanOption.upsert({
      where: {
        planId_title: {
          planId: IDS.tuitionPlan1,
          title: 'پرداخت نقدی (نمونه)',
        },
      },
      update: { amount: 24_000_000, settlementDurationMonths: 1, sortOrder: 1 },
      create: {
        id: IDS.tuitionOpt1,
        planId: IDS.tuitionPlan1,
        title: 'پرداخت نقدی (نمونه)',
        amount: 24_000_000,
        settlementDurationMonths: 1,
        sortOrder: 1,
      },
    });
    await prisma.tuitionPlanOption.upsert({
      where: {
        planId_title: {
          planId: IDS.tuitionPlan1,
          title: 'اقساطی ۶ ماهه (نمونه)',
        },
      },
      update: { amount: 26_000_000, settlementDurationMonths: 6, sortOrder: 2 },
      create: {
        id: IDS.tuitionOpt2,
        planId: IDS.tuitionPlan1,
        title: 'اقساطی ۶ ماهه (نمونه)',
        amount: 26_000_000,
        settlementDurationMonths: 6,
        sortOrder: 2,
      },
    });

    await prisma.invoice.upsert({
      where: { id: IDS.invoice1 },
      update: {
        title: 'شهریه نیم‌سال اول — سارا نمونه یک (دمو)',
        status: InvoiceStatus.PAID,
      },
      create: {
        id: IDS.invoice1,
        studentId: U['student1'].id,
        planId: IDS.tuitionPlan1,
        planOptionId: IDS.tuitionOpt1,
        title: 'شهریه نیم‌سال اول — سارا نمونه یک (دمو)',
        amount: 12_000_000,
        dueDate: utcDay(-5),
        status: InvoiceStatus.PAID,
        installmentNumber: 1,
        installmentCount: 2,
        issuedById: authorId,
      },
    });
    await prisma.invoice.upsert({
      where: { id: IDS.invoice2 },
      update: {
        title: 'قسط اول شهریه — آرش نمونه دو (دمو)',
        status: InvoiceStatus.PARTIALLY_PAID,
      },
      create: {
        id: IDS.invoice2,
        studentId: U['student2'].id,
        planId: IDS.tuitionPlan1,
        planOptionId: IDS.tuitionOpt2,
        title: 'قسط اول شهریه — آرش نمونه دو (دمو)',
        amount: 8_000_000,
        dueDate: utcDay(10),
        status: InvoiceStatus.PARTIALLY_PAID,
        installmentNumber: 1,
        installmentCount: 3,
        issuedById: authorId,
      },
    });
    await prisma.invoice.upsert({
      where: { id: IDS.invoice3 },
      update: {
        title: 'شهریه کارگاه فنی — نیما نمونه پنج (دمو)',
        status: InvoiceStatus.ISSUED,
      },
      create: {
        id: IDS.invoice3,
        studentId: U['student5'].id,
        planId: IDS.tuitionPlan2,
        title: 'شهریه کارگاه فنی — نیما نمونه پنج (دمو)',
        amount: 6_500_000,
        dueDate: utcDay(15),
        status: InvoiceStatus.ISSUED,
        issuedById: authorId,
      },
    });

    await prisma.payment.upsert({
      where: { id: IDS.payment1 },
      update: { amount: 12_000_000 },
      create: {
        id: IDS.payment1,
        invoiceId: IDS.invoice1,
        amount: 12_000_000,
        method: PaymentMethod.BANK_TRANSFER,
        paidAt: utcDay(-4),
        reference: 'DEMO-REF-1001',
        note: 'واریز آزمایشی دمو',
        recordedById: authorId,
      },
    });
    await prisma.payment.upsert({
      where: { id: IDS.payment2 },
      update: { amount: 4_000_000 },
      create: {
        id: IDS.payment2,
        invoiceId: IDS.invoice2,
        amount: 4_000_000,
        method: PaymentMethod.CARD,
        paidAt: yesterday,
        reference: 'DEMO-REF-1002',
        note: 'پرداخت علی‌الحساب آزمایشی دمو',
        recordedById: authorId,
      },
    });

    await prisma.invoiceCheque.upsert({
      where: { invoiceId: IDS.invoice2 },
      update: { status: ChequeStatus.REGISTERED },
      create: {
        invoiceId: IDS.invoice2,
        chequeNumber: 'DEMO-CHQ-001',
        bankName: 'بانک نمونه',
        dueDate: utcDay(20),
        status: ChequeStatus.REGISTERED,
        registeredAt: yesterday,
        registeredById: authorId,
        note: 'چک آزمایشی دمو',
      },
    });

    // 12. Welfare (Activities, Enrollments, Consent Forms, Buffet)
    await prisma.activity.upsert({
      where: { id: IDS.activity1 },
      update: {
        title: 'کارگاه علمی و اردوی رصدخانه (نمونه دمو)',
        isPublished: true,
      },
      create: {
        id: IDS.activity1,
        kind: ActivityKind.TRIP,
        title: 'کارگاه علمی و اردوی رصدخانه (نمونه دمو)',
        description: 'فعالیت فوق‌برنامهٔ نمونه جهت نمایش بخش رفاهی و اردوها.',
        location: 'مرکز علوم نمونه (آزمایشی)',
        startsAt: new Date(Date.now() + 7 * 86_400_000),
        capacity: 30,
        fee: 450_000,
        requiresConsent: true,
        isPublished: true,
        createdById: authorId,
      },
    });
    await prisma.activity.upsert({
      where: { id: IDS.activity2 },
      update: {
        title: 'مسابقهٔ برنامه‌نویسی دانش‌آموزی (نمونه دمو)',
        isPublished: true,
      },
      create: {
        id: IDS.activity2,
        kind: ActivityKind.COMPETITION,
        title: 'مسابقهٔ برنامه‌نویسی دانش‌آموزی (نمونه دمو)',
        description:
          'رقابت الگوریتمی درون‌مدرسه‌ای برای هنرجویان (دادهٔ آزمایشی).',
        location: 'کارگاه کامپیوتر مدرسه (نمونه)',
        startsAt: new Date(Date.now() + 12 * 86_400_000),
        capacity: 20,
        requiresConsent: false,
        isPublished: true,
        createdById: authorId,
      },
    });
    await prisma.activity.upsert({
      where: { id: IDS.activity3 },
      update: {
        title: 'کلاس فوق‌برنامهٔ رباتیک (نمونه دمو)',
        isPublished: true,
      },
      create: {
        id: IDS.activity3,
        kind: ActivityKind.CLASS,
        title: 'کلاس فوق‌برنامهٔ رباتیک (نمونه دمو)',
        description:
          'دورهٔ کارگاهی آشنایی با حسگرها و میکروکنترلرها (دادهٔ آزمایشی).',
        location: 'آزمایشگاه رباتیک (نمونه)',
        startsAt: new Date(Date.now() + 5 * 86_400_000),
        capacity: 15,
        isPublished: true,
        createdById: authorId,
      },
    });

    await prisma.activityEnrollment.upsert({
      where: {
        activityId_studentId: {
          activityId: IDS.activity1,
          studentId: U['student1'].id,
        },
      },
      update: { status: EnrollmentStatus.ENROLLED },
      create: {
        activityId: IDS.activity1,
        studentId: U['student1'].id,
        status: EnrollmentStatus.ENROLLED,
        position: 1,
        enrolledById: U['parent1'].id,
      },
    });
    await prisma.activityEnrollment.upsert({
      where: {
        activityId_studentId: {
          activityId: IDS.activity1,
          studentId: U['student2'].id,
        },
      },
      update: { status: EnrollmentStatus.ENROLLED },
      create: {
        activityId: IDS.activity1,
        studentId: U['student2'].id,
        status: EnrollmentStatus.ENROLLED,
        position: 2,
        enrolledById: U['parent2'].id,
      },
    });
    await prisma.consentForm.upsert({
      where: {
        activityId_studentId: {
          activityId: IDS.activity1,
          studentId: U['student1'].id,
        },
      },
      update: { status: ConsentStatus.GRANTED },
      create: {
        activityId: IDS.activity1,
        studentId: U['student1'].id,
        status: ConsentStatus.GRANTED,
        signedName: 'ولی نمونه یک (دمو)',
        parentId: U['parent1'].id,
        decidedAt: new Date(),
      },
    });
    await prisma.consentForm.upsert({
      where: {
        activityId_studentId: {
          activityId: IDS.activity1,
          studentId: U['student2'].id,
        },
      },
      update: { status: ConsentStatus.PENDING },
      create: {
        activityId: IDS.activity1,
        studentId: U['student2'].id,
        status: ConsentStatus.PENDING,
        parentId: U['parent2'].id,
      },
    });

    const menuTomorrow = utcDay(1);
    const buffetMenu = await prisma.buffetMenu.upsert({
      where: {
        schoolId_serveOn: { schoolId: IDS.school, serveOn: menuTomorrow },
      },
      update: { isPublished: true },
      create: {
        id: IDS.buffet1,
        schoolId: IDS.school,
        serveOn: menuTomorrow,
        orderCutoffAt: new Date(menuTomorrow.getTime() - 4 * 3_600_000),
        items: [
          { id: 'item-1', name: 'ساندویچ سرد سالم (نمونه)', price: 85_000 },
          { id: 'item-2', name: 'شیر و کیک خانگی (نمونه)', price: 55_000 },
          {
            id: 'item-3',
            name: 'میوهٔ فصل بسته‌بندی‌شده (نمونه)',
            price: 45_000,
          },
        ],
        isPublished: true,
        createdById: authorId,
      },
    });
    await prisma.buffetOrder.upsert({
      where: {
        menuId_studentId_itemId: {
          menuId: buffetMenu.id,
          studentId: U['student1'].id,
          itemId: 'item-1',
        },
      },
      update: { quantity: 1, unitPrice: 85_000 },
      create: {
        menuId: buffetMenu.id,
        studentId: U['student1'].id,
        itemId: 'item-1',
        itemName: 'ساندویچ سرد سالم (نمونه)',
        quantity: 1,
        unitPrice: 85_000,
        orderedById: U['parent1'].id,
      },
    });

    // 13. Suggestions
    await prisma.suggestion.upsert({
      where: { id: IDS.suggestion1 },
      update: { title: 'افزایش ساعت باز بودن کتابخانه (پیشنهاد نمونه)' },
      create: {
        id: IDS.suggestion1,
        category: SuggestionCategory.FACILITIES,
        title: 'افزایش ساعت باز بودن کتابخانه (پیشنهاد نمونه)',
        body: 'پیشنهاد می‌شود سالن مطالعه تا ساعت ۱۶ برای دانش‌آموزان باز بماند (دادهٔ آزمایشی).',
        authorId: U['student1'].id,
        status: SuggestionStatus.ANSWERED,
        response:
          'با سپاس؛ در برنامهٔ ترم آینده بررسی و اعمال خواهد شد (پاسخ نمونه).',
        handledById: authorId,
        respondedAt: new Date(),
      },
    });
    await prisma.suggestion.upsert({
      where: { id: IDS.suggestion2 },
      update: { title: 'برگزاری کارگاه آمادگی المپیاد (پیشنهاد نمونه)' },
      create: {
        id: IDS.suggestion2,
        category: SuggestionCategory.EDUCATION,
        title: 'برگزاری کارگاه آمادگی المپیاد (پیشنهاد نمونه)',
        body: 'درخواست برگزاری جلسات حل تمرین المپیاد ریاضی و کامپیوتر (دادهٔ آزمایشی).',
        authorId: U['parent2'].id,
        status: SuggestionStatus.IN_REVIEW,
      },
    });
    await prisma.suggestion.upsert({
      where: { id: IDS.suggestion3 },
      update: { title: 'تنوع بیشتر میان‌وعدهٔ بوفه (پیشنهاد نمونه)' },
      create: {
        id: IDS.suggestion3,
        category: SuggestionCategory.WELFARE,
        title: 'تنوع بیشتر میان‌وعدهٔ بوفه (پیشنهاد نمونه)',
        body: 'پیشنهاد افزودن گزینه‌های سالم‌تر به منوی هفتگی بوفه (دادهٔ آزمایشی).',
        isAnonymous: true,
        authorId: U['student5'].id,
        status: SuggestionStatus.NEW,
      },
    });

    // 14. Student File (StudentProfile + EnrollmentEvent)
    const profileSpecs: Array<[string, string, string, string]> = [
      ['student1', '0000000001', 'ولی نمونه یک (دمو)', 'A+'],
      ['student2', '0000000002', 'ولی نمونه دو (دمو)', 'O+'],
      ['student5', '0000000005', 'ولی نمونه سه (دمو)', 'B+'],
      ['student9', '0000000009', 'ولی نمونه پنج (دمو)', 'AB+'],
    ];
    for (const [uname, nationalId, fatherName, bloodType] of profileSpecs) {
      await prisma.studentProfile.upsert({
        where: { studentId: U[uname].id },
        update: { nationalId, fatherName, bloodType },
        create: {
          studentId: U[uname].id,
          nationalId,
          birthPlace: 'تهران (نمونه)',
          address: 'تهران، خیابان نمونه، پلاک ۱ (دادهٔ آزمایشی)',
          fatherName,
          fatherPhone: '021-00000000',
          emergencyContactName: fatherName,
          emergencyContactPhone: '021-00000000',
          emergencyRelation: 'ولی (نمونه)',
          bloodType,
          healthNote: 'سالم — پروندهٔ سلامت آزمایشی دمو',
        },
      });
    }
    const existingEvents = await prisma.enrollmentEvent.count({
      where: { studentId: U['student1'].id },
    });
    if (existingEvents === 0) {
      await prisma.enrollmentEvent.createMany({
        data: [
          {
            studentId: U['student1'].id,
            kind: EnrollmentEventKind.ENROLLED,
            academicYear: '1405-1406',
            classId: IDS.class1,
            occurredOn: utcDay(-60),
            note: 'ثبت‌نام سال تحصیلی جدید (دادهٔ آزمایشی)',
            recordedById: authorId,
          },
          {
            studentId: U['student5'].id,
            kind: EnrollmentEventKind.PROMOTED,
            academicYear: '1405-1406',
            classId: IDS.class2,
            occurredOn: utcDay(-55),
            note: 'ارتقای پایه به یازدهم کامپیوتر (دادهٔ آزمایشی)',
            recordedById: authorId,
          },
        ],
      });
    }

    // 15. Course Materials
    await prisma.courseMaterial.upsert({
      where: { id: IDS.material1 },
      update: { title: 'جزوهٔ فصل اول ریاضی ۱ (فایل نمونه دمو)' },
      create: {
        id: IDS.material1,
        title: 'جزوهٔ فصل اول ریاضی ۱ (فایل نمونه دمو)',
        description: 'خلاصهٔ نکات و مثال‌های حل‌شدهٔ فصل اول (دادهٔ آزمایشی).',
        subjectId: IDS.subjMath,
        subjectName: 'ریاضی ۱ (نمونه)',
        classIds: [IDS.class1],
        audience: MaterialAudience.CLASS,
        uploadedById: U['teacher1'].id,
      },
    });
    await prisma.courseMaterial.upsert({
      where: { id: IDS.material2 },
      update: { title: 'راهنمای پروژه‌های عملی HTML و CSS (فایل نمونه دمو)' },
      create: {
        id: IDS.material2,
        title: 'راهنمای پروژه‌های عملی HTML و CSS (فایل نمونه دمو)',
        description:
          'منبع کمک‌آموزشی برای هنرجویان رشتهٔ کامپیوتر (دادهٔ آزمایشی).',
        subjectId: IDS.subjCode,
        subjectName: 'توسعه نرم‌افزار (نمونه)',
        classIds: [IDS.class2],
        audience: MaterialAudience.PUBLIC,
        uploadedById: U['teacher3'].id,
      },
    });
    await prisma.courseMaterial.upsert({
      where: { id: IDS.material3 },
      update: { title: 'بانک فرمول‌های فیزیک و شیمی (فایل نمونه دمو)' },
      create: {
        id: IDS.material3,
        title: 'بانک فرمول‌های فیزیک و شیمی (فایل نمونه دمو)',
        description:
          'مرجع سریع فرمول‌های مهم برای آمادگی امتحانات (دادهٔ آزمایشی).',
        subjectId: IDS.subjPhysics,
        subjectName: 'فیزیک ۱ (نمونه)',
        classIds: [IDS.class1, IDS.class3],
        audience: MaterialAudience.PUBLIC,
        uploadedById: U['teacher2'].id,
      },
    });

    // 16. Online Meetings (3 sample rooms)
    await upsertRecord(prisma, 'meetings', IDS.meeting1, {
      title: 'کلاس آنلاین نمونه — ریاضی ۱ (دمو)',
      slug: 'demo-math-room',
      class_id: IDS.class1,
      class_ids: [IDS.class1],
      subject_id: IDS.subjMath,
      teacher_id: U['teacher1'].id,
      audience: 'classes',
      is_active: true,
      passcode: '1234',
      starts_at: new Date(Date.now() + 3_600_000).toISOString(),
      ends_at: new Date(Date.now() + 7_200_000).toISOString(),
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'meetings', IDS.meeting2, {
      title: 'کارگاه آنلاین نمونه — توسعه نرم‌افزار (دمو)',
      slug: 'demo-code-room',
      class_id: IDS.class2,
      class_ids: [IDS.class2],
      subject_id: IDS.subjCode,
      teacher_id: U['teacher3'].id,
      audience: 'classes',
      is_active: true,
      passcode: '5678',
      starts_at: new Date(Date.now() + 86_400_000).toISOString(),
      ends_at: new Date(Date.now() + 90_000_000).toISOString(),
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'meetings', IDS.meeting3, {
      title: 'جلسهٔ آنلاین نمونه اولیا و مربیان (دمو)',
      slug: 'demo-parents-room',
      class_id: IDS.class1,
      class_ids: [IDS.class1, IDS.class2],
      teacher_id: U['staff1'].id,
      audience: 'parents',
      is_active: true,
      passcode: '9012',
      starts_at: new Date(Date.now() + 2 * 86_400_000).toISOString(),
      ends_at: new Date(Date.now() + 2 * 86_400_000 + 3_600_000).toISOString(),
      created_at: nowIso,
    });

    console.log('Schoolium synthetic demo seed completed successfully.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
