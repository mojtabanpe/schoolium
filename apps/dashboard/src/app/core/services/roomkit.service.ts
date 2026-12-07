import { inject, Injectable } from '@angular/core';
import type { Meeting, MeetingAttendanceReport, MeetingAudience, MeetingChatMode, RoomkitUsage } from '@schoolium/models';
import { environment } from '../../../environments/environment';
import { DatabaseService } from './database.service';

export interface MeetingInput {
  slug: string;
  title: string;
  description: string | null;
  passcode: string;
  maxParticipants: number;
  hostName: string | null;
  scheduledAt: string | null;
  /** `staff` is the principal meeting the teachers: the API drops classes, subject and bell. */
  audience: MeetingAudience;
  /** the teachers a staff meeting is called with — at least one */
  staffIds: string[];
  /**
   * set these and the meeting becomes a class session: roster, roles, attendance.
   * Several classes make one merged session; the API keeps the first as `class_id`.
   */
  classIds: string[];
  subjectId: string | null;
  teacherId: string | null;
  periodId: string | null;
  startsAt: string | null;
  endsAt: string | null;
  weekly: boolean;
  earlyJoinMinutes: number;
  studentCanPublish: boolean;
  allowGuests: boolean;
  chatMode: MeetingChatMode;
}

/** What the API returns about a file — never its path on disk. */
export interface MeetingFileView {
  id: string;
  name: string;
  mime: string;
  size: number;
  allowDownload: boolean;
  uploaderName: string;
  createdAt: string;
}

/**
 * Meetings go through `POST /meetings/admin` rather than straight into the
 * table, because the RoomKit room and the row have to be created (and removed)
 * together. The RoomKit API key stays inside the API.
 */
@Injectable({ providedIn: 'root' })
export class RoomkitService {
  private readonly database = inject(DatabaseService);

  /** the public invite link a participant opens */
  inviteUrl(slug: string): string {
    // Use a fresh URL for browsers that cached the old meeting page.
    return `${environment.roomAppUrl}/m/${encodeURIComponent(slug)}?v=2`;
  }

  async list(): Promise<Meeting[]> {
    const { data } = await this.database.client
      .from('meetings')
      .select('*')
      .order('scheduled_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false });
    return (data ?? []) as Meeting[];
  }

  create(input: MeetingInput) {
    return this.call<Meeting>({ action: 'create', ...input });
  }

  update(id: string, input: MeetingInput) {
    return this.call<Meeting>({ action: 'update', id, ...input });
  }

  remove(id: string) {
    return this.call<{ ok: true }>({ action: 'delete', id });
  }

  usage() {
    return this.call<RoomkitUsage>({ action: 'usage' });
  }

  // ------------------------------------------------------- class material
  //
  // Same endpoints the room app uses, so a file put here before the lesson and
  // a file dropped in mid-lesson are the same thing to everyone downstream.

  async files(slug: string): Promise<MeetingFileView[]> {
    const { data, error } = await this.database.client.request<MeetingFileView[]>(
      `/meetings/${encodeURIComponent(slug)}/files/list`,
      { sessionId: '' },
    );
    if (error) throw new Error(error.message);
    return data ?? [];
  }

  async uploadFile(slug: string, file: File, allowDownload: boolean): Promise<void> {
    const form = new FormData();
    form.append('file', file);
    form.append('allowDownload', String(allowDownload));
    const { error } = await this.database.client.uploadForm(
      `/meetings/${encodeURIComponent(slug)}/files`,
      form,
    );
    if (error) throw new Error(error.message);
  }

  async setFileDownloadable(id: string, allowDownload: boolean): Promise<void> {
    const { error } = await this.database.client.request(
      `/meetings/files/${encodeURIComponent(id)}/update`,
      { allowDownload },
    );
    if (error) throw new Error(error.message);
  }

  async removeFile(id: string): Promise<void> {
    const { error } = await this.database.client.request(
      `/meetings/files/${encodeURIComponent(id)}/delete`,
      {},
    );
    if (error) throw new Error(error.message);
  }

  /** Read-only post-class report for one meeting (staff and admins only). */
  async report(slug: string): Promise<MeetingAttendanceReport> {
    const { data, error } = await this.database.client.request<MeetingAttendanceReport>(
      `/meetings/${encodeURIComponent(slug)}/report`,
    );
    if (error) throw new Error(error.message);
    if (!data) throw new Error('گزارش جلسه دریافت نشد.');
    return data;
  }

  /** Read-only list of ended class reports visible to the signed-in staff/admin. */
  async reports(): Promise<MeetingAttendanceReport[]> {
    const { data, error } = await this.database.client.request<MeetingAttendanceReport[]>(
      '/meetings/reports',
    );
    if (error) throw new Error(error.message);
    return data ?? [];
  }

  setActive(id: string, isActive: boolean) {
    return this.database.client
      .from('meetings')
      .update({ is_active: isActive, updated_at: new Date().toISOString() })
      .eq('id', id);
  }

  private async call<T>(body: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.database.client.functions.invoke(
      'roomkit-admin',
      { body },
    );

    if (error) {
      // database-js swallows the body of a non-2xx response — dig the real
      // message out so "credit ran out" doesn't surface as "Edge Function error"
      const detail = await readError(error);
      throw new Error(detail ?? error.message);
    }
    return data as T;
  }
}

async function readError(error: unknown): Promise<string | null> {
  const res = (error as { context?: Response }).context;
  if (!(res instanceof Response)) return null;
  const body = await res.json().catch(() => null);
  return body?.error ?? null;
}
