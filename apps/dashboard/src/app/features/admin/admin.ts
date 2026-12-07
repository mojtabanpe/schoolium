import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import type { Profile } from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { SetPasswordDialog } from '../../shared/components/set-password-dialog/set-password-dialog';

const ROLE_LABELS: Record<string, string> = { teacher: 'معلم', staff: 'کادر مدرسه', student: 'دانش‌آموز', parent: 'ولی' };

/**
 * Everything an admin can be granted — the catalogue in `apps/api/prisma/permissions.ts`
 * minus the two self-service ones families hold. An admin's ticks here are the whole of
 * their access (see `AuthService.getPermissions`), so a permission missing from this
 * list is one no limited admin can ever be given.
 */
const ALL_PERMISSIONS = [
  { key: 'manage_students', label: 'مدیریت دانش‌آموزان' },
  { key: 'manage_teachers', label: 'مدیریت معلمان' },
  { key: 'manage_classes', label: 'مدیریت کلاس‌ها' },
  { key: 'manage_grades', label: 'مدیریت نمرات' },
  { key: 'manage_attendance', label: 'مدیریت حضور و غیاب' },
  { key: 'manage_assignments', label: 'مدیریت تکالیف' },
  { key: 'manage_exams', label: 'مدیریت آزمون‌ها' },
  { key: 'manage_materials', label: 'مدیریت مخزن درسی' },
  { key: 'manage_announcements', label: 'مدیریت اعلانات' },
  { key: 'manage_messages', label: 'مدیریت پیام‌ها' },
  { key: 'manage_finance', label: 'مدیریت مالی' },
  { key: 'manage_welfare', label: 'مدیریت رفاهی و فوق‌برنامه' },
  { key: 'manage_counseling', label: 'مدیریت مشاوره' },
  { key: 'manage_suggestions', label: 'مدیریت پیشنهادات' },
  { key: 'view_reports', label: 'مشاهده گزارش‌ها' },
];

@Component({
  selector: 'gam-admin',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows, SetPasswordDialog],
  templateUrl: './admin.html',
})
export class Admin implements OnInit {
  private readonly database = inject(DatabaseService);
  protected readonly loading = signal(true);
  protected readonly admins = signal<Profile[]>([]);
  protected readonly permissionsMap = signal<Map<string, string[]>>(new Map());
  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected mForm = { full_name: '', username: '', password: '', permissions: [] as string[] };
  protected readonly allPermissions = ALL_PERMISSIONS;

  /* ── Passwords of teachers, students and parents ─────────────────────────────
   * Parents have no screen of their own, so this is where a super admin finds any
   * of the three. Admin passwords are not reset from here; the API refuses them. */
  protected readonly people = signal<Profile[]>([]);
  protected readonly passwordFor = signal<Profile | null>(null);
  protected peopleSearch = '';
  protected readonly roleLabels = ROLE_LABELS;

  protected peopleMatches(): Profile[] {
    const term = this.peopleSearch.trim().toLowerCase();
    if (!term) return [];
    return this.people()
      .filter((p) => p.full_name.toLowerCase().includes(term) || (p.username ?? '').toLowerCase().includes(term))
      .slice(0, 20);
  }

  private async loadPeople() {
    const { data } = await this.database.client
      .from('profiles')
      .select('*')
      .in('role', ['teacher', 'staff', 'student', 'parent'])
      .order('full_name');
    this.people.set((data ?? []) as Profile[]);
  }

  async ngOnInit() { await Promise.all([this.load(), this.loadPeople()]); }

  private async load() {
    this.loading.set(true);
    const { data: adminData } = await this.database.client.from('profiles').select('*').eq('role', 'admin').order('full_name');
    this.admins.set((adminData ?? []) as Profile[]);

    // Load permissions for each admin
    const ids = (adminData ?? []).map((a: { id: string }) => a.id);
    if (ids.length > 0) {
      const { data: permData } = await this.database.client.from('admin_permissions').select('*').in('user_id', ids);
      const map = new Map<string, string[]>();
      for (const p of (permData ?? []) as { user_id: string; permission: string }[]) {
        if (!map.has(p.user_id)) map.set(p.user_id, []);
        map.get(p.user_id)!.push(p.permission);
      }
      this.permissionsMap.set(map);
    }
    this.loading.set(false);
  }

  protected getPermissions(userId: string): string[] {
    return this.permissionsMap().get(userId) ?? [];
  }

  protected permLabel(key: string): string {
    return ALL_PERMISSIONS.find(p => p.key === key)?.label ?? key;
  }

  protected togglePerm(key: string) {
    const perms = [...this.mForm.permissions];
    const idx = perms.indexOf(key);
    if (idx >= 0) perms.splice(idx, 1);
    else perms.push(key);
    this.mForm.permissions = perms;
  }

  protected openModal() {
    this.editingId.set(null);
    this.mForm = { full_name: '', username: '', password: '', permissions: [] };
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected editAdmin(a: Profile) {
    this.editingId.set(a.id);
    this.mForm = { full_name: a.full_name, username: a.username ?? '', password: '', permissions: [...(this.permissionsMap().get(a.id) ?? [])] };
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected closeModal() { this.showModal.set(false); }

  protected async save() {
    this.saving.set(true); this.modalError.set(null);
    try {
      let userId = this.editingId();
      if (!userId) {
        const email = `${this.mForm.username}@school.internal`;
        const { data, error } = await this.database.client.auth.signUp({ email, password: this.mForm.password, options: { data: { full_name: this.mForm.full_name, role: 'admin' } } });
        if (error) throw error;
        userId = data.user?.id ?? null;
        if (userId) await this.database.client.from('profiles').update({ username: this.mForm.username }).eq('id', userId);
      } else {
        const { error } = await this.database.client.from('profiles').update({ full_name: this.mForm.full_name, username: this.mForm.username }).eq('id', userId);
        if (error) throw error;
      }

      if (userId) {
        // Replace permissions
        await this.database.client.from('admin_permissions').delete().eq('user_id', userId);
        if (this.mForm.permissions.length > 0) {
          const rows = this.mForm.permissions.map(p => ({ user_id: userId, permission: p }));
          await this.database.client.from('admin_permissions').insert(rows);
        }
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
