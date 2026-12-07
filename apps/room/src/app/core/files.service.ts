import { Injectable, inject, signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { LiveRoomService } from './live-room.service';
import { SessionService } from './session.service';

export interface RoomFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  allowDownload: boolean;
  uploaderName: string;
  createdAt: string;
}

/** the room is told a file changed; it asks the API what the list is now */
const FILES_TOPIC = 'files';

@Injectable()
export class FilesService {
  private readonly session = inject(SessionService);
  private readonly live = inject(LiveRoomService);

  readonly files = signal<RoomFile[]>([]);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  private slug = '';
  private sessionId = '';
  /** file id → blob URL, for images kept on the page rather than opened */
  private readonly urls = new Map<string, string>();

  constructor() {
    // The broadcast carries no file data on purpose: whoever hears it re-reads
    // the list from the API, so nobody is trusting a peer's description of a file.
    this.live.subscribe(FILES_TOPIC, () => void this.refresh());
  }

  attach(slug: string, sessionId: string | null) {
    this.slug = slug;
    this.sessionId = sessionId ?? '';
    void this.refresh();
  }

  async refresh(): Promise<void> {
    if (!this.slug) return;
    try {
      const body = await this.request(`/meetings/${encodeURIComponent(this.slug)}/files/list`, {
        sessionId: this.sessionId,
      });
      this.files.set(Array.isArray(body) ? (body as RoomFile[]) : []);
    } catch {
      // A missing list is not worth an error banner over the lesson.
      this.files.set([]);
    }
  }

  async upload(file: File, allowDownload: boolean): Promise<RoomFile | null> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('allowDownload', String(allowDownload));

      const res = await fetch(
        `${environment.apiUrl}/meetings/${encodeURIComponent(this.slug)}/files`,
        { method: 'POST', headers: await this.authHeader(), body: form },
      );
      if (!res.ok) throw new Error(await this.messageOf(res));
      const created = (await res.json().catch(() => null)) as RoomFile | null;

      await this.refresh();
      await this.live.publish(FILES_TOPIC, { changed: true }).catch(() => undefined);
      return created;
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'بارگذاری فایل ممکن نشد.');
      return null;
    } finally {
      this.busy.set(false);
    }
  }

  async setDownloadable(id: string, allowDownload: boolean): Promise<void> {
    await this.request(`/meetings/files/${encodeURIComponent(id)}/update`, { allowDownload });
    await this.refresh();
    await this.live.publish(FILES_TOPIC, { changed: true }).catch(() => undefined);
  }

  async remove(id: string): Promise<void> {
    await this.request(`/meetings/files/${encodeURIComponent(id)}/delete`, {});
    await this.refresh();
    await this.live.publish(FILES_TOPIC, { changed: true }).catch(() => undefined);
  }

  /**
   * Fetched as a blob rather than linked to, because the session id that proves
   * we are in the room belongs in a request body, not in a URL that lands in
   * browser history and server logs.
   */
  async open(file: RoomFile, download: boolean): Promise<void> {
    this.error.set(null);
    try {
      const res = await fetch(
        `${environment.apiUrl}/meetings/files/${encodeURIComponent(file.id)}/content`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(await this.authHeader()) },
          body: JSON.stringify({ sessionId: this.sessionId }),
        },
      );
      if (!res.ok) throw new Error(await this.messageOf(res));

      const url = URL.createObjectURL(await res.blob());
      const anchor = document.createElement('a');
      anchor.href = url;
      if (download) anchor.download = file.name;
      else anchor.target = '_blank';
      anchor.click();
      // the tab or the save dialog has the bytes by now; the handle can go
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'فایل باز نشد.');
    }
  }

  /**
   * A blob URL for a file, for the places that need the bytes on the page
   * rather than in a tab — the whiteboard draws images this way. Cached because
   * every client redraws the board constantly and must not refetch each time.
   */
  async objectUrl(id: string): Promise<string> {
    const cached = this.urls.get(id);
    if (cached) return cached;

    const res = await fetch(
      `${environment.apiUrl}/meetings/files/${encodeURIComponent(id)}/content`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await this.authHeader()) },
        body: JSON.stringify({ sessionId: this.sessionId }),
      },
    );
    if (!res.ok) throw new Error(await this.messageOf(res));

    const url = URL.createObjectURL(await res.blob());
    this.urls.set(id, url);
    return url;
  }

  private async authHeader(forceRefresh = false): Promise<Record<string, string>> {
    const token = await this.session.freshAccessToken(forceRefresh);
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  private async request(path: string, payload: unknown): Promise<unknown> {
    let res = await fetch(`${environment.apiUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await this.authHeader()) },
      body: JSON.stringify(payload),
    });
    if (res.status === 401 && this.session.accessToken()) {
      res = await fetch(`${environment.apiUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await this.authHeader(true)) },
        body: JSON.stringify(payload),
      });
    }
    if (!res.ok) throw new Error(await this.messageOf(res));
    return res.json().catch(() => ({}));
  }

  private async messageOf(res: Response): Promise<string> {
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return String(body['message'] ?? body['error'] ?? 'درخواست ناموفق بود.');
  }
}
