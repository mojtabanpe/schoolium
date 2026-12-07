import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '@schoolium/data-access';
import { AppButton, AppInput } from '@schoolium/ui';

@Component({
  selector: 'dash-login',
  standalone: true,
  imports: [FormsModule, AppButton, AppInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="flex min-h-screen items-center justify-center p-6">
      <div class="flex w-full max-w-sm flex-col items-center gap-4">
        <img src="/logo.svg?v=3" alt="اسکولیوم" class="h-8 w-auto" />
        <div class="flex flex-col items-center gap-1 text-center">
          <h1 class="text-xl font-bold">ورود به پنل</h1>
          <p class="text-sm text-muted-foreground">
            با نام‌کاربری یا ایمیل وارد شوید.
          </p>
        </div>
        <form
          class="flex w-full flex-col gap-4 rounded-xl border border-border bg-card p-6 shadow-sm [&_button]:w-full"
          (ngSubmit)="submit()"
        >
          <app-input
            label="نام‌کاربری یا ایمیل"
            id="identifier"
            [(value)]="identifier"
          />
          <app-input
            label="رمز عبور"
            id="password"
            type="password"
            [(value)]="password"
          />
          @if (error()) {
            <p class="text-sm text-destructive">{{ error() }}</p>
          }
          <app-button type="submit" [disabled]="loading()">
            {{ loading() ? 'در حال ورود…' : 'ورود' }}
          </app-button>
          <app-button variant="outline" (click)="enterDemo()">
            ورود یک‌کلیکی به دمو (فقط مشاهده)
          </app-button>
        </form>
      </div>
    </main>
  `,
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  identifier = '';
  password = '';
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  submit(): void {
    this.loading.set(true);
    this.error.set(null);
    this.auth
      .login({ identifier: this.identifier, password: this.password })
      .subscribe({
        next: () => this.router.navigate(['/classes']),
        error: (e) => {
          this.loading.set(false);
          this.error.set(e?.error?.message ?? 'ورود ناموفق بود');
        },
      });
  }

  enterDemo(): void {
    this.router.navigate(['/demo']);
  }
}
