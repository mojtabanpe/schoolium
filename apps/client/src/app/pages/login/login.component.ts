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
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, AppButton, AppInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="flex min-h-[60vh] items-center justify-center p-6">
      <form class="flex w-full max-w-sm flex-col gap-4" (ngSubmit)="submit()">
        <h1 class="text-2xl font-bold">ورود</h1>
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
      </form>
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
        next: () => this.router.navigate(['/schools']),
        error: (e) => {
          this.loading.set(false);
          this.error.set(e?.error?.message ?? 'ورود ناموفق بود');
        },
      });
  }
}
