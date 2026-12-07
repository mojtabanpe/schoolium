import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import type { Class, Profile } from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { PeopleApi } from '../../shared/people-api';
import { AuthService } from '../../core/services/auth';
import { SetPasswordDialog } from '../../shared/components/set-password-dialog/set-password-dialog';

@Component({
  selector: 'gam-students',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows, SetPasswordDialog],
  templateUrl: './students.html',
})
export class Students implements OnInit {
  private readonly database = inject(DatabaseService);
  private readonly people = inject(PeopleApi);
  protected readonly auth = inject(AuthService);
  /** The person whose password the super admin is setting, if the dialog is open. */
  protected readonly passwordFor = signal<Profile | null>(null);

  protected readonly loading = signal(true);
  protected readonly students = signal<Profile[]>([]);
  protected readonly filtered = signal<Profile[]>([]);
  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  /** P9-7. Deleting is destructive and irreversible, so it asks first, by name. */
  protected readonly deleting = signal<Profile | null>(null);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly deletingBusy = signal(false);
  protected readonly avatarBusy = signal<string | null>(null);
  /** Errors from the row actions; the modal has its own. */
  protected readonly rowError = signal<string | null>(null);

  /** Classes a student can be placed in. */
  protected readonly classes = signal<Class[]>([]);

  protected searchTerm = '';
  protected form = { full_name: '', username: '', phone: '', password: '', class_id: '' };

  async ngOnInit() {
    await Promise.all([this.loadStudents(), this.loadClasses()]);
  }

  private async loadClasses() {
    const { data } = await this.database.client.from('classes').select('*').order('name');
    this.classes.set((data ?? []) as Class[]);
  }

  protected className(classId: string | null): string {
    return (classId && this.classes().find((c) => c.id === classId)?.name) || '—';
  }

  private async loadStudents() {
    this.loading.set(true);
    const { data } = await this.database.client
      .from('profiles')
      .select('*')
      .eq('role', 'student')
      .order('full_name');
    this.students.set((data ?? []) as Profile[]);
    this.filtered.set(this.students());
    this.loading.set(false);
  }

  protected filterStudents() {
    const term = this.searchTerm.toLowerCase();
    this.filtered.set(
      this.students().filter(s =>
        s.full_name.toLowerCase().includes(term) ||
        (s.username ?? '').toLowerCase().includes(term)
      )
    );
  }

  protected openModal() {
    this.editingId.set(null);
    this.form = { full_name: '', username: '', phone: '', password: '', class_id: '' };
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected editStudent(s: Profile) {
    this.editingId.set(s.id);
    this.form = {
      full_name: s.full_name,
      username: s.username ?? '',
      phone: s.phone ?? '',
      password: '',
      class_id: s.class_id ?? '',
    };
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected closeModal() {
    this.showModal.set(false);
  }

  protected async toggleActive(s: Profile) {
    await this.database.client
      .from('profiles')
      .update({ is_active: !s.is_active })
      .eq('id', s.id);
    await this.loadStudents();
  }

  protected confirmDelete(student: Profile) {
    this.deleteError.set(null);
    this.deleting.set(student);
  }

  protected async doDelete() {
    const student = this.deleting();
    if (!student) return;
    this.deletingBusy.set(true);
    this.deleteError.set(null);
    try {
      await this.people.deleteUser(student.id);
      this.deleting.set(null);
      await this.loadStudents();
    } catch (e: unknown) {
      this.deleteError.set(e instanceof Error ? e.message : 'حذف ناموفق بود');
    } finally {
      this.deletingBusy.set(false);
    }
  }

  /** P9-4. The student's photo, set by the office — they can only read it. */
  protected async onAvatarPicked(student: Profile, event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.avatarBusy.set(student.id);
    this.rowError.set(null);
    try {
      await this.people.setAvatar(student.id, file);
      await this.loadStudents();
    } catch (e: unknown) {
      this.rowError.set(e instanceof Error ? e.message : 'بارگذاری تصویر ناموفق بود');
    } finally {
      this.avatarBusy.set(null);
      input.value = '';
    }
  }

  protected async saveStudent() {
    this.saving.set(true);
    this.modalError.set(null);
    try {
      const id = this.editingId();
      if (id) {
        const { error } = await this.database.client
          .from('profiles')
          .update({
            full_name: this.form.full_name,
            username: this.form.username,
            phone: this.form.phone,
            class_id: this.form.class_id || null,
          })
          .eq('id', id);
        if (error) throw new Error(error.message);
      } else {
        if (this.form.password.length < 8) throw new Error('رمز عبور باید حداقل ۸ نویسه داشته باشد');
        const email = `${this.form.username}@school.internal`;
        const { data, error } = await this.database.client.auth.signUp({
          email,
          password: this.form.password,
          options: { data: { full_name: this.form.full_name, role: 'student' } },
        });
        if (error) throw new Error(error.message);
        if (!data.user) throw new Error('حساب کاربری ساخته نشد؛ دوباره تلاش کنید');
        this.editingId.set(data.user.id);
        const { error: profileError } = await this.database.client
          .from('profiles')
          .update({ username: this.form.username, phone: this.form.phone, class_id: this.form.class_id || null })
          .eq('id', data.user.id);
        if (profileError) throw new Error(profileError.message);
      }
      this.showModal.set(false);
      await this.loadStudents();
    } catch (e: unknown) {
      this.modalError.set(e instanceof Error ? e.message : 'خطا در ذخیره');
    } finally {
      this.saving.set(false);
    }
  }
}
