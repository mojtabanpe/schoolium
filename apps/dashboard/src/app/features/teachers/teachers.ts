import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import type { Profile } from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { PeopleApi } from '../../shared/people-api';
import { AuthService } from '../../core/services/auth';
import { SetPasswordDialog } from '../../shared/components/set-password-dialog/set-password-dialog';

@Component({
  selector: 'gam-teachers',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows, SetPasswordDialog],
  templateUrl: './teachers.html',
})
export class Teachers implements OnInit {
  private readonly database = inject(DatabaseService);
  private readonly people = inject(PeopleApi);
  protected readonly auth = inject(AuthService);
  /** The person whose password the super admin is setting, if the dialog is open. */
  protected readonly passwordFor = signal<Profile | null>(null);
  protected readonly loading = signal(true);
  protected readonly teachers = signal<Profile[]>([]);
  protected readonly filtered = signal<Profile[]>([]);
  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  /** P9-7. As on «دانش‌آموزان»: a real delete, confirmed by name. */
  protected readonly deleting = signal<Profile | null>(null);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly deletingBusy = signal(false);
  protected readonly avatarBusy = signal<string | null>(null);
  protected readonly rowError = signal<string | null>(null);

  protected searchTerm = '';
  protected form = { full_name: '', username: '', phone: '', password: '' };

  async ngOnInit() { await this.load(); }

  private async load() {
    this.loading.set(true);
    const { data } = await this.database.client.from('profiles').select('*').eq('role', 'teacher').order('full_name');
    this.teachers.set((data ?? []) as Profile[]);
    this.filtered.set(this.teachers());
    this.loading.set(false);
  }

  protected filterTeachers() {
    const t = this.searchTerm.toLowerCase();
    this.filtered.set(this.teachers().filter(s => s.full_name.toLowerCase().includes(t) || (s.username ?? '').toLowerCase().includes(t)));
  }

  protected openModal() { this.editingId.set(null); this.form = { full_name: '', username: '', phone: '', password: '' }; this.modalError.set(null); this.showModal.set(true); }
  protected editTeacher(t: Profile) { this.editingId.set(t.id); this.form = { full_name: t.full_name, username: t.username ?? '', phone: t.phone ?? '', password: '' }; this.modalError.set(null); this.showModal.set(true); }
  protected closeModal() { this.showModal.set(false); }

  protected async toggleActive(t: Profile) {
    await this.database.client.from('profiles').update({ is_active: !t.is_active }).eq('id', t.id);
    await this.load();
  }

  protected confirmDelete(teacher: Profile) {
    this.deleteError.set(null);
    this.deleting.set(teacher);
  }

  protected async doDelete() {
    const teacher = this.deleting();
    if (!teacher) return;
    this.deletingBusy.set(true);
    this.deleteError.set(null);
    try {
      await this.people.deleteUser(teacher.id);
      this.deleting.set(null);
      await this.load();
    } catch (e: unknown) {
      this.deleteError.set(e instanceof Error ? e.message : 'حذف ناموفق بود');
    } finally {
      this.deletingBusy.set(false);
    }
  }

  protected async onAvatarPicked(teacher: Profile, event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.avatarBusy.set(teacher.id);
    this.rowError.set(null);
    try {
      await this.people.setAvatar(teacher.id, file);
      await this.load();
    } catch (e: unknown) {
      this.rowError.set(e instanceof Error ? e.message : 'بارگذاری تصویر ناموفق بود');
    } finally {
      this.avatarBusy.set(null);
      input.value = '';
    }
  }

  protected async saveTeacher() {
    this.saving.set(true); this.modalError.set(null);
    try {
      const id = this.editingId();
      if (id) {
        const { error } = await this.database.client.from('profiles').update({ full_name: this.form.full_name, username: this.form.username, phone: this.form.phone }).eq('id', id);
        if (error) throw new Error(error.message);
      } else {
        if (this.form.password.length < 8) throw new Error('رمز عبور باید حداقل ۸ نویسه داشته باشد');
        const email = `${this.form.username}@school.internal`;
        const { data, error } = await this.database.client.auth.signUp({ email, password: this.form.password, options: { data: { full_name: this.form.full_name, role: 'teacher' } } });
        if (error) throw new Error(error.message);
        if (!data.user) throw new Error('حساب کاربری ساخته نشد؛ دوباره تلاش کنید');
        this.editingId.set(data.user.id);
        const { error: profileError } = await this.database.client.from('profiles').update({ username: this.form.username, phone: this.form.phone }).eq('id', data.user.id);
        if (profileError) throw new Error(profileError.message);
      }
      this.showModal.set(false);
      await this.load();
    } catch (e: unknown) {
      this.modalError.set(e instanceof Error ? e.message : 'خطا');
    } finally {
      this.saving.set(false);
    }
  }
}
