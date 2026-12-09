import { canOpenPath, defaultHomePath, navItemsFor } from './navigation';

const everything = () => true;
const nothing = () => false;

describe('navigation', () => {
  // The bug P9-3 fixes. A student's profile read is refused by the data gateway, so
  // their role arrived as null — and "not one of the roles I know" used to mean
  // "super admin", which handed them every screen in the panel.
  it('gives an account with no known role nothing but its own pages', () => {
    expect(navItemsFor(null, everything).map((item) => item.path)).toEqual([
      '/dashboard',
      '/profile',
    ]);
    expect(canOpenPath(null, everything, '/admin')).toBe(false);
    expect(canOpenPath(null, everything, '/dashboard')).toBe(true);
  });

  it('refuses a student the administration and website screens, by URL as well', () => {
    expect(canOpenPath('student', everything, '/admin')).toBe(false);
    expect(canOpenPath('student', everything, '/site-articles')).toBe(false);
    expect(canOpenPath('student', everything, '/students')).toBe(false);
    expect(canOpenPath('student', everything, '/materials')).toBe(true);
    expect(canOpenPath('student', everything, '/profile')).toBe(true);
  });

  it('holds an admin to their granted permissions, and out of the vendor ledger', () => {
    expect(canOpenPath('admin', nothing, '/students')).toBe(false);
    expect(canOpenPath('admin', everything, '/students')).toBe(true);
    // Both are super-admin territory whatever an admin has been granted.
    expect(canOpenPath('admin', everything, '/billing')).toBe(false);
    expect(canOpenPath('admin', everything, '/admin')).toBe(false);
    // The primary pages are everyone's, permissions or not.
    expect(canOpenPath('admin', nothing, '/dashboard')).toBe(true);
    expect(canOpenPath('admin', nothing, '/profile')).toBe(true);
  });

  it('treats a child segment as its parent destination', () => {
    expect(
      canOpenPath('student', everything, '/student-file/abc?tab=health'),
    ).toBe(true);
    expect(canOpenPath('student', everything, '/site-settings/anything')).toBe(
      false,
    );
  });

  it('refuses a path that is not a destination at all', () => {
    expect(canOpenPath('super_admin', everything, '/nowhere')).toBe(false);
  });

  it('gives a super admin everything including /platform', () => {
    for (const path of [
      '/platform',
      '/admin',
      '/billing',
      '/requests',
      '/site-occasions',
      '/subjects',
      '/materials',
    ]) {
      expect(canOpenPath('super_admin', nothing, path)).toBe(true);
    }
    expect(canOpenPath('admin', everything, '/platform')).toBe(false);
    expect(canOpenPath('teacher', everything, '/platform')).toBe(false);
    expect(canOpenPath('student', everything, '/platform')).toBe(false);
    expect(canOpenPath('parent', everything, '/platform')).toBe(false);
    expect(canOpenPath(null, everything, '/platform')).toBe(false);
  });

  it('sends super_admin to /platform by default and other roles to /dashboard', () => {
    expect(defaultHomePath('super_admin')).toBe('/platform');
    expect(defaultHomePath('admin')).toBe('/dashboard');
    expect(defaultHomePath('teacher')).toBe('/dashboard');
    expect(defaultHomePath('student')).toBe('/dashboard');
    expect(defaultHomePath(null)).toBe('/dashboard');
  });
});
