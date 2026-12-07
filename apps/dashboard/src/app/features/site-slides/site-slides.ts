import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import { SITE_LINK_TARGETS, type SiteSlide } from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { GamNumberInput } from '@schoolium/numerals-ui';
import { PersianCountPipe } from '@schoolium/numerals-ui';

const BUCKET = 'site-media';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** value of the destination select when the admin types an address by hand */
const CUSTOM = '__custom__';

@Component({
  selector: 'gam-site-slides',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows, GamNumberInput, PersianCountPipe],
  templateUrl: './site-slides.html',
})
export class SiteSlides implements OnInit {
  private readonly database = inject(DatabaseService);

  protected readonly targets = SITE_LINK_TARGETS;
  protected readonly custom = CUSTOM;

  protected readonly loading = signal(true);
  protected readonly items = signal<SiteSlide[]>([]);
  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected readonly deleting = signal<SiteSlide | null>(null);

  /** object URL for the freshly picked file, so the admin sees it before saving */
  protected readonly preview = signal<string | null>(null);
  private pickedFile: File | null = null;

  protected mForm = {
    title: '',
    subtitle: '',
    /** a `SITE_LINK_TARGETS` url, `CUSTOM`, or '' for a slide that is not a link */
    linkChoice: '',
    customLink: '',
    sort_order: 0,
  };

  async ngOnInit() {
    await this.load();
  }

  /** human label for the list — falls back to the raw url for custom links */
  protected linkLabel(s: SiteSlide): string {
    if (!s.link_url) return 'بدون لینک';
    return this.targets.find((t) => t.url === s.link_url)?.label ?? s.link_url;
  }

  private async load() {
    this.loading.set(true);
    const { data } = await this.database.client
      .from('site_slides')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    this.items.set((data ?? []) as SiteSlide[]);
    this.loading.set(false);
  }

  protected async toggleActive(s: SiteSlide) {
    await this.database.client
      .from('site_slides')
      .update({ is_active: !s.is_active, updated_at: new Date().toISOString() })
      .eq('id', s.id);
    await this.load();
  }

  protected openModal() {
    this.editingId.set(null);
    // land the new one at the end of the rail
    const last = this.items().at(-1)?.sort_order ?? 0;
    this.mForm = {
      title: '',
      subtitle: '',
      linkChoice: '',
      customLink: '',
      sort_order: last + 1,
    };
    this.clearPick();
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected editSlide(s: SiteSlide) {
    this.editingId.set(s.id);
    const known = this.targets.some((t) => t.url === s.link_url);
    this.mForm = {
      title: s.title,
      subtitle: s.subtitle,
      linkChoice: s.link_url ? (known ? s.link_url : CUSTOM) : '',
      customLink: s.link_url && !known ? s.link_url : '',
      sort_order: s.sort_order,
    };
    this.clearPick();
    this.preview.set(s.image_url);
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

  protected confirmDelete(s: SiteSlide) {
    this.deleting.set(s);
  }

  protected async doDelete() {
    const s = this.deleting();
    if (!s) return;
    this.saving.set(true);
    if (s.image_path) {
      await this.database.client.storage.from(BUCKET).remove([s.image_path]);
    }
    await this.database.client.from('site_slides').delete().eq('id', s.id);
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

      const uploaded = this.pickedFile
        ? await this.upload(this.pickedFile)
        : null;
      const row: Record<string, unknown> = {
        title: this.mForm.title.trim(),
        subtitle: this.mForm.subtitle.trim(),
        link_url: this.linkUrl(),
        sort_order: Number(this.mForm.sort_order) || 0,
        updated_at: new Date().toISOString(),
      };
      if (uploaded) {
        row['image_url'] = uploaded.url;
        row['image_path'] = uploaded.path;
      }

      if (id) {
        const previous = this.items().find((s) => s.id === id);
        const { error } = await this.database.client
          .from('site_slides')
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
          .from('site_slides')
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
    const path = `slides/${crypto.randomUUID()}.${extension}`;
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
