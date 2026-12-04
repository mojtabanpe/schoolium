import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
} from '@angular/core';
import {
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { AuthService } from '@schoolium/data-access';
import type { Role } from '@schoolium/shared/types';
import { AppButton } from '@schoolium/ui';

interface NavItem {
  to: string;
  label: string;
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
  imports: [RouterLink, RouterLinkActive, RouterOutlet, AppButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex min-h-screen">
      <aside class="flex w-64 flex-col gap-1 border-s bg-card p-4">
        <div class="mb-4 flex flex-col gap-0.5 px-2">
          <h2 class="font-bold">پنل مدرسه</h2>
          @if (user()) {
            <p class="text-xs text-muted-foreground">
              {{ user()!.displayName }} · {{ roleLabel() }}
            </p>
          }
        </div>

        @for (link of links(); track link.to) {
          <a
            [routerLink]="link.to"
            routerLinkActive="bg-accent text-accent-foreground"
            [routerLinkActiveOptions]="{ exact: link.exact ?? false }"
            class="rounded-md px-3 py-2 text-sm hover:bg-accent"
          >
            {{ link.label }}
          </a>
        }

        <div class="mt-auto">
          <app-button variant="outline" (click)="logout()">خروج</app-button>
        </div>
      </aside>

      <main class="flex-1 overflow-x-auto">
        @if (isDemo()) {
          <div
            class="border-b border-amber-200 bg-amber-50 px-6 py-3 text-sm text-amber-900"
          >
            <strong>حالت دمو — فقط مشاهده.</strong>
            داده‌های مدرسهٔ نمونهٔ پیش‌فرض؛ امکان ایجاد، ویرایش یا حذف وجود ندارد.
          </div>
        }
        <router-outlet />
      </main>
    </div>
  `,
})
export class ShellComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly user = this.auth.user;
  readonly isDemo = this.auth.isDemo;
  readonly roleLabel = computed(() => {
    const role = this.user()?.role;
    return role ? ROLE_LABELS[role] : '';
  });

  /** Site requests are platform-operator data: only SUPER_ADMIN sees the area. */
  readonly links = computed<NavItem[]>(() => {
    const all: NavItem[] = [
      { to: '/classes', label: 'کلاس‌ها' },
      { to: '/students', label: 'دانش‌آموزان' },
      { to: '/teachers', label: 'معلمان' },
      { to: '/grades', label: 'نمرات' },
      { to: '/requests', label: 'درخواست‌ها' },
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
