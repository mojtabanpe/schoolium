import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import type { SiteStaff as SiteStaffRow } from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { GamNumberInput } from '@schoolium/numerals-ui';
import { PersianCountPipe } from '@schoolium/numerals-ui';

const BUCKET = 'site-media';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

@Component({
  selector: 'gam-site-staff',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows, GamNumberInput, PersianCountPipe],
  templateUrl: './site-staff.html',
})
export class SiteStaff implements OnInit {
  private readonly database = inject(DatabaseService);

  protected readonly loading = signal(true);
  protected readonly items = signal<SiteStaffRow[]>([]);
  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected readonly deleting = signal<SiteStaffRow | null>(null);

  /** object URL for the freshly picked file, so the admin sees it before saving */
  protected readonly preview = signal<string | null>(null);
  private pickedFile: File | null = null;

  protected mForm = {
    full_name: '',
    role_title: '',
    credentials: '',
    sort_order: 0,
  };

  async ngOnInit() {
    await this.load();
  }

  private async load() {
    this.loading.set(true);
    const { data } = await this.database.client
      .from('site_staff')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    this.items.set((data ?? []) as SiteStaffRow[]);
    this.loading.set(false);
  }

  protected async toggleActive(member: SiteStaffRow) {
    await this.database.client
      .from('site_staff')
      .update({
        is_active: !member.is_active,
        updated_at: new Date().toISOString(),
      })
      .eq('id', member.id);
    await this.load();
  }

  protected openModal() {
    this.editingId.set(null);
    // land the new one at the end of the list
    const last = this.items().at(-1)?.sort_order ?? 0;
    this.mForm = {
      full_name: '',
      role_title: '',
      credentials: '',
      sort_order: last + 1,
    };
    this.clearPick();
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected editMember(member: SiteStaffRow) {
    this.editingId.set(member.id);
    this.mForm = {
      full_name: member.full_name,
      role_title: member.role_title,
      credentials: member.credentials,
      sort_order: member.sort_order,
    };
    this.clearPick();
    this.preview.set(member.photo_url || null);
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected closeModal() {
    this.clearPick();
    this.showModal.set(false);
  }

  protected onFilePicked(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      this.modalError.set('فقط فایل تصویری مجاز است');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      this.modalError.set('حجم تصویر باید کمتر از ۵ مگابایت باشد');
      return;
    }

    this.modalError.set(null);
    this.pickedFile = file;
    this.preview.set(URL.createObjectURL(file));
  }

  protected confirmDelete(member: SiteStaffRow) {
    this.deleting.set(member);
  }

  protected async doDelete() {
    const member = this.deleting();
    if (!member) return;
    this.saving.set(true);
    if (member.photo_path) {
      await this.database.client.storage
        .from(BUCKET)
        .remove([member.photo_path]);
    }
    await this.database.client.from('site_staff').delete().eq('id', member.id);
    this.saving.set(false);
    this.deleting.set(null);
    await this.load();
  }

  protected async save() {
    this.saving.set(true);
    this.modalError.set(null);
    try {
      const id = this.editingId();
      if (!this.mForm.full_name.trim()) {
        throw new Error('نام و نام خانوادگی الزامی است');
      }
      if (!id && !this.pickedFile) {
        throw new Error('انتخاب تصویر الزامی است');
      }

      const uploaded = this.pickedFile
        ? await this.upload(this.pickedFile)
        : null;
      const row: Record<string, unknown> = {
        full_name: this.mForm.full_name.trim(),
        role_title: this.mForm.role_title.trim(),
        credentials: this.mForm.credentials.trim(),
        sort_order: Number(this.mForm.sort_order) || 0,
        updated_at: new Date().toISOString(),
      };
      if (uploaded) {
        row['photo_url'] = uploaded.url;
        row['photo_path'] = uploaded.path;
      }

      if (id) {
        const previous = this.items().find((m) => m.id === id);
        const { error } = await this.database.client
          .from('site_staff')
          .update(row)
          .eq('id', id);
        if (error) throw error;

        // the replaced file is now orphaned in storage
        if (uploaded && previous?.photo_path) {
          await this.database.client.storage
            .from(BUCKET)
            .remove([previous.photo_path]);
        }
      } else {
        const { error } = await this.database.client
          .from('site_staff')
          .insert({ ...row, is_active: true });
        if (error) throw error;
      }

      this.showModal.set(false);
      this.clearPick();
      await this.load();
    } catch (e: unknown) {
      this.modalError.set(e instanceof Error ? e.message : 'خطا در ذخیره‌سازی');
    } finally {
      this.saving.set(false);
    }
  }

  private async upload(file: File): Promise<{ url: string; path: string }> {
    const extension = file.name.split('.').pop() ?? 'jpg';
    const path = `staff/${crypto.randomUUID()}.${extension}`;
    const { error } = await this.database.client.storage
      .from(BUCKET)
      .upload(path, file, { cacheControl: '3600' });
    if (error) throw new Error('آپلود تصویر ناموفق بود');

    const { data } = this.database.client.storage
      .from(BUCKET)
      .getPublicUrl(path);
    return { url: data.publicUrl, path };
  }

  private clearPick() {
    const current = this.preview();
    if (current?.startsWith('blob:')) URL.revokeObjectURL(current);
    this.pickedFile = null;
    this.preview.set(null);
  }
}
