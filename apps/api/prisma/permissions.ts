import type { PrismaClient } from '../src/generated/prisma/client';
import { Role } from '../src/generated/prisma/enums';

/**
 * The permission catalogue and who holds what. Kept apart from `seed.ts` because the
 * two halves of seeding have different needs: this half is pure reference data that
 * every environment must have and that needs nothing but a database connection, while
 * creating the first super admin needs `SEED_ADMIN_*` secrets.
 *
 * Production runs only this half on every deploy (see `compose.production.yaml`), so a
 * permission added here reaches the live database without anyone remembering to run
 * anything. Before this split, production had no seeding step at all and a new
 * permission — `manage_exams` — silently never arrived, leaving the feature behind it
 * usable by nobody but SUPER_ADMIN, who bypasses the guard.
 */
export const permissionDefinitions = [
  ['manage_students', 'مدیریت دانش‌آموزان'],
  ['manage_teachers', 'مدیریت معلمان'],
  ['manage_classes', 'مدیریت کلاس‌ها'],
  ['manage_grades', 'مدیریت نمرات'],
  ['manage_attendance', 'مدیریت حضور و غیاب'],
  ['manage_assignments', 'مدیریت تکالیف'],
  ['manage_exams', 'مدیریت آزمون‌ها'],
  ['manage_announcements', 'مدیریت اعلانات'],
  ['manage_messages', 'مدیریت پیام‌ها'],
  ['manage_counseling', 'مدیریت مشاوره'],
  ['manage_finance', 'مدیریت مالی'],
  ['manage_welfare', 'مدیریت رفاهی و فوق‌برنامه'],
  ['manage_suggestions', 'مدیریت پیشنهادات'],
  ['manage_materials', 'مدیریت مخزن درسی'],
  ['view_reports', 'مشاهده گزارش‌ها'],
  ['view_own_academic', 'مشاهده اطلاعات آموزشی خود'],
  ['view_child_academic', 'مشاهده اطلاعات آموزشی فرزند'],
] as const;

/** What a student or parent gets; an admin gets everything else. Spelled out rather
 * than sliced by position — a `slice(0, n)` silently regrants or drops permissions the
 * moment one is inserted above it. */
const SELF_SERVICE_PERMISSIONS = ['view_own_academic', 'view_child_academic'];

export const rolePermissions: Partial<Record<Role, readonly string[]>> = {
  [Role.ADMIN]: permissionDefinitions
    .map(([key]) => key)
    .filter((key) => !SELF_SERVICE_PERMISSIONS.includes(key)),
  [Role.TEACHER]: [
    'manage_grades',
    'manage_attendance',
    'manage_assignments',
    'manage_exams',
    'manage_messages',
    'view_reports',
  ],
  // A member of staff does everything a teacher does, and two things a teacher does
  // not: they open any class's shelf of the lesson repository, and they are who
  // excuses an absence («موجه‌سازی»), which the API refuses to a teacher.
  [Role.STAFF]: [
    'manage_grades',
    'manage_attendance',
    'manage_assignments',
    'manage_exams',
    'manage_messages',
    'view_reports',
  ],
  [Role.STUDENT]: ['manage_messages', 'view_own_academic'],
  [Role.PARENT]: ['manage_messages', 'view_child_academic'],
};

/**
 * Idempotent: every row is an upsert, so running this on each deploy is a no-op once
 * the catalogue is settled. A permission **removed** from the list above is left in
 * place rather than deleted — revoking access is a decision someone should make
 * deliberately, not a side effect of editing an array.
 */
export async function syncPermissions(
  tx: Pick<PrismaClient, 'permission' | 'rolePermission'>,
): Promise<{ permissions: number; grants: number }> {
  for (const [key, label] of permissionDefinitions) {
    await tx.permission.upsert({ where: { key }, update: { label }, create: { key, label } });
  }

  let grants = 0;
  for (const [role, keys] of Object.entries(rolePermissions) as [Role, readonly string[]][]) {
    for (const permissionKey of keys) {
      await tx.rolePermission.upsert({
        where: { role_permissionKey: { role, permissionKey } },
        update: {},
        create: { role, permissionKey },
      });
      grants += 1;
    }
  }
  return { permissions: permissionDefinitions.length, grants };
}
