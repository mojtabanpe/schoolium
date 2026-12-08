import { Injectable, inject } from '@angular/core';
import type {
  MeetingAttendanceReport,
  MeetingChatMode,
  MeetingJoinGrant,
  MeetingRole,
} from '@schoolium/models';
import { environment } from '../../environments/environment';
import type { ModerationAction } from './live-room.service';
import { SessionService } from './session.service';

export type { MeetingChatMode, MeetingRole };
export type JoinGrant = MeetingJoinGrant;

export interface MeetingAttendanceStudent {
  id: string;
  fullName: string;
  minutes: number;
  status: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
  online?: boolean;
}
export interface MeetingAttendancePeriod {
  id: string;
  name: string;
}

export interface ChatHistoryLine {
  id: string;
  identity: string;
  from: string;
  text: string;
  at: string;
}

/** thrown for 402 so the UI can say "credit ran out" instead of "something broke" */
export class OutOfCreditError extends Error {}

/**
 * The only thing standing between the browser and RoomKit. The API key never
 * comes near here — the NestJS API decides who you are (JWT for a student or
 * teacher, passcode for a guest) and mints a short-lived token scoped to one
 * room, one participant, and one set of permissions.
 */
@Injectable({ providedIn: 'root' })
export class JoinService {
  private readonly session = inject(SessionService);

  async join(
    slug: string,
    passcode: string,
    displayName: string,
  ): Promise<JoinGrant> {
    const body = await this.post('/meetings/join', {
      slug,
      passcode,
      displayName,
    });
    return body as unknown as JoinGrant;
  }

  /** The saved transcript, so someone who joins late is not staring at an empty panel. */
  async history(slug: string, sessionId: string): Promise<ChatHistoryLine[]> {
    const body = await this.post(
      `/meetings/${encodeURIComponent(slug)}/messages/list`,
      { sessionId },
    );
    return Array.isArray(body) ? (body as ChatHistoryLine[]) : [];
  }

  /** What the teacher has allowed us to send, as the API stores it — `null` is everything. */
  async myGrant(
    slug: string,
    sessionId: string,
  ): Promise<string[] | null | undefined> {
    const body = await this.post(
      `/meetings/${encodeURIComponent(slug)}/grant`,
      { sessionId },
    );
    const sources = body['sources'];
    return Array.isArray(sources)
      ? sources.map(String)
      : sources === null
        ? null
        : undefined;
  }

  /** The identities of the meeting's teachers — their tiles lead the stage. */
  async hosts(slug: string, sessionId: string): Promise<string[]> {
    const body = await this.post(
      `/meetings/${encodeURIComponent(slug)}/hosts`,
      { sessionId },
    );
    return Array.isArray(body) ? body.map(String) : [];
  }

  async saveMessage(
    slug: string,
    sessionId: string,
    text: string,
  ): Promise<string | null> {
    const body = await this.post(
      `/meetings/${encodeURIComponent(slug)}/messages`,
      { sessionId, text },
    );
    return typeof body['id'] === 'string' ? body['id'] : null;
  }

  async attendancePreview(slug: string, periodId?: string) {
    return this.post(
      `/meetings/${encodeURIComponent(slug)}/attendance/preview`,
      { periodId },
    ) as unknown as Promise<{
      students: MeetingAttendanceStudent[];
      periods: MeetingAttendancePeriod[] | null;
    }>;
  }

  async syncAttendance(
    slug: string,
    records: {
      studentId: string;
      status: MeetingAttendanceStudent['status'];
    }[],
    periodId?: string,
  ) {
    return this.post(`/meetings/${encodeURIComponent(slug)}/attendance`, {
      records,
      periodId,
    }) as Promise<{ students: number; present: number }>;
  }

  /** Read-only post-class summary (staff and admins only). */
  async classReport(slug: string): Promise<MeetingAttendanceReport> {
    return (await this.get(
      `/meetings/${encodeURIComponent(slug)}/report`,
    )) as MeetingAttendanceReport;
  }

  /** Host-only soft delete. */
  async deleteMessage(id: string): Promise<void> {
    await this.post(`/meetings/messages/${encodeURIComponent(id)}/delete`, {});
  }

  /**
   * Host-only. `reconnect` is true when the API could not change the student's
   * grant live, and the student has to rejoin to pick it up.
   */
  async moderate(
    slug: string,
    identity: string,
    action: ModerationAction,
  ): Promise<{ reconnect: boolean }> {
    const body = await this.post(
      `/meetings/${encodeURIComponent(slug)}/moderate`,
      { identity, action },
    );
    return { reconnect: body['reconnect'] === true };
  }

  /** Host-only: identities banned from this meeting, with their last display name. */
  async banned(
    slug: string,
  ): Promise<{ identity: string; displayName: string }[]> {
    const body = await this.get(`/meetings/${encodeURIComponent(slug)}/banned`);
    return Array.isArray(body)
      ? (body as { identity: string; displayName: string }[])
      : [];
  }

  /** Host-only: allow a previously kicked/banned participant back into the meeting. */
  async unban(slug: string, identity: string): Promise<void> {
    await this.post(`/meetings/${encodeURIComponent(slug)}/unban`, {
      identity,
    });
  }

  /**
   * Fire-and-forget quality beacon (every 30s while in the room). Skipped when
   * there is no logged-in user (guest) so the browser never hits the JWT guard.
   */
  quality(slug: string, report: Record<string, unknown>): void {
    if (!this.session.user() || !this.session.accessToken()) return;
    void this.post(
      `/meetings/${encodeURIComponent(slug)}/quality`,
      report,
    ).catch(() => undefined);
  }

  /**
   * Closes the attendance row. Called on an explicit leave and, best effort, on
   * `pagehide` — a closed laptop never gets here, which is why the API also
   * treats an old open row as ended. `release` hands back the teacher's grant
   * on a deliberate leave; a rejoin keeps it.
   */
  async endSession(sessionId: string, release = false): Promise<void> {
    await this.post(
      `/meetings/sessions/${encodeURIComponent(sessionId)}/leave`,
      { release },
    ).catch(() => undefined);
  }

  /** Fire-and-forget variant that survives the tab closing. */
  endSessionBeacon(sessionId: string): void {
    const url = `${environment.apiUrl}/meetings/sessions/${encodeURIComponent(sessionId)}/leave`;
    // sendBeacon cannot carry an Authorization header; the API only needs the
    // session id, and the row is already tied to whoever opened it.
    if (!navigator.sendBeacon?.(url, new Blob([], { type: 'text/plain' }))) {
      void this.endSession(sessionId);
    }
  }

  private async get(path: string): Promise<unknown> {
    return this.request('GET', path);
  }

  private async post(
    path: string,
    payload: unknown,
  ): Promise<Record<string, unknown>> {
    return (await this.request('POST', path, payload)) as Record<
      string,
      unknown
    >;
  }

  private async request(
    method: 'GET' | 'POST',
    path: string,
    payload?: unknown,
  ): Promise<unknown> {
    const send = async (forceRefresh: boolean) => {
      const headers: Record<string, string> = {};
      if (method === 'POST') headers['Content-Type'] = 'application/json';
      const token = await this.session.freshAccessToken(forceRefresh);
      if (token) headers['Authorization'] = `Bearer ${token}`;

      return fetch(`${environment.apiUrl}${path}`, {
        method,
        headers,
        ...(method === 'POST' ? { body: JSON.stringify(payload) } : {}),
      });
    };

    let res = await send(false);
    if (res.status === 401 && this.session.accessToken()) {
      res = await send(true);
    }

    const body = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (res.status === 402) {
      throw new OutOfCreditError(
        String(
          body['message'] ?? body['error'] ?? 'اعتبار سرویس تمام شده است.',
        ),
      );
    }
    if (!res.ok) {
      throw new Error(
        String(
          body['message'] ?? body['error'] ?? 'اتصال به سرویس جلسات ممکن نشد.',
        ),
      );
    }
    return body;
  }
}
