import { Component, inject, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import type { Article } from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { RichEditor } from '../../shared/components/rich-editor/rich-editor';

const BUCKET = 'site-media';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

/** an editor left untouched still reports `<p><br></p>`, so check the rendered content */
function isEmptyHtml(html: string): boolean {
  if (!html.trim()) return true;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (doc.body.querySelector('img, video, iframe')) return false;
  return !doc.body.textContent?.trim();
}

@Component({
  selector: 'gam-site-articles',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows, RichEditor],
  templateUrl: './site-articles.html',
})
export class SiteArticles implements OnInit {
  private readonly database = inject(DatabaseService);
  private readonly editor = viewChild(RichEditor);

  protected readonly loading = signal(true);
  protected readonly items = signal<Article[]>([]);
  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly uploading = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected readonly deleting = signal<Article | null>(null);
  protected mForm = { title: '', summary: '', body: '' };

  async ngOnInit() { await this.load(); }

  private async load() {
    this.loading.set(true);
    const { data } = await this.database.client
      .from('articles')
      .select('*')
      .order('created_at', { ascending: false });
    this.items.set((data ?? []) as Article[]);
    this.loading.set(false);
  }

  protected async togglePublish(a: Article) {
    await this.database.client
      .from('articles')
      .update({ is_published: !a.is_published, updated_at: new Date().toISOString() })
      .eq('id', a.id);
    await this.load();
  }

  protected openModal() {
    this.editingId.set(null);
    this.mForm = { title: '', summary: '', body: '' };
    this.modalError.set(null);
    this.showModal.set(true);
    queueMicrotask(() => this.editor()?.setHtml(''));
  }

  protected editArticle(a: Article) {
    this.editingId.set(a.id);
    this.mForm = { title: a.title, summary: a.summary, body: a.body };
    this.modalError.set(null);
    this.showModal.set(true);
    queueMicrotask(() => this.editor()?.setHtml(a.body));
  }

  protected closeModal() { this.showModal.set(false); }

  protected confirmDelete(a: Article) { this.deleting.set(a); }

  protected async doDelete() {
    const a = this.deleting();
    if (!a) return;
    this.saving.set(true);
    await this.database.client.from('articles').delete().eq('id', a.id);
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
      const { url } = await this.upload(request.file, 'articles');
      request.insert(url);
    } catch {
      this.modalError.set('آپلود فایل ناموفق بود');
    } finally {
      this.uploading.set(false);
    }
  }

  protected async save() {
    this.saving.set(true); this.modalError.set(null);
    try {
      if (!this.mForm.title.trim() || isEmptyHtml(this.mForm.body)) {
        throw new Error('عنوان و متن مقاله الزامی است');
      }
      const id = this.editingId();
      if (id) {
        const { error } = await this.database.client
          .from('articles')
          .update({ title: this.mForm.title, summary: this.mForm.summary, body: this.mForm.body, updated_at: new Date().toISOString() })
          .eq('id', id);
        if (error) throw error;
      } else {
        const { error } = await this.database.client
          .from('articles')
          .insert({ title: this.mForm.title, summary: this.mForm.summary, body: this.mForm.body, is_published: false });
        if (error) throw error;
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
