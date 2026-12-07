import {
  ChangeDetectionStrategy,
  Component,
  inject,
  type OnInit,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '@schoolium/data-access';
import { AppButton } from '@schoolium/ui';

/**
 * One-click demo entry (linked from the public landing): signs in as the fixed
 * read-only demo user without credentials, then opens the admin panel.
 */
@Component({
  selector: 'dash-demo',
  standalone: true,
  imports: [AppButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="flex min-h-screen items-center justify-center p-6">
      <div class="flex w-full max-w-sm flex-col items-center gap-4">
        <img src="/logo.svg?v=3" alt="اسکولیوم" class="h-8 w-auto" />
        <div
          class="flex w-full flex-col items-center gap-4 rounded-xl border border-border bg-card p-6 text-center shadow-sm"
        >
          @if (error()) {
            <h1 class="text-xl font-bold">ورود به دمو ناموفق بود</h1>
            <p class="text-sm text-muted-foreground">{{ error() }}</p>
            <app-button (click)="enter()">تلاش دوباره</app-button>
          } @else {
            <h1 class="text-xl font-bold">در حال ورود به دمو…</h1>
            <p class="text-sm text-muted-foreground">
              پنل مدیریت مدرسهٔ نمونه — فقط مشاهده، بدون نیاز به رمز.
            </p>
          }
        </div>
      </div>
    </main>
  `,
})
export class DemoComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.enter();
  }

  enter(): void {
    this.error.set(null);
    this.auth.demo().subscribe({
      next: () => this.router.navigate(['/classes']),
      error: (e) =>
        this.error.set(e?.error?.message ?? 'اتصال به سرور ممکن نیست.'),
    });
  }
}
