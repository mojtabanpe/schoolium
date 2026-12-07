import { inject, Injectable } from '@angular/core';
import type { ApiResult } from '@schoolium/data-client';
import { DatabaseService } from '../../core/services/database.service';

export type MaterialAudience = 'PUBLIC' | 'CLASS' | 'STAFF';

export interface MaterialAttachment {
  id: string;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number | null;
  /** P14-1. «درسنامه», «نمونه سوال», or null for anything else. */
  label: string | null;
}

export interface CourseMaterial {
  id: string;
  title: string;
  description: string | null;
  subjectId: string | null;
  subjectName: string | null;
  classIds: string[];
  audience: MaterialAudience;
  createdAt: string;
  uploadedBy: { id: string; fullName: string };
  attachments: MaterialAttachment[];
}

export interface MaterialInput {
  title: string;
  description?: string;
  subjectId?: string;
  classIds?: string[];
  audience: MaterialAudience;
}

@Injectable({ providedIn: 'root' })
export class MaterialsApi {
  private readonly client = inject(DatabaseService).client;

  list() {
    return this.unwrapAsync(this.client.request<CourseMaterial[]>('/materials'));
  }

  create(body: MaterialInput) {
    return this.unwrapAsync(this.client.request<CourseMaterial>('/materials', body));
  }

  update(id: string, body: Partial<MaterialInput>) {
    return this.unwrapAsync(
      this.client.send<CourseMaterial>({ path: `/materials/${id}`, method: 'PATCH', body }),
    );
  }

  /** P14-5. Subjects whose empty folder is off the shelf. */
  hiddenSubjects() {
    return this.unwrapAsync(this.client.request<string[]>('/materials/hidden-subjects'));
  }

  setSubjectHidden(subjectId: string, hidden: boolean) {
    return this.unwrapAsync(
      this.client.send<{ subjectId: string; hidden: boolean }>({
        path: `/materials/hidden-subjects/${encodeURIComponent(subjectId)}`,
        method: hidden ? 'PUT' : 'DELETE',
      }),
    );
  }

  remove(id: string) {
    return this.unwrapAsync(
      this.client.send<{ id: string }>({ path: `/materials/${id}`, method: 'DELETE' }),
    );
  }

  /**
   * Multipart through the API, like the cheque scans in `finance-api.ts`: a file
   * pushed straight to storage from the browser records only a URL, and P0-3 then
   * refuses to delete it, which is wrong for a document that gets replaced.
   */
  async upload(materialId: string, file: File, label?: string | null): Promise<MaterialAttachment> {
    const form = new FormData();
    // Before the file: multer only sees the fields that precede it in the stream.
    if (label) form.append('label', label);
    form.append('file', file);
    const { data, error } = await this.client.uploadForm<MaterialAttachment>(
      `/attachments/COURSE_MATERIAL/${materialId}/upload`,
      form,
    );
    if (error || !data) throw new Error(error?.message ?? 'بارگذاری فایل ناموفق بود');
    return data;
  }

  /** P14-1. Relabel a file, or move it into another material (chapter). */
  updateFile(attachmentId: string, changes: { label?: string | null; ownerId?: string }) {
    return this.unwrapAsync(
      this.client.send<MaterialAttachment>({
        path: `/attachments/${attachmentId}`,
        method: 'PATCH',
        body: changes,
      }),
    );
  }

  removeFile(attachmentId: string) {
    return this.unwrapAsync(
      this.client.send({ path: `/attachments/${attachmentId}`, method: 'DELETE' }),
    );
  }

  /**
   * Files are fetched with the session token rather than linked to directly: the
   * `/storage/public` path an attachment carries is public to anyone holding it, and a
   * class-only or staff-only document must not be. `GET /attachments/:id/file` runs the
   * owner's access check and streams the file, so the browser is handed a blob it
   * already had the right to read.
   *
   * The tab is opened **before** the fetch, while the tap is still a user gesture:
   * opened afterwards, iOS Safari treated it as an unsolicited popup and blocked it, so
   * the file never appeared on a phone. If no tab could be opened at all, the file is
   * saved instead.
   */
  async openFile(attachment: MaterialAttachment): Promise<void> {
    const tab = window.open('', '_blank');
    try {
      const session = this.client.getSession();
      const response = await fetch(`${this.client.apiUrl}/attachments/${attachment.id}/file`, {
        headers: session ? { Authorization: `Bearer ${session.accessToken}` } : {},
      });
      if (!response.ok) throw new Error('دریافت فایل ناموفق بود');
      const blob = await response.blob();
      const url = URL.createObjectURL(
        attachment.mimeType && blob.type !== attachment.mimeType ? new Blob([blob], { type: attachment.mimeType }) : blob,
      );
      if (tab) {
        tab.location.href = url;
      } else {
        const link = document.createElement('a');
        link.href = url;
        link.download = attachment.fileName;
        link.click();
      }
      // Long enough for the new tab to have started reading it; the blob is this tab's.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      tab?.close();
      throw error;
    }
  }

  private async unwrapAsync<T>(pending: Promise<ApiResult<T>>): Promise<T> {
    const result = await pending;
    if (result.error || result.data === null) {
      throw new Error(result.error?.message ?? 'پاسخ نامعتبر');
    }
    return result.data;
  }
}
