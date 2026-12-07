import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { UserRole } from '@schoolium/models';
import { AuthService } from '../../../core/services/auth';
import { ALL_NAV_ITEMS, Sidebar } from './sidebar';

function configure(role: UserRole | null, hasPermission = () => true) {
  return TestBed.configureTestingModule({
    imports: [Sidebar],
    providers: [
      provideRouter([]),
      {
        provide: AuthService,
        useValue: {
          role: signal(role),
          hasPermission,
          displayName: signal('مدیر سامانه'),
          avatarUrl: signal(null),
        },
      },
    ],
  }).compileComponents();
}

function renderedPaths(): string[] {
  const fixture = TestBed.createComponent(Sidebar);
  fixture.detectChanges();
  return Array.from(
    fixture.nativeElement.querySelectorAll('nav a'),
    (link: Element) => link.getAttribute('href') ?? '',
  );
}

describe('Sidebar', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('groups the expanded navigation into clear sections', async () => {
    await configure('super_admin');
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();

    const summaries = Array.from(
      fixture.nativeElement.querySelectorAll('summary .flex-1'),
      (element: Element) => element.textContent?.trim(),
    );

    expect(summaries).toEqual([
      'مدرسه',
      'آموزش',
      'ارتباطات',
      'پذیرش و همکاری',
      'محتوای وب‌سایت',
      'مدیریت سیستم',
    ]);
  });

  it('always shows an icon and text for every destination', async () => {
    await configure('super_admin');
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();

    const links = fixture.nativeElement.querySelectorAll('nav a');
    expect(links.length).toBe(ALL_NAV_ITEMS.length);
    const visibleLabels = Array.from(
      links,
      (link: Element) => link.querySelectorAll('span')[1]?.textContent?.trim(),
    );
    expect(visibleLabels.sort()).toEqual(ALL_NAV_ITEMS.map((item) => item.label).sort());
    for (const link of Array.from(links)) {
      expect((link as HTMLElement).querySelector('[aria-hidden="true"]')).not.toBeNull();
    }
  });

  // P9-3. The reported bug: students were shown the administrator menu, because the
  // role came back null (their profile read is refused) and the fallback assumed
  // "not a known role" meant super admin.
  it('shows an account whose role is not known yet nothing but its own pages', async () => {
    await configure(null);
    expect(renderedPaths()).toEqual(['/dashboard', '/profile']);
  });

  it('keeps the website and system sections away from a student', async () => {
    await configure('student', () => true);
    const paths = renderedPaths();
    expect(paths).not.toContain('/admin');
    expect(paths).not.toContain('/site-articles');
    expect(paths).not.toContain('/billing');
    expect(paths).toContain('/materials');
    expect(paths).toContain('/profile');
  });

  it('never offers an admin the vendor ledger or the permission screen', async () => {
    await configure('admin', () => true);
    const paths = renderedPaths();
    expect(paths).not.toContain('/billing');
    expect(paths).not.toContain('/admin');
    expect(paths).toContain('/students');
  });
});
