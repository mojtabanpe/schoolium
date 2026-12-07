import { inject, Injectable } from '@angular/core';
import type { ApiResult } from '@schoolium/data-client';
import { DatabaseService } from '../../core/services/database.service';

export type AppointmentStatus =
  | 'REQUESTED'
  | 'CONFIRMED'
  | 'CANCELLED'
  | 'COMPLETED'
  | 'NO_SHOW';

export interface Counselor {
  id: string;
  fullName: string;
}
export interface AvailabilitySlot {
  id: string;
  counselorId: string;
  weekday: number;
  startMinute: number;
  endMinute: number;
  slotMinutes: number;
  counselor?: Counselor;
}
export interface OpenSlot {
  startsAt: string;
  endsAt: string;
}
export interface Appointment {
  id: string;
  counselorId: string;
  studentId: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  topic: string | null;
  /** Null unless the caller is the counsellor — the API blanks it, not the UI. */
  privateNote: string | null;
  counselor?: Counselor;
  student?: { id: string; fullName: string };
}
export interface ThreadMessage {
  id: string;
  senderId: string;
  body: string;
  createdAt: string;
  readAt: string | null;
  sender?: { id: string; fullName: string };
}
export interface Thread {
  id: string;
  subject: string;
  isClosed: boolean;
  updatedAt: string;
  counselor?: Counselor;
  student?: { id: string; fullName: string };
  messages?: ThreadMessage[];
  _count?: { messages: number };
}

@Injectable({ providedIn: 'root' })
export class CounselingApi {
  private readonly client = inject(DatabaseService).client;

  counselors() {
    return this.get<Counselor[]>('/counseling/counselors');
  }
  availability(counselorId?: string) {
    return this.get<AvailabilitySlot[]>(
      `/counseling/availability${counselorId ? `?counselorId=${counselorId}` : ''}`,
    );
  }
  replaceAvailability(
    slots: { weekday: number; startMinute: number; endMinute: number; slotMinutes?: number }[],
  ) {
    return this.send<AvailabilitySlot[]>('/counseling/availability', { slots }, 'PUT');
  }
  slots(counselorId: string) {
    return this.get<OpenSlot[]>(`/counseling/slots/${counselorId}`);
  }
  appointments() {
    return this.get<Appointment[]>('/counseling/appointments');
  }
  book(body: { counselorId: string; studentId: string; startsAt: string; topic?: string }) {
    return this.send<Appointment>('/counseling/appointments', body);
  }
  updateAppointment(id: string, body: { status: AppointmentStatus; privateNote?: string }) {
    return this.send<Appointment>(`/counseling/appointments/${id}`, body, 'PATCH');
  }
  threads() {
    return this.get<Thread[]>('/counseling/threads');
  }
  thread(id: string) {
    return this.get<Thread>(`/counseling/threads/${id}`);
  }
  openThread(body: { counselorId: string; studentId: string; subject: string; body: string }) {
    return this.send<Thread>('/counseling/threads', body);
  }
  reply(threadId: string, body: string) {
    return this.send<ThreadMessage>(`/counseling/threads/${threadId}/messages`, { body });
  }
  closeThread(threadId: string) {
    return this.send<Thread>(`/counseling/threads/${threadId}/close`, {}, 'PATCH');
  }

  private async get<T>(path: string): Promise<T> {
    return this.unwrap(await this.client.request<T>(path));
  }
  private async send<T = unknown>(
    path: string,
    body: unknown,
    method: 'POST' | 'PUT' | 'PATCH' = 'POST',
  ): Promise<T> {
    if (method === 'POST')
      return this.unwrap(await this.client.request<T>(path, body));
    const session = this.client.getSession();
    const response = await fetch(`${this.client.apiUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(session ? { Authorization: `Bearer ${session.accessToken}` } : {}),
      },
      body: JSON.stringify(body),
    });
    const payload = (await response.json()) as Record<string, unknown>;
    if (!response.ok)
      throw new Error(String(payload['message'] ?? 'خطای ارتباط با سرور'));
    return payload as T;
  }
  private unwrap<T>(result: ApiResult<T>): T {
    if (result.error || result.data === null)
      throw new Error(result.error?.message ?? 'پاسخ نامعتبر');
    return result.data;
  }
}
