import { Component, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { DatabaseService } from '../../../core/services/database.service';
import type { AttachmentRow } from '../../../features/attendance/attendance-api';

@Component({
  selector: 'gam-owner-files',
  imports: [HlmButton, HlmInput],
  templateUrl: './owner-files.html',
})
export class OwnerFiles {
  readonly ownerType = input.required<
    'EXAM' | 'ASSIGNMENT' | 'LESSON_REPOSITORY' | 'EXAM_ANSWER'
  >();
  readonly ownerId = input.required<string>();
  readonly writable = input(false);
  readonly title = input('فایل‌های پیوست');
  readonly uploadLabel = input('بارگذاری فایل (از جمله PDF، حداکثر ۱۰۰ مگابایت)');
  /** The file picker's `accept`; on a phone `image/*` offers the camera as well. */
  readonly accept = input('');
  /** Show image files as thumbnails — a photographed answer sheet is read, not downloaded. */
  readonly previews = input(false);
  private readonly client = inject(DatabaseService).client;
  protected readonly files = signal<AttachmentRow[]>([]);
  /** attachment id → object URL of its image, for the thumbnails. */
  protected readonly thumbnails = signal<Record<string, string>>({});
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  private generation = 0;

  constructor() {
    effect(() => {
      const type = this.ownerType();
      const id = this.ownerId();
      // only the owner re-runs this; `load` reads the thumbnails it is about to replace
      untracked(() => void this.load(type, id));
    });
    inject(DestroyRef).onDestroy(() => this.dropThumbnails());
  }

  private async load(type = this.ownerType(), id = this.ownerId()) {
    const generation = ++this.generation;
    this.files.set([]);
    this.dropThumbnails();
    this.error.set(null);
    const result = await this.client.request<AttachmentRow[]>(
      `/attachments/${type}/${id}`,
    );
    if (generation !== this.generation) return;
    if (result.error) this.error.set(result.error.message);
    else this.files.set(result.data ?? []);
    if (this.previews()) await this.loadThumbnails(generation);
  }

  protected isImage(file: AttachmentRow) {
    return (file.mimeType ?? '').startsWith('image/');
  }

  /**
   * The private bucket serves every file as a download, so an image is fetched as
   * bytes and re-typed from its row before an `<img>` can show it.
   */
  private async loadThumbnails(generation: number) {
    for (const file of this.files().filter((row) => this.isImage(row))) {
      const blob = await this.fetchFile(file).catch(() => null);
      if (!blob || generation !== this.generation) continue;
      const url = URL.createObjectURL(new Blob([blob], { type: file.mimeType ?? 'image/jpeg' }));
      this.thumbnails.update((all) => ({ ...all, [file.id]: url }));
    }
  }

  private dropThumbnails() {
    for (const url of Object.values(this.thumbnails())) URL.revokeObjectURL(url);
    this.thumbnails.set({});
  }

  private async fetchFile(file: AttachmentRow): Promise<Blob> {
    const response = await fetch(
      `${this.client.apiUrl}/attachments/${file.id}/content`,
      { headers: this.headers() },
    );
    if (!response.ok) throw new Error('دریافت فایل ممکن نشد');
    return response.blob();
  }

  private headers() {
    const session = this.client.getSession();
    return session
      ? { Authorization: `Bearer ${session.accessToken}` }
      : undefined;
  }

  protected async upload(event: Event) {
    const input = event.target as HTMLInputElement;
    const selected = Array.from(input.files ?? []);
    if (!selected.length || this.busy()) return;
    const type = this.ownerType();
    const id = this.ownerId();
    this.busy.set(true);
    this.error.set(null);
    try {
      if (selected.some((file) => file.size > 100 * 1024 * 1024))
        throw new Error('حجم هر فایل باید حداکثر ۱۰۰ مگابایت باشد');
      for (const file of selected) {
        const body = new FormData();
        body.append('file', file);
        const response = await fetch(
          `${this.client.apiUrl}/attachments/${type}/${id}/upload`,
          { method: 'POST', headers: this.headers(), body },
        );
        if (!response.ok) {
          const data = await response.json();
          throw new Error(data.message ?? 'بارگذاری فایل انجام نشد');
        }
      }
      await this.load();
    } catch (error) {
      await this.load();
      this.error.set(
        error instanceof Error ? error.message : 'بارگذاری فایل انجام نشد',
      );
    } finally {
      this.busy.set(false);
      input.value = '';
    }
  }

  protected async download(file: AttachmentRow) {
    this.error.set(null);
    try {
      const url = URL.createObjectURL(await this.fetchFile(file));
      const link = document.createElement('a');
      link.href = url;
      link.download = file.fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      this.error.set(
        error instanceof Error ? error.message : 'دریافت فایل ممکن نشد',
      );
    }
  }

  protected async remove(file: AttachmentRow) {
    this.busy.set(true);
    this.error.set(null);
    try {
      const response = await fetch(
        `${this.client.apiUrl}/attachments/${file.id}`,
        { method: 'DELETE', headers: this.headers() },
      );
      if (!response.ok) throw new Error('حذف فایل ممکن نشد');
      await this.load();
    } catch (error) {
      this.error.set(
        error instanceof Error ? error.message : 'حذف فایل ممکن نشد',
      );
    } finally {
      this.busy.set(false);
    }
  }
}
