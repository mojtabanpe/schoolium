import { Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { HlmLabel } from '@schoolium/label';
import { PeopleApi } from '../../people-api';

/**
 * A super admin setting a new password for a teacher, student or parent who has lost
 * theirs. Shared by «دانش‌آموزان», «معلمان» and «مدیریت دسترسی‌ها», so the rules
 * (length, matching confirmation) are written once.
 */
@Component({
  selector: 'gam-set-password-dialog',
  imports: [FormsModule, HlmButton, HlmInput, HlmLabel],
  templateUrl: './set-password-dialog.html',
})
export class SetPasswordDialog {
  private readonly people = inject(PeopleApi);

  readonly user = input.required<{ id: string; full_name: string }>();
  readonly closed = output<void>();

  protected password = '';
  protected confirm = '';
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly done = signal(false);

  protected async save() {
    this.error.set(null);
    if (this.password.length < 8) return this.error.set('رمز جدید باید حداقل ۸ نویسه باشد');
    if (this.password !== this.confirm) return this.error.set('تکرار رمز با رمز جدید یکی نیست');
    this.busy.set(true);
    try {
      await this.people.setPassword(this.user().id, this.password);
      this.done.set(true);
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'تغییر رمز ناموفق بود');
    } finally {
      this.busy.set(false);
    }
  }
}
