import { Component, computed, inject, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import type { Facility } from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { RichEditor } from '../../shared/components/rich-editor/rich-editor';
import { GamNumberInput } from '@schoolium/numerals-ui';
import { PersianCountPipe } from '@schoolium/numerals-ui';

const BUCKET = 'site-media';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

/** a facility plus its nesting depth, flattened for table rendering */
interface FacilityRow {
  node: Facility;
  depth: number;
}

@Component({
  selector: 'gam-facilities',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows, RichEditor, GamNumberInput, PersianCountPipe],
  templateUrl: './facilities.html',
})
export class Facilities implements OnInit {
  private readonly database = inject(DatabaseService);
  private readonly editor = viewChild(RichEditor);

  protected readonly loading = signal(true);
  protected readonly items = signal<Facility[]>([]);
  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly uploading = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected readonly deleting = signal<Facility | null>(null);
  protected readonly collapsed = signal<Set<string>>(new Set());

  protected mForm = {
    title: '',
    slug: '',
    parent_id: '',
    summary: '',
    content: '',
    icon_url: '',
    sort_order: 0,
  };

  /** depth-first order so children sit directly under their parent */
  protected readonly rows = computed<FacilityRow[]>(() => {
    const all = this.items();
    const hidden = this.collapsed();
    const out: FacilityRow[] = [];

    const walk = (parentId: string | null, depth: number) => {
      for (const node of all.filter((f) => f.parent_id === parentId)) {
        out.push({ node, depth });
        if (!hidden.has(node.id)) walk(node.id, depth + 1);
      }
    };

    walk(null, 0);
    return out;
  });

  /** parent options for the form — a facility cannot be its own ancestor */
  protected readonly parentOptions = computed(() => {
    const editing = this.editingId();
    if (!editing) return this.items();

    const banned = new Set<string>([editing]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const f of this.items()) {
        if (f.parent_id && banned.has(f.parent_id) && !banned.has(f.id)) {
          banned.add(f.id);
          grew = true;
        }
      }
    }
    return this.items().filter((f) => !banned.has(f.id));
  });

  protected childCount(id: string): number {
    return this.items().filter((f) => f.parent_id === id).length;
  }

  protected toggleCollapse(id: string): void {
    this.collapsed.update((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async ngOnInit() {
    await this.load();
  }

  private async load() {
    this.loading.set(true);
    const { data } = await this.database.client
      .from('facilities')
      .select('*')
      .order('sort_order', { ascending: true });
    this.items.set((data ?? []) as Facility[]);
    this.loading.set(false);
  }

  protected async toggleActive(f: Facility) {
    await this.database.client
      .from('facilities')
      .update({ is_active: !f.is_active, updated_at: new Date().toISOString() })
      .eq('id', f.id);
    await this.load();
  }

  protected openModal(parent?: Facility) {
    this.editingId.set(null);
    this.mForm = {
      title: '',
      slug: '',
      parent_id: parent?.id ?? '',
      summary: '',
      content: '',
      icon_url: '',
      sort_order: this.items().filter((f) => f.parent_id === (parent?.id ?? null)).length + 1,
    };
    this.modalError.set(null);
    this.showModal.set(true);
    queueMicrotask(() => this.editor()?.setHtml(''));
  }

  protected editFacility(f: Facility) {
    this.editingId.set(f.id);
    this.mForm = {
      title: f.title,
      slug: f.slug,
      parent_id: f.parent_id ?? '',
      summary: f.summary,
      content: f.content,
      icon_url: f.icon_url ?? '',
      sort_order: f.sort_order,
    };
    this.modalError.set(null);
    this.showModal.set(true);
    queueMicrotask(() => this.editor()?.setHtml(f.content));
  }

  protected closeModal() {
    this.showModal.set(false);
  }

  protected confirmDelete(f: Facility) {
    this.deleting.set(f);
  }

  protected async doDelete() {
    const f = this.deleting();
    if (!f) return;
    this.saving.set(true);
    // the FK cascades, so children go with it
    await this.database.client.from('facilities').delete().eq('id', f.id);
    this.saving.set(false);
    this.deleting.set(null);
    await this.load();
  }

  /** called by the rich editor when the admin picks an image or video */
  protected async onEditorUpload(request: {
    file: File;
    kind: 'image' | 'video';
    insert: (url: string) => void;
  }) {
    const limit = request.kind === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
    if (request.file.size > limit) {
      this.modalError.set(
        request.kind === 'image'
          ? 'حجم عکس باید کمتر از ۵ مگابایت باشد'
          : 'حجم ویدئو باید کمتر از ۱۰۰ مگابایت باشد'
      );
      return;
    }

    this.uploading.set(true);
    this.modalError.set(null);
    try {
      const { url } = await this.upload(request.file, 'facilities');
      request.insert(url);
    } catch {
      this.modalError.set('آپلود فایل ناموفق بود');
    } finally {
      this.uploading.set(false);
    }
  }

  protected async onIconPicked(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > MAX_IMAGE_BYTES) {
      this.modalError.set('حجم لوگو باید کمتر از ۵ مگابایت باشد');
      return;
    }

    this.uploading.set(true);
    this.modalError.set(null);
    try {
      const { url } = await this.upload(file, 'facility-icons');
      this.mForm.icon_url = url;
    } catch {
      this.modalError.set('آپلود لوگو ناموفق بود');
    } finally {
      this.uploading.set(false);
    }
  }

  protected async save() {
    this.saving.set(true);
    this.modalError.set(null);
    try {
      const slug = this.mForm.slug.trim();
      if (!this.mForm.title.trim()) throw new Error('عنوان الزامی است');
      if (!/^[a-z0-9-]+$/.test(slug)) {
        throw new Error('شناسه فقط می‌تواند شامل حروف انگلیسی کوچک، عدد و خط تیره باشد');
      }

      const row = {
        title: this.mForm.title.trim(),
        slug,
        parent_id: this.mForm.parent_id || null,
        summary: this.mForm.summary.trim(),
        content: this.mForm.content,
        icon_url: this.mForm.icon_url.trim() || null,
        sort_order: Number(this.mForm.sort_order) || 0,
        updated_at: new Date().toISOString(),
      };

      const id = this.editingId();
      const { error } = id
        ? await this.database.client.from('facilities').update(row).eq('id', id)
        : await this.database.client.from('facilities').insert({ ...row, is_active: true });

      if (error) {
        throw new Error(
          error.code === '23505' ? 'این شناسه قبلاً استفاده شده است' : 'ذخیره‌سازی ناموفق بود'
        );
      }

      this.showModal.set(false);
      await this.load();
    } catch (e: unknown) {
      this.modalError.set(e instanceof Error ? e.message : 'خطا');
    } finally {
      this.saving.set(false);
    }
  }

  private async upload(file: File, folder: string): Promise<{ url: string }> {
    const extension = file.name.split('.').pop() ?? 'bin';
    const path = `${folder}/${crypto.randomUUID()}.${extension}`;
    const { error } = await this.database.client.storage
      .from(BUCKET)
      .upload(path, file, { cacheControl: '3600' });
    if (error) throw error;

    const { data } = this.database.client.storage.from(BUCKET).getPublicUrl(path);
    return { url: data.publicUrl };
  }
}
