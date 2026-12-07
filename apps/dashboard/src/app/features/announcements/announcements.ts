import {
  Component,
  computed,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import type { Announcement } from '@schoolium/models';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import { RichEditor } from '../../shared/components/rich-editor/rich-editor';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';

const BUCKET = 'site-media';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function plainTextToHtml(value: string): string {
  return value
    .trim()
    .split(/\n{2,}/)
    .filter(Boolean)
    .map(
      (paragraph) => `<p>${escapeHtml(paragraph).replaceAll('\n', '<br>')}</p>`,
    )
    .join('');
}

function richTextToPlain(value: string): string {
  if (!value) return '';
  return (
    new DOMParser()
      .parseFromString(value, 'text/html')
      .body.textContent?.trim() ?? ''
  );
}

@Component({
  selector: 'gam-announcements',
  imports: [
    FormsModule,
    HlmInput,
    HlmButton,
    HlmLabel,
    SkeletonRows,
    RichEditor,
  ],
  templateUrl: './announcements.html',
})
export class Announcements implements OnInit {
  private readonly database = inject(DatabaseService);
  private readonly editor = viewChild(RichEditor);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly items = signal<Announcement[]>([]);
  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly uploading = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  /** The announcement waiting on a delete confirmation. */
  protected readonly deleting = signal<Announcement | null>(null);
  protected mForm = { title: '', body: '', content_html: '' };

  /** object URL for the freshly picked file, so the admin sees it before saving */
  protected readonly preview = signal<string | null>(null);
  private pickedFile: File | null = null;
  /** cleared when the admin removes the cover of an announcement being edited */
  private removeImage = false;

  protected readonly canManage = computed(
    () => this.auth.isSuperAdmin() || this.auth.isAdmin(),
  );

  async ngOnInit() {
    await this.load();
  }

  private async load() {
    this.loading.set(true);
    let q = this.database.client
      .from('announcements')
      .select('*')
      .order('created_at', { ascending: false });
    if (!this.canManage()) q = q.eq('is_published', true);
    const { data } = await q;
    let rows = (data ?? []) as Announcement[];
    if (!this.canManage()) {
      const role = this.auth.role();
      // An empty or missing `target_roles` means «everyone». This used to be a
      // `contains('target_roles', [role])` filter in the query, which is the same rule
      // only for rows that have the column filled in — every announcement written
      // before P9-8, and every row imported from the old site, has none, so students
      // and parents opened the page onto an empty list.
      rows = rows.filter(
        (a) => !role || !a.target_roles?.length || a.target_roles.includes(role),
      );
    }
    this.items.set(rows);
    this.loading.set(false);
  }

  protected async togglePublish(a: Announcement) {
    await this.database.client
      .from('announcements')
      .update({
        is_published: !a.is_published,
        published_at: !a.is_published ? new Date().toISOString() : null,
      })
      .eq('id', a.id);
    await this.load();
  }

  protected confirmDelete(a: Announcement) {
    this.deleting.set(a);
  }

  /**
   * Really removes the announcement, cover image and all.
   *
   * Until now the screen could write and unpublish but never delete, so a mistaken
   * announcement stayed in the table for good — unpublishing hides it from the site
   * and from families, which is the right tool for "not yet" but not for "this should
   * not exist". The image goes with the row: it was uploaded for this announcement and
   * nothing else points at it.
   */
  protected async doDelete() {
    const a = this.deleting();
    if (!a) return;
    this.saving.set(true);
    try {
      const { error } = await this.database.client
        .from('announcements')
        .delete()
        .eq('id', a.id);
      if (error) throw error;
      if (a.image_path) {
        await this.database.client.storage.from(BUCKET).remove([a.image_path]);
      }
      this.deleting.set(null);
      await this.load();
    } catch (e: unknown) {
      this.modalError.set(e instanceof Error ? e.message : 'حذف اعلان ناموفق بود');
    } finally {
      this.saving.set(false);
    }
  }

  protected openModal() {
    this.editingId.set(null);
    this.mForm = { title: '', body: '', content_html: '' };
    this.clearPick();
    this.modalError.set(null);
    this.showModal.set(true);
    queueMicrotask(() => this.editor()?.setHtml(''));
  }

  protected editAnn(a: Announcement) {
    this.editingId.set(a.id);
    const content = a.content_html || plainTextToHtml(a.body);
    this.mForm = { title: a.title, body: a.body, content_html: content };
    this.clearPick();
    this.preview.set(a.image_url);
    this.modalError.set(null);
    this.showModal.set(true);
    queueMicrotask(() => this.editor()?.setHtml(content));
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
    this.removeImage = false;
    this.pickedFile = file;
    this.preview.set(URL.createObjectURL(file));
  }

  protected dropImage() {
    this.clearPick();
    this.removeImage = true;
  }

  protected async onEditorUpload(request: {
    file: File;
    kind: 'image' | 'video';
    insert: (url: string) => void;
  }) {
    const expectedType = request.kind === 'image' ? 'image/' : 'video/';
    if (!request.file.type.startsWith(expectedType)) {
      this.modalError.set(
        request.kind === 'image'
          ? 'فقط فایل تصویری مجاز است'
          : 'فقط فایل ویدئویی مجاز است',
      );
      return;
    }

    const limit = request.kind === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
    if (request.file.size > limit) {
      this.modalError.set(
        request.kind === 'image'
          ? 'حجم هر عکس باید کمتر از ۵ مگابایت باشد'
          : 'حجم ویدئو باید کمتر از ۱۰۰ مگابایت باشد',
      );
      return;
    }

    this.uploading.set(true);
    this.modalError.set(null);
    try {
      const { url } = await this.upload(request.file, 'news-content');
      request.insert(url);
    } catch {
      this.modalError.set('آپلود فایل داخل متن ناموفق بود');
    } finally {
      this.uploading.set(false);
    }
  }

  protected async save() {
    this.saving.set(true);
    this.modalError.set(null);
    try {
      const title = this.mForm.title.trim();
      const contentHtml = this.mForm.content_html.trim();
      const contentText = richTextToPlain(contentHtml);
      const summary = this.mForm.body.trim() || contentText.slice(0, 240);
      if (!title) throw new Error('عنوان خبر الزامی است');
      if (!summary && !contentText) throw new Error('متن خبر الزامی است');

      const id = this.editingId();
      const uploaded = this.pickedFile
        ? await this.upload(this.pickedFile)
        : null;
      const row: Record<string, unknown> = {
        title,
        body: summary,
        content_html: contentText ? contentHtml : null,
      };
      if (uploaded) {
        row['image_url'] = uploaded.url;
        row['image_path'] = uploaded.path;
      } else if (this.removeImage) {
        row['image_url'] = null;
        row['image_path'] = null;
      }

      if (id) {
        const previous = this.items().find((a) => a.id === id);
        const { error } = await this.database.client
          .from('announcements')
          .update(row)
          .eq('id', id);
        if (error) throw error;

        // the replaced or removed file is now orphaned in storage
        if ((uploaded || this.removeImage) && previous?.image_path) {
          await this.database.client.storage
            .from(BUCKET)
            .remove([previous.image_path]);
        }
      } else {
        const { error } = await this.database.client
          .from('announcements')
          .insert({
            ...row,
            author_id: this.auth._profile()?.id,
            is_published: false,
            target_roles: ['student', 'teacher', 'parent'],
          });
        if (error) throw error;
      }
      this.showModal.set(false);
      this.clearPick();
      await this.load();
    } catch (e: unknown) {
      this.modalError.set(e instanceof Error ? e.message : 'خطا');
    } finally {
      this.saving.set(false);
    }
  }

  private async upload(
    file: File,
    folder = 'news',
  ): Promise<{ url: string; path: string }> {
    const extension = file.name.split('.').pop() ?? 'jpg';
    const path = `${folder}/${crypto.randomUUID()}.${extension}`;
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
    this.removeImage = false;
    this.preview.set(null);
  }
}
