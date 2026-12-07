import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { HlmLabel } from '@schoolium/label';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';

interface MeResponse {
  id: string;
  username: string | null;
  full_name: string;
  phone: string | null;
  avatar_url: string | null;
  role: string;
  created_at: string;
  last_login_at: string | null;
}

const jalaliDate = new Intl.DateTimeFormat('fa-IR', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

const ROLE_LABELS: Record<string, string> = {
  super_admin: 'مدیر ارشد',
  admin: 'مدیر',
  teacher: 'معلم',
  staff: 'کادر مدرسه',
  student: 'دانش‌آموز',
  parent: 'والدین',
};

/**
 * P9-4. «پروفایل من» — the account as its owner sees it.
 *
 * Read-only apart from the password, deliberately: a student's name, photo and phone
 * number are the school's record of them, and the school office corrects those on the
 * «دانش‌آموزان» screen. What the student owns is their password.
 *
 * The identity comes from `GET /users/me`, not from the `profiles` table: students and
 * parents cannot read that table through the data gateway, which is exactly why this
 * screen could not have existed before.
 */
@Component({
  selector: 'gam-profile',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel],
  templateUrl: './profile.html',
})
export class ProfilePage implements OnInit {
  private readonly database = inject(DatabaseService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly loading = signal(true);
  protected readonly me = signal<MeResponse | null>(null);
  protected readonly loadError = signal<string | null>(null);

  protected readonly saving = signal(false);
  protected readonly passwordError = signal<string | null>(null);
  protected readonly passwordDone = signal(false);
  protected form = { currentPassword: '', newPassword: '', repeatPassword: '' };

  protected readonly roleLabel = computed(() => {
    const role = this.me()?.role ?? '';
    return ROLE_LABELS[role] ?? role;
  });

  protected readonly initials = computed(() =>
    (this.me()?.full_name ?? '؟').trim().charAt(0),
  );

  async ngOnInit() {
    const { data, error } = await this.database.client.request<MeResponse>('/users/me');
    if (error || !data) this.loadError.set(error?.message ?? 'دریافت اطلاعات حساب ناموفق بود');
    else this.me.set(data);
    this.loading.set(false);
  }

  protected faDate(iso: string | null): string {
    if (!iso) return '—';
    const date = new Date(iso);
    return isNaN(date.getTime()) ? '—' : jalaliDate.format(date);
  }

  /**
   * On success every session of this account is gone — the API bumps the token version
   * — so there is nothing to stay signed in with. The screen says so and returns to
   * the login form rather than leaving a dead session to fail on the next request.
   */
  protected async changePassword() {
    this.passwordError.set(null);
    if (this.form.newPassword !== this.form.repeatPassword) {
      this.passwordError.set('رمز جدید و تکرار آن یکی نیستند');
      return;
    }
    if (this.form.newPassword.length < 8) {
      this.passwordError.set('رمز جدید باید حداقل ۸ نویسه باشد');
      return;
    }

    this.saving.set(true);
    try {
      const { error } = await this.database.client.request('/users/me/password', {
        currentPassword: this.form.currentPassword,
        newPassword: this.form.newPassword,
      });
      if (error) {
        this.passwordError.set(error.message);
        return;
      }
      this.passwordDone.set(true);
      this.form = { currentPassword: '', newPassword: '', repeatPassword: '' };
      await this.auth.signOut();
      setTimeout(() => void this.router.navigate(['/login']), 1500);
    } finally {
      this.saving.set(false);
    }
  }
}
