import { Injectable, inject } from '@angular/core';
import { environment } from '../../environments/environment';
import { SessionService } from './session.service';

export interface ArchivedRecording {
  id: string;
  title: string;
  meetingSlug: string;
  classId: string | null;
  subjectId: string | null;
  durationSeconds: number | null;
  recordedAt: string;
  /** Signed and expiring — fetched fresh each time, never cached. */
  playbackUrl: string | null;
  allowDownload: boolean;
}

export interface ArchivedFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  allowDownload: boolean;
  uploaderName: string;
  createdAt: string;
  meetingSlug: string;
  classId: string | null;
  subjectId: string | null;
}

/**
 * The recorded-class archive. The API decides what the caller may see (their
 * own classes, their children's, or everything for staff) — this only asks.
 */
@Injectable({ providedIn: 'root' })
export class ArchiveService {
  private readonly session = inject(SessionService);

  async list(): Promise<ArchivedRecording[]> {
    return this.get<ArchivedRecording>(
      '/meetings/recordings',
      'دریافت فهرست کلاس‌های ضبط‌شده ممکن نشد.',
    );
  }

  /** The material the teacher shared in class, still there after it ended. */
  async files(): Promise<ArchivedFile[]> {
    return this.get<ArchivedFile>('/meetings/files/archive', 'دریافت فایل‌های درس ممکن نشد.');
  }

  /**
   * Fetched with the account's token and handed to the browser as a blob — the
   * same reason the room does it this way: the bytes are gated, so there is no
   * plain URL to link to.
   */
  async openFile(file: ArchivedFile, download: boolean): Promise<void> {
    const token = this.session.accessToken();
    if (!token) return;

    const res = await fetch(
      `${environment.apiUrl}/meetings/files/${encodeURIComponent(file.id)}/content`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      },
    );
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      throw new Error(String(body['message'] ?? 'فایل باز نشد.'));
    }

    const url = URL.createObjectURL(await res.blob());
    const anchor = document.createElement('a');
    anchor.href = url;
    if (download) anchor.download = file.name;
    else anchor.target = '_blank';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  private async get<T>(path: string, failure: string): Promise<T[]> {
    const token = this.session.accessToken();
    if (!token) return [];

    const res = await fetch(`${environment.apiUrl}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      throw new Error(String(body['message'] ?? failure));
    }
    return (await res.json()) as T[];
  }
}
