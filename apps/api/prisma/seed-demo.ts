import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { hash } from 'bcryptjs';
import { PrismaClient } from '../src/generated/prisma/client';
import { ActivityKind, PeriodKind, Role } from '../src/generated/prisma/enums';
import { syncPermissions } from './permissions';

/**
 * Idempotent synthetic demo seed for Schoolium Phase 1.
 * Every record is explicitly synthetic / labeled as demo data — zero real school
 * data, zero personal data, and zero external secrets.
 */

const IDS = {
  school: '10000000-0000-4000-8000-000000000001',
  class1: '20000000-0000-4000-8000-000000000001',
  class2: '20000000-0000-4000-8000-000000000002',
  subjMath: '21000000-0000-4000-8000-000000000001',
  subjPhysics: '21000000-0000-4000-8000-000000000002',
  subjCode: '21000000-0000-4000-8000-000000000003',
  subjLit: '21000000-0000-4000-8000-000000000004',
  settings: '30000000-0000-4000-8000-000000000001',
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
  meeting1: '38000000-0000-4000-8000-000000000001',
  periodEntry: '40000000-0000-4000-8000-000000000001',
  period1: '40000000-0000-4000-8000-000000000002',
  period2: '40000000-0000-4000-8000-000000000003',
  tuitionPlan: '41000000-0000-4000-8000-000000000001',
  activity1: '42000000-0000-4000-8000-000000000001',
} as const;

async function upsertRecord(
  prisma: PrismaClient,
  table: string,
  sourceId: string,
  data: Record<string, unknown>,
) {
  const sourceTable = table.startsWith('public.') ? table : `public.${table}`;
  const payload = table === 'site_settings' ? data : { id: sourceId, ...data };
  await prisma.appRecord.upsert({
    where: { sourceTable_sourceId: { sourceTable, sourceId } },
    update: { payload: payload as never },
    create: { sourceTable, sourceId, payload: payload as never },
  });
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

    // 2. Synthetic Users (Demo read-only + Local QA Admin + Teachers/Staff/Students/Parents)
    const demoPassHash = await hash('DemoReadOnly!2026', 10);
    const adminPass = process.env['SEED_ADMIN_PASSWORD']?.trim() || 'SchooliumQA!2026';
    const adminPassHash = await hash(adminPass, 10);
    const samplePassHash = await hash('SampleUser!2026', 10);

    const demoUser = await prisma.user.upsert({
      where: { email: 'demo@schoolium.ir' },
      update: {
        username: 'demo',
        fullName: 'بازدیدکننده دمو (فقط خواندنی)',
        role: Role.SUPER_ADMIN,
        isActive: true,
        isDemo: true,
      },
      create: {
        email: 'demo@schoolium.ir',
        username: 'demo',
        passwordHash: demoPassHash,
        fullName: 'بازدیدکننده دمو (فقط خواندنی)',
        role: Role.SUPER_ADMIN,
        isActive: true,
        isDemo: true,
      },
    });

    const qaAdmin = await prisma.user.upsert({
      where: { email: 'admin@schoolium.ir' },
      update: {
        username: 'admin',
        fullName: 'مدیر آزمایشی اسکولیوم',
        role: Role.SUPER_ADMIN,
        isActive: true,
        isDemo: false,
      },
      create: {
        email: 'admin@schoolium.ir',
        username: 'admin',
        passwordHash: adminPassHash,
        fullName: 'مدیر آزمایشی اسکولیوم',
        role: Role.SUPER_ADMIN,
        isActive: true,
        isDemo: false,
      },
    });

    const sampleUsersSpec: Array<{
      email: string;
      username: string;
      fullName: string;
      role: Role;
      classId?: string;
    }> = [
      { email: 'teacher1@demo.schoolium.ir', username: 'teacher1', fullName: 'مریم آموزشی (معلم نمونه)', role: Role.TEACHER },
      { email: 'teacher2@demo.schoolium.ir', username: 'teacher2', fullName: 'رضا علمی (معلم نمونه)', role: Role.TEACHER },
      { email: 'staff1@demo.schoolium.ir', username: 'staff1', fullName: 'نگار اجرایی (معاون نمونه)', role: Role.STAFF },
      { email: 'student1@demo.schoolium.ir', username: 'student1', fullName: 'سارا نمونه یک (دانش‌آموز دمو)', role: Role.STUDENT, classId: IDS.class1 },
      { email: 'student2@demo.schoolium.ir', username: 'student2', fullName: 'آرش نمونه دو (دانش‌آموز دمو)', role: Role.STUDENT, classId: IDS.class1 },
      { email: 'student3@demo.schoolium.ir', username: 'student3', fullName: 'نیما نمونه سه (دانش‌آموز دمو)', role: Role.STUDENT, classId: IDS.class2 },
      { email: 'student4@demo.schoolium.ir', username: 'student4', fullName: 'رها نمونه چهار (دانش‌آموز دمو)', role: Role.STUDENT, classId: IDS.class2 },
      { email: 'parent1@demo.schoolium.ir', username: 'parent1', fullName: 'ولی نمونه یک (دمو)', role: Role.PARENT },
      { email: 'parent2@demo.schoolium.ir', username: 'parent2', fullName: 'ولی نمونه دو (دمو)', role: Role.PARENT },
    ];

    const createdUsers: Record<string, { id: string; fullName: string; role: Role }> = {};
    for (const u of sampleUsersSpec) {
      const row = await prisma.user.upsert({
        where: { email: u.email },
        update: { fullName: u.fullName, role: u.role, classId: u.classId ?? null, isActive: true },
        create: {
          email: u.email,
          username: u.username,
          passwordHash: samplePassHash,
          fullName: u.fullName,
          role: u.role,
          classId: u.classId ?? null,
          isActive: true,
        },
      });
      createdUsers[u.username] = { id: row.id, fullName: row.fullName, role: row.role };
    }

    // Link demo & sample users to sample school
    for (const u of [demoUser, qaAdmin, ...Object.values(createdUsers)]) {
      await prisma.schoolMembership.upsert({
        where: { userId_schoolId: { userId: u.id, schoolId: school.id } },
        update: { schoolRole: u.role },
        create: { userId: u.id, schoolId: school.id, schoolRole: u.role },
      });
    }

    const nowIso = new Date().toISOString();

    // 3. Public Site Content (synthetic demo records in AppRecord)
    const siteSettingsEntries: Array<[string, string]> = [
      ['address', 'تهران، خیابان نمونه، پلاک ۱ (دادهٔ آزمایشی دمو)'],
      ['phone', '021-00000000'],
      ['email', 'demo@schoolium.ir'],
      ['postal_code', '0000000000'],
      ['working_hours', 'شنبه تا چهارشنبه ۷:۳۰ تا ۱۴:۰۰ (نمونه دمو)'],
      ['instagram', 'schoolium.ir'],
      ['instagram_url', 'https://schoolium.ir'],
      ['telegram_url', 'https://schoolium.ir'],
      ['rubika', '@schoolium_demo'],
      ['rubika_url', 'https://schoolium.ir'],
    ];
    for (const [key, value] of siteSettingsEntries) {
      await upsertRecord(prisma, 'site_settings', key, { key, value, updated_at: nowIso });
    }

    await upsertRecord(prisma, 'site_slides', IDS.slide1, {
      title: 'خوش آمدید به مدرسه نمونه اسکولیوم (نسخهٔ دمو)',
      subtitle: 'تمام بخش‌های سایت عمومی و پنل ۴۰بخشی از یک مرکز مدیریت می‌شوند',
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
      name: 'ریاضی و فیزیک (نمونه دمو)',
      level: 'متوسطه دوم',
      short_description: 'توضیح آزمایشی رشتهٔ ریاضی و فیزیک در مدرسه نمونه اسکولیوم.',
      description: 'این متن یک نمونهٔ آزمایشی برای نمایش صفحهٔ جزئیات رشته در قالب عمومی اسکولیوم است.',
      sort_order: 1,
      is_active: true,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'study_fields', IDS.field2, {
      slug: 'experimental-science-demo',
      name: 'علوم تجربی (نمونه دمو)',
      level: 'متوسطه دوم',
      short_description: 'توضیح آزمایشی رشتهٔ علوم تجربی با آزمایشگاه‌های شبیه‌سازی‌شده.',
      description: 'این متن یک نمونهٔ آزمایشی برای نمایش صفحهٔ جزئیات رشتهٔ علوم تجربی است.',
      sort_order: 2,
      is_active: true,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'study_fields', IDS.field3, {
      slug: 'computer-network-demo',
      name: 'شبکه و نرم‌افزار رایانه (نمونه دمو)',
      level: 'هنرستان فنی',
      short_description: 'توضیح آزمایشی رشتهٔ کامپیوتر و برنامه‌نویسی برای دمو.',
      description: 'این متن یک نمونهٔ آزمایشی برای نمایش صفحهٔ جزئیات رشتهٔ کامپیوتر است.',
      sort_order: 3,
      is_active: true,
      created_at: nowIso,
    });

    await upsertRecord(prisma, 'facilities', IDS.fac1, {
      slug: 'science-lab-demo',
      title: 'آزمایشگاه علوم (نمونه دمو)',
      short_description: 'فضای آزمایشگاهی استاندارد برای دروس فیزیک، شیمی و زیست (دادهٔ آزمایشی).',
      description: 'شرح کامل امکانات آزمایشگاه در نسخهٔ واقعی توسط مدیر مدرسه وارد می‌شود.',
      sort_order: 1,
      is_active: true,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'facilities', IDS.fac2, {
      slug: 'computer-lab-demo',
      title: 'کارگاه کامپیوتر و رباتیک (نمونه دمو)',
      short_description: 'تجهیزات کارگاهی برای آموزش عملی برنامه‌نویسی و فناوری (دادهٔ آزمایشی).',
      description: 'شرح کامل کارگاه کامپیوتر در نسخهٔ واقعی توسط مدیر مدرسه وارد می‌شود.',
      sort_order: 2,
      is_active: true,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'facilities', IDS.fac3, {
      slug: 'library-demo',
      title: 'کتابخانه و سالن مطالعه (نمونه دمو)',
      short_description: 'محیط آرام مطالعه و منابع کمک‌آموزشی (دادهٔ آزمایشی).',
      description: 'شرح کامل کتابخانه در نسخهٔ واقعی توسط مدیر مدرسه وارد می‌شود.',
      sort_order: 3,
      is_active: true,
      created_at: nowIso,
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
      name: 'دکتر الف. نمونه (دمو)',
      role: 'مدیر مدرسه (نمونه)',
      bio: 'معرفی آزمایشی کادر مدیریت در وب‌سایت نمونه اسکولیوم.',
      sort_order: 1,
      is_active: true,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'site_staff', IDS.staffCard2, {
      name: 'مریم آموزشی (دمو)',
      role: 'معاون آموزشی (نمونه)',
      bio: 'معرفی آزمایشی کادر آموزشی در وب‌سایت نمونه اسکولیوم.',
      sort_order: 2,
      is_active: true,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'site_staff', IDS.staffCard3, {
      name: 'رضا علمی (دمو)',
      role: 'مشاور تحصیلی (نمونه)',
      bio: 'معرفی آزمایشی بخش مشاوره در وب‌سایت نمونه اسکولیوم.',
      sort_order: 3,
      is_active: true,
      created_at: nowIso,
    });

    await upsertRecord(prisma, 'articles', IDS.article1, {
      title: 'آغاز ثبت‌نام سال تحصیلی جدید در مدرسه نمونه اسکولیوم (خبر آزمایشی)',
      summary: 'این یک خبر آزمایشی برای نمایش بخش اخبار و اطلاعیه‌های وب‌سایت عمومی مدرسه است.',
      content: 'متن کامل خبر آزمایشی: خانواده‌های گرامی می‌توانند از طریق بخش پیش‌ثبت‌نام آنلاین درخواست خود را ثبت کنند و وضعیت آن را در پنل پیگیری نمایند.',
      category: 'اطلاعیه',
      published: true,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'articles', IDS.article2, {
      title: 'برگزاری کارگاه آشنایی با کلاس آنلاین و آزمون‌های هوشمند (خبر آزمایشی)',
      summary: 'گزارش نمونه از امکانات سامانهٔ یکپارچهٔ اسکولیوم برای معلمان و دانش‌آموزان.',
      content: 'این متن صرفاً دادهٔ نمایشی دمو است و توسط مدیر مدرسه از بخش «اخبار و مقالات» در پنل مدیریت ویرایش می‌شود.',
      category: 'آموزشی',
      published: true,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'articles', IDS.article3, {
      title: 'راهنمای استفاده از پروندهٔ دیجیتال دانش‌آموز برای اولیا (خبر آزمایشی)',
      summary: 'چگونه اولیا گزارش حضور و غیاب، نمرات و شهریه را آنلاین مشاهده می‌کنند.',
      content: 'اولیا با ورود به پنل اختصاصی خود می‌توانند گزارش‌های آموزشی، انضباطی و مالی فرزند خود را به‌صورت لحظه‌ای دنبال کنند.',
      category: 'راهنما',
      published: true,
      created_at: nowIso,
    });

    await upsertRecord(prisma, 'announcements', IDS.ann1, {
      title: 'اطلاعیهٔ نمونه: بازگشایی پنل دمو برای بررسی امکانات',
      content: 'این اطلاعیه به‌صورت آزمایشی ثبت شده است. در حالت دمو تمامی بخش‌های پنل قابل مشاهده هستند.',
      target_role: 'all',
      is_published: true,
      created_at: nowIso,
    });
    await upsertRecord(prisma, 'announcements', IDS.ann2, {
      title: 'اطلاعیهٔ نمونه: برنامهٔ امتحانات میان‌ترم (آزمایشی)',
      content: 'برنامهٔ آزمایشی امتحانات در بخش آزمون‌ها و تقویم آموزشی قابل مشاهده است.',
      target_role: 'student',
      is_published: true,
      created_at: nowIso,
    });

    // 4. Classes, Subjects & Sample Meeting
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

    await upsertRecord(prisma, 'subjects', IDS.subjMath, { name: 'ریاضی ۱ (نمونه)', code: 'DEMO-MATH', created_at: nowIso });
    await upsertRecord(prisma, 'subjects', IDS.subjPhysics, { name: 'فیزیک ۱ (نمونه)', code: 'DEMO-PHYS', created_at: nowIso });
    await upsertRecord(prisma, 'subjects', IDS.subjCode, { name: 'توسعه نرم‌افزار (نمونه)', code: 'DEMO-CODE', created_at: nowIso });
    await upsertRecord(prisma, 'subjects', IDS.subjLit, { name: 'ادبیات فارسی (نمونه)', code: 'DEMO-LIT', created_at: nowIso });

    await upsertRecord(prisma, 'meetings', IDS.meeting1, {
      title: 'کلاس آنلاین نمونه — ریاضی (دمو)',
      slug: 'demo-math-room',
      class_id: IDS.class1,
      class_ids: [IDS.class1],
      teacher_id: createdUsers['teacher1'].id,
      status: 'scheduled',
      starts_at: new Date(Date.now() + 3_600_000).toISOString(),
      created_at: nowIso,
    });

    // 5. Relational sample records (SchoolPeriod, TuitionPlan, Activity)
    await prisma.schoolPeriod.upsert({
      where: { sortOrder: 0 },
      update: { name: 'ورود صبحگاهی (نمونه)', kind: PeriodKind.ENTRY, startMinute: 450, endMinute: 465 },
      create: { id: IDS.periodEntry, name: 'ورود صبحگاهی (نمونه)', kind: PeriodKind.ENTRY, startMinute: 450, endMinute: 465, sortOrder: 0 },
    });
    await prisma.schoolPeriod.upsert({
      where: { sortOrder: 1 },
      update: { name: 'زنگ اول (نمونه)', kind: PeriodKind.CLASS, startMinute: 480, endMinute: 570 },
      create: { id: IDS.period1, name: 'زنگ اول (نمونه)', kind: PeriodKind.CLASS, startMinute: 480, endMinute: 570, sortOrder: 1 },
    });
    await prisma.schoolPeriod.upsert({
      where: { sortOrder: 2 },
      update: { name: 'زنگ دوم (نمونه)', kind: PeriodKind.CLASS, startMinute: 585, endMinute: 675 },
      create: { id: IDS.period2, name: 'زنگ دوم (نمونه)', kind: PeriodKind.CLASS, startMinute: 585, endMinute: 675, sortOrder: 2 },
    });

    await prisma.tuitionPlan.upsert({
      where: { id: IDS.tuitionPlan },
      update: {
        title: 'طرح شهریه نمونه ۱۴۰۵-۱۴۰۶ (دادهٔ آزمایشی)',
        academicYear: '1405-1406',
        createdById: qaAdmin.id,
      },
      create: {
        id: IDS.tuitionPlan,
        title: 'طرح شهریه نمونه ۱۴۰۵-۱۴۰۶ (دادهٔ آزمایشی)',
        academicYear: '1405-1406',
        createdById: qaAdmin.id,
      },
    });

    await prisma.activity.upsert({
      where: { id: IDS.activity1 },
      update: {
        kind: ActivityKind.TRIP,
        title: 'کارگاه علمی و اردوی نمونه (دادهٔ آزمایشی)',
        description: 'فعالیت فوق‌برنامهٔ نمونه جهت نمایش بخش رفاهی و اردوها.',
        location: 'مرکز علوم نمونه (آزمایشی)',
        startsAt: new Date(Date.now() + 7 * 86_400_000),
        capacity: 30,
        isPublished: true,
        createdById: qaAdmin.id,
      },
      create: {
        id: IDS.activity1,
        kind: ActivityKind.TRIP,
        title: 'کارگاه علمی و اردوی نمونه (دادهٔ آزمایشی)',
        description: 'فعالیت فوق‌برنامهٔ نمونه جهت نمایش بخش رفاهی و اردوها.',
        location: 'مرکز علوم نمونه (آزمایشی)',
        startsAt: new Date(Date.now() + 7 * 86_400_000),
        capacity: 30,
        isPublished: true,
        createdById: qaAdmin.id,
      },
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
