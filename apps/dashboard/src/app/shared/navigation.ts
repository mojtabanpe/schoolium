import type { UserRole } from '@schoolium/models';

export interface NavItem {
  label: string;
  path: string;
  icon: string;
  permission?: string;
  group: NavGroupId | 'primary';
}

export type NavGroupId =
  'school' | 'education' | 'communication' | 'admission' | 'website' | 'system';

export interface NavGroup {
  id: NavGroupId;
  label: string;
  icon: string;
  items: NavItem[];
}

/**
 * Every destination in the dashboard, and who may reach it.
 *
 * This list is the **single** source of truth for both the sidebar and `navGuard`
 * (`core/guards/nav-guard.ts`), which is why it lives here rather than inside the
 * sidebar component. Hiding a link never stopped anyone typing the URL, and until
 * P9-3 that was the whole of the access control on this side: a student who typed
 * `/admin` got the permission-management screen.
 */
export const ALL_NAV_ITEMS: NavItem[] = [
  {
    label: 'داشبورد',
    path: '/dashboard',
    icon: 'lucideLayoutDashboard',
    group: 'primary',
  },
  // Every role has one, and it is all a student may edit about themselves (P9-4).
  {
    label: 'پروفایل من',
    path: '/profile',
    icon: 'lucideUser',
    group: 'primary',
  },
  {
    label: 'کلاس‌ها',
    path: '/classes',
    icon: 'lucideSchool',
    permission: 'manage_classes',
    group: 'school',
  },
  {
    label: 'دروس',
    path: '/subjects',
    icon: 'lucideBookOpen',
    permission: 'manage_classes',
    group: 'school',
  },
  {
    label: 'دانش‌آموزان',
    path: '/students',
    icon: 'lucideGraduationCap',
    permission: 'manage_students',
    group: 'school',
  },
  {
    label: 'اولیا',
    path: '/parents',
    icon: 'lucideUsers',
    permission: 'manage_students',
    group: 'school',
  },
  {
    label: 'معلمان',
    path: '/teachers',
    icon: 'lucideAward',
    permission: 'manage_teachers',
    group: 'school',
  },
  {
    // P12-6. «کادر مدرسه» the accounts, beside «کادر مدرسه» the website page under
    // «محتوای وب‌سایت» — this one is who may sign in, that one is who is pictured.
    label: 'کادر مدرسه',
    path: '/staff',
    icon: 'lucideBriefcase',
    permission: 'manage_teachers',
    group: 'school',
  },
  {
    label: 'حضور و غیاب',
    path: '/attendance',
    icon: 'lucideClipboardList',
    permission: 'manage_attendance',
    group: 'school',
  },
  {
    label: 'پرونده دانش‌آموز',
    path: '/student-file',
    icon: 'lucideFolderOpen',
    permission: 'manage_students',
    group: 'school',
  },
  {
    label: 'پیشنهادها',
    path: '/suggestions',
    icon: 'lucideLightbulb',
    permission: 'manage_suggestions',
    group: 'communication',
  },
  {
    label: 'امور مالی',
    path: '/finance',
    icon: 'lucideWallet',
    permission: 'manage_finance',
    group: 'school',
  },
  {
    label: 'صدور شهریه',
    path: '/tuition-issuance',
    icon: 'lucideReceipt',
    permission: 'manage_finance',
    group: 'school',
  },
  {
    label: 'رفاه و فوق‌برنامه',
    path: '/welfare',
    icon: 'lucideSparkles',
    permission: 'manage_welfare',
    group: 'school',
  },
  {
    label: 'مشاوره',
    path: '/counseling',
    icon: 'lucideCompass',
    permission: 'manage_counseling',
    group: 'communication',
  },
  {
    label: 'گزارش‌های رفتاری',
    path: '/behavior',
    icon: 'lucideFlag',
    permission: 'manage_students',
    group: 'communication',
  },
  {
    label: 'برنامه و کارنامه',
    path: '/academics',
    icon: 'lucideCalendarDays',
    permission: 'view_reports',
    group: 'education',
  },
  {
    label: 'آزمون‌ها',
    path: '/exams',
    icon: 'lucideFileText',
    permission: 'manage_exams',
    group: 'education',
  },
  {
    label: 'نمرات',
    path: '/grades',
    icon: 'lucideBarChart3',
    permission: 'manage_grades',
    group: 'education',
  },
  {
    label: 'تکالیف',
    path: '/assignments',
    icon: 'lucideFileText',
    permission: 'manage_assignments',
    group: 'education',
  },
  {
    // P9-5. Staff need `manage_materials` to file anything here; students and parents
    // reach it through their own lists below, because reading the repository is the
    // point of it.
    label: 'مخزن درسی',
    path: '/materials',
    icon: 'lucideFolderOpen',
    permission: 'manage_materials',
    group: 'education',
  },
  {
    label: 'گزارش‌ها',
    path: '/reports',
    icon: 'lucideGauge',
    permission: 'view_reports',
    group: 'education',
  },
  {
    label: 'پیام‌ها',
    path: '/messages',
    icon: 'lucideMessageSquare',
    permission: 'manage_messages',
    group: 'communication',
  },
  {
    label: 'جلسات مجازی',
    path: '/meetings',
    icon: 'lucideVideo',
    permission: 'manage_classes',
    group: 'communication',
  },
  {
    label: 'کلاس‌های ضبط‌شده',
    path: '/recordings',
    icon: 'lucideFilm',
    permission: 'manage_classes',
    group: 'communication',
  },
  {
    label: 'پیش‌ثبت‌نام‌ها',
    path: '/preregistrations',
    icon: 'lucideReceipt',
    permission: 'manage_students',
    group: 'admission',
  },
  {
    label: 'درخواست‌های همکاری',
    path: '/teacher-applications',
    icon: 'lucideUserPlus',
    permission: 'manage_teachers',
    group: 'admission',
  },
  {
    // P9-8. An announcement is published to the public site, so it is edited beside
    // the rest of the site's content rather than in «ارتباطات».
    label: 'اعلانات',
    path: '/announcements',
    icon: 'lucideMegaphone',
    permission: 'manage_announcements',
    group: 'website',
  },
  {
    label: 'مقالات',
    path: '/site-articles',
    icon: 'lucideNewspaper',
    permission: 'manage_announcements',
    group: 'website',
  },
  {
    // P9-1. The timeline rail on the home page.
    label: 'مناسبت‌ها',
    path: '/site-occasions',
    icon: 'lucideCalendarDays',
    permission: 'manage_announcements',
    group: 'website',
  },
  {
    label: 'رشته‌های تحصیلی',
    path: '/study-fields',
    icon: 'lucideGraduationCap',
    permission: 'manage_announcements',
    group: 'website',
  },
  {
    label: 'امکانات',
    path: '/facilities',
    icon: 'lucideBuilding2',
    permission: 'manage_announcements',
    group: 'website',
  },
  {
    label: 'افتخارات',
    path: '/site-honors',
    icon: 'lucideTrophy',
    permission: 'manage_announcements',
    group: 'website',
  },
  {
    label: 'کادر مدرسه',
    path: '/site-staff',
    icon: 'lucideUsers',
    permission: 'manage_announcements',
    group: 'website',
  },
  {
    label: 'اسلایدر',
    path: '/site-slides',
    icon: 'lucideImage',
    permission: 'manage_announcements',
    group: 'website',
  },
  {
    label: 'پاپ‌آپ',
    path: '/site-promos',
    icon: 'lucideImage',
    permission: 'manage_announcements',
    group: 'website',
  },
  {
    label: 'تنظیمات سایت',
    path: '/site-settings',
    icon: 'lucideGlobe',
    permission: 'manage_announcements',
    group: 'website',
  },
  {
    label: 'نمای کلی سامانه',
    path: '/platform',
    icon: 'lucideGlobe',
    group: 'system',
  },
  {
    label: 'مدیریت دسترسی‌ها',
    path: '/admin',
    icon: 'lucideSettings',
    group: 'system',
  },
  {
    label: 'درخواست‌های سایت',
    path: '/requests',
    icon: 'lucideClipboardList',
    group: 'system',
  },
  // The vendor ledger, not school finance — `/finance` is the school's own money.
  // Super-admin only, and the page asks for its own passphrase on top of the login,
  // so this role filter is the first of two locks rather than the only one.
  {
    label: 'صورتحساب سایت',
    path: '/billing',
    icon: 'lucideCreditCard',
    group: 'system',
  },
];

export const NAV_GROUPS: ReadonlyArray<Omit<NavGroup, 'items'>> = [
  { id: 'school', label: 'مدرسه', icon: 'lucideSchool' },
  { id: 'education', label: 'آموزش', icon: 'lucideBookOpen' },
  { id: 'communication', label: 'ارتباطات', icon: 'lucideMessageSquare' },
  { id: 'admission', label: 'پذیرش و همکاری', icon: 'lucideUserPlus' },
  { id: 'website', label: 'محتوای وب‌سایت', icon: 'lucideGlobe' },
  { id: 'system', label: 'مدیریت سیستم', icon: 'lucideSettings' },
];

/**
 * What each non-admin role may reach, by path.
 *
 * Spelled out rather than derived from permissions, because the two do not line up:
 * a student holds no `manage_materials` and must still be able to read the
 * repository, while `manage_messages` is granted to students to mean "you may use
 * messaging" and would otherwise let the list argue they can administer it.
 */
const TEACHER_ITEMS = [
  '/dashboard',
  '/profile',
  '/suggestions',
  '/grades',
  '/exams',
  '/academics',
  '/attendance',
  '/assignments',
  '/materials',
  '/announcements',
  '/messages',
  '/classes',
];
/**
 * Staff reach what a teacher reaches. The repository and roll-call screens behave
 * differently for them — every class's shelf, and «موجه‌سازی» — but that is the API's
 * answer to the same request, not another destination.
 */
const STAFF_ITEMS = TEACHER_ITEMS;
const STUDENT_ITEMS = [
  '/dashboard',
  '/profile',
  '/suggestions',
  '/student-file',
  '/welfare',
  '/finance',
  '/counseling',
  '/behavior',
  '/grades',
  '/exams',
  '/academics',
  '/attendance',
  '/assignments',
  '/materials',
  '/announcements',
  '/messages',
];
const PARENT_ITEMS = STUDENT_ITEMS;

/**
 * The destinations this caller may open.
 *
 * The unknown-role branch returns the primary items only — «داشبورد» and
 * «پروفایل من» — and that is the important line in this file. It used to return
 * *everything*, on the reasoning that anything not teacher/student/parent/admin had
 * to be a super admin; but the role was read from a `profiles` row that students and
 * parents are not allowed to read, so their profile load 403'd, their role came back
 * null, and the fallback handed them the full administrator menu. Access control
 * fails closed here.
 */
export function navItemsFor(
  role: UserRole | null,
  hasPermission: (permission: string) => boolean,
): NavItem[] {
  if (role === 'super_admin') return ALL_NAV_ITEMS;
  if (role === 'admin') {
    return ALL_NAV_ITEMS.filter(
      (item) =>
        item.path !== '/platform' &&
        item.path !== '/admin' &&
        item.path !== '/billing' &&
        item.path !== '/requests' &&
        (!item.permission ||
          hasPermission(item.permission) ||
          item.group === 'primary'),
    );
  }
  const allowed =
    role === 'teacher'
      ? TEACHER_ITEMS
      : role === 'staff'
        ? STAFF_ITEMS
        : role === 'student'
          ? STUDENT_ITEMS
          : role === 'parent'
            ? PARENT_ITEMS
            : null;
  if (!allowed) return ALL_NAV_ITEMS.filter((item) => item.group === 'primary');
  return ALL_NAV_ITEMS.filter((item) => allowed.includes(item.path));
}

/**
 * Whether a URL is one of this caller's destinations. Child segments count as the
 * parent destination (`/student-file/abc` is `/student-file`), and a URL that matches
 * no destination at all is refused — a path nobody navigates to from the menu is not
 * a page this guard should be inventing access to.
 */
export function defaultHomePath(role: UserRole | null): string {
  return role === 'super_admin' ? '/platform' : '/dashboard';
}

export function canOpenPath(
  role: UserRole | null,
  hasPermission: (permission: string) => boolean,
  url: string,
): boolean {
  const path = url.split(/[?#]/)[0].replace(/\/+$/, '') || '/dashboard';
  if (path === '/install') return true;
  const item = ALL_NAV_ITEMS.find(
    (candidate) =>
      path === candidate.path || path.startsWith(`${candidate.path}/`),
  );
  if (!item) return false;
  return navItemsFor(role, hasPermission).includes(item);
}
