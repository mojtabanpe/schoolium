import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { AuthService } from '@schoolium/data-access';
import type { Role } from '@schoolium/shared/types';
import { AppButton, AppIcon } from '@schoolium/ui';

interface NavItem {
  to: string;
  label: string;
  icon: string;
  exact?: boolean;
}

const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: 'مدیر ارشد',
  ADMIN: 'مدیر',
  TEACHER: 'معلم',
  STUDENT: 'دانش‌آموز',
  PARENT: 'ولی',
};

@Component({
  selector: 'dash-shell',
  standalone: true,
  imports: [
    NgTemplateOutlet,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    AppButton,
    AppIcon,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex min-h-screen flex-col lg:flex-row">
      <!-- Mobile top bar (the sidebar is hidden below lg). -->
      <header
        class="sticky top-0 z-30 flex items-center justify-between border-b bg-card/95 px-4 py-2.5 backdrop-blur lg:hidden"
      >
        <div class="flex items-center gap-2">
          <img src="/favicon.svg" alt="" class="h-7 w-7 rounded-md" />
          <span class="font-bold">اسکولیوم</span>
          @if (isDemo()) {
            <span
              class="rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground"
              >دمو</span
            >
          }
        </div>
        <app-button variant="ghost" size="icon" (click)="menuOpen.set(true)">
          <app-icon name="lucideMenu" size="20" />
          <span class="sr-only">باز کردن منو</span>
        </app-button>
      </header>

      <!-- Desktop sidebar. -->
      <aside class="hidden w-64 flex-col gap-1 border-e bg-sidebar p-4 lg:flex">
        <ng-container [ngTemplateOutlet]="sidebar" />
      </aside>

      <!-- Mobile drawer: same sidebar content, closes on backdrop/X/link. -->
      @if (menuOpen()) {
        <div
          class="fixed inset-0 z-40 bg-black/40 lg:hidden"
          (click)="menuOpen.set(false)"
          aria-hidden="true"
        ></div>
        <aside
          class="fixed inset-y-0 start-0 z-50 flex w-72 flex-col gap-1 bg-card p-4 shadow-xl lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="منوی پنل"
        >
          <div class="mb-2 flex justify-end">
            <app-button
              variant="ghost"
              size="icon"
              (click)="menuOpen.set(false)"
            >
              <app-icon name="lucideX" size="20" />
              <span class="sr-only">بستن منو</span>
            </app-button>
          </div>
          <ng-container [ngTemplateOutlet]="sidebar" />
        </aside>
      }

      <main class="flex-1 overflow-x-auto">
        @if (isDemo()) {
          <div
            class="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 lg:px-6"
          >
            <app-icon name="lucideLock" size="16" class="shrink-0" />
            <p>
              <strong>حالت دمو — فقط مشاهده.</strong>
              داده‌های مدرسهٔ نمونهٔ پیش‌فرض؛ امکان ایجاد، ویرایش یا حذف وجود
              ندارد.
            </p>
          </div>
        }
        <router-outlet />
      </main>
    </div>

    <ng-template #sidebar>
      <div class="mb-4 flex flex-col gap-1 px-2">
        <div class="flex items-center gap-2">
          <img src="/favicon.svg" alt="" class="h-7 w-7 rounded-md" />
          <h2 class="font-bold">اسکولیوم</h2>
        </div>
        @if (user()) {
          <p class="text-xs text-muted-foreground">
            {{ user()!.displayName }} · {{ roleLabel() }}
          </p>
        }
      </div>

      @for (link of links(); track link.to) {
        <a
          [routerLink]="link.to"
          routerLinkActive="bg-accent text-accent-foreground font-medium border-s-2 border-primary"
          [routerLinkActiveOptions]="{ exact: link.exact ?? false }"
          (click)="menuOpen.set(false)"
          class="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors duration-150 hover:bg-accent/60"
        >
          <app-icon [name]="link.icon" size="18" class="shrink-0" />
          {{ link.label }}
        </a>
      }

      <div class="mt-auto pt-4 [&_button]:w-full">
        <app-button variant="outline" (click)="logout()">خروج</app-button>
      </div>
    </ng-template>
  `,
})
export class ShellComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly user = this.auth.user;
  readonly isDemo = this.auth.isDemo;
  readonly menuOpen = signal(false);
  readonly roleLabel = computed(() => {
    const role = this.user()?.role;
    return role ? ROLE_LABELS[role] : '';
  });

  /** Site requests are platform-operator data: only SUPER_ADMIN sees the area. */
  readonly links = computed<NavItem[]>(() => {
    const all: NavItem[] = [
      { to: '/classes', label: 'کلاس‌ها', icon: 'lucideSchool' },
      { to: '/students', label: 'دانش‌آموزان', icon: 'lucideUsers' },
      { to: '/teachers', label: 'معلمان', icon: 'lucideGraduationCap' },
      { to: '/grades', label: 'نمرات', icon: 'lucideClipboardList' },
      { to: '/requests', label: 'درخواست‌ها', icon: 'lucideFileText' },
    ];
    return this.user()?.role === 'SUPER_ADMIN'
      ? all
      : all.filter((l) => l.to !== '/requests');
  });

  logout(): void {
    this.auth.logout();
    this.router.navigate(['/login']);
  }
}
