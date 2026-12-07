import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GamDateInput } from '@schoolium/date-input';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import { SITE_LINK_TARGETS, type SitePromo } from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';

const BUCKET = 'site-media';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** value of the destination select when the admin types an address by hand */
const CUSTOM = '__custom__';

@Component({
  selector: 'gam-site-promos',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows, GamDateInput],
  templateUrl: './site-promos.html',
})
export class SitePromos implements OnInit {
  private readonly database = inject(DatabaseService);

  protected readonly targets = SITE_LINK_TARGETS;
  protected readonly custom = CUSTOM;

  protected readonly loading = signal(true);
  protected readonly items = signal<SitePromo[]>([]);
  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected readonly deleting = signal<SitePromo | null>(null);

  /** object URL for the freshly picked file, so the admin sees it before saving */
  protected readonly preview = signal<string | null>(null);
  private pickedFile: File | null = null;

  protected mForm = {
    title: '',
    /** a `SITE_LINK_TARGETS` url, `CUSTOM`, or '' for a promo that is not a link */
    linkChoice: '',
    customLink: '',
    starts_at: '',
    ends_at: '',
  };

  async ngOnInit() {
    await this.load();
  }

  private async load() {
    this.loading.set(true);
    const { data } = await this.database.client
      .from('site_promos')
      .select('*')
      .order('created_at', { ascending: false });
    this.items.set((data ?? []) as SitePromo[]);
    this.loading.set(false);
  }

  /** only one promo shows on the site, so activating one deactivates the rest */
  protected async toggleActive(p: SitePromo) {
    const next = !p.is_active;
    if (next) {
      await this.database.client
        .from('site_promos')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .neq('id', p.id);
    }
    await this.database.client
      .from('site_promos')
      .update({ is_active: next, updated_at: new Date().toISOString() })
      .eq('id', p.id);
    await this.load();
  }

  protected openModal() {
    this.editingId.set(null);
    this.mForm = {
      title: '',
      linkChoice: '',
      customLink: '',
      starts_at: '',
      ends_at: '',
    };
    this.clearPick();
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected editPromo(p: SitePromo) {
    this.editingId.set(p.id);
    const known = this.targets.some((t) => t.url === p.link_url);
    this.mForm = {
      title: p.title,
      linkChoice: p.link_url ? (known ? p.link_url : CUSTOM) : '',
      customLink: p.link_url && !known ? p.link_url : '',
      starts_at: p.starts_at?.substring(0, 10) ?? '',
      ends_at: p.ends_at?.substring(0, 10) ?? '',
    };
    this.clearPick();
    this.preview.set(p.image_url);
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

  protected confirmDelete(p: SitePromo) {
    this.deleting.set(p);
  }

  protected async doDelete() {
    const p = this.deleting();
    if (!p) return;
    this.saving.set(true);
    if (p.image_path) {
      await this.database.client.storage.from(BUCKET).remove([p.image_path]);
    }
    await this.database.client.from('site_promos').delete().eq('id', p.id);
    this.saving.set(false);
    this.deleting.set(null);
    await this.load();
  }

  protected async save() {
    this.saving.set(true);
    this.modalError.set(null);
    try {
      const id = this.editingId();
      if (!id && !this.pickedFile) {
        throw new Error('انتخاب تصویر الزامی است');
      }

      const uploaded = this.pickedFile ? await this.upload(this.pickedFile) : null;
      const row: Record<string, unknown> = {
        title: this.mForm.title,
        link_url: this.linkUrl(),
        starts_at: this.mForm.starts_at || null,
        ends_at: this.mForm.ends_at || null,
        updated_at: new Date().toISOString(),
      };
      if (uploaded) {
        row['image_url'] = uploaded.url;
        row['image_path'] = uploaded.path;
      }

      if (id) {
        const previous = this.items().find((p) => p.id === id);
        const { error } = await this.database.client
          .from('site_promos')
          .update(row)
          .eq('id', id);
        if (error) throw error;

        // the replaced file is now orphaned in storage
        if (uploaded && previous?.image_path) {
          await this.database.client.storage
            .from(BUCKET)
            .remove([previous.image_path]);
        }
      } else {
        const { error } = await this.database.client
          .from('site_promos')
          .insert({ ...row, is_active: false });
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

  private linkUrl(): string | null {
    const choice = this.mForm.linkChoice;
    if (!choice) return null;
    if (choice !== CUSTOM) return choice;

    const typed = this.mForm.customLink.trim();
    if (!typed) return null;
    // an address with no scheme and no leading slash would resolve relative to
    // whatever page the visitor is on, so treat it as an external site
    if (/^(https?:)?\/\//i.test(typed) || typed.startsWith('/')) return typed;
    return `https://${typed}`;
  }

  private async upload(file: File): Promise<{ url: string; path: string }> {
    const extension = file.name.split('.').pop() ?? 'jpg';
    const path = `promos/${crypto.randomUUID()}.${extension}`;
    const { error } = await this.database.client.storage
      .from(BUCKET)
      .upload(path, file, { cacheControl: '3600' });
    if (error) throw new Error('آپلود تصویر ناموفق بود');

    const { data } = this.database.client.storage.from(BUCKET).getPublicUrl(path);
    return { url: data.publicUrl, path };
  }

  private clearPick() {
    const current = this.preview();
    if (current?.startsWith('blob:')) URL.revokeObjectURL(current);
    this.pickedFile = null;
    this.preview.set(null);
  }
}
