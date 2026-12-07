import { inject, Injectable } from '@angular/core';
import type { ApiResult } from '@schoolium/data-client';
import { DatabaseService } from '../../core/services/database.service';

export type AttendanceState = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
/** `ENTRY` is the school's entry window: roll-called, but not a lesson. */
export type PeriodKind = 'ENTRY' | 'CLASS';
export interface SchoolPeriod {
  id: string;
  name: string;
  sortOrder: number;
  startMinute: number;
  endMinute: number;
  kind: PeriodKind;
  isActive: boolean;
}
export interface AttendanceEntry {
  id: string;
  studentId: string;
  status: AttendanceState;
  note: string | null;
  student: { id: string; fullName: string };
  excuse?: AbsenceExcuse | null;
}
export interface AttendanceSession {
  id: string;
  classId: string;
  /** resolved by the API — families cannot read the class list */
  className?: string | null;
  date: string;
  period: SchoolPeriod;
  records: AttendanceEntry[];
  /** P14-4. The teacher the register is filed under, and who submitted it. */
  teacher?: { id: string; fullName: string } | null;
  createdBy?: { id: string; fullName: string } | null;
}
export interface AttachmentRow {
  id: string;
  url: string | null;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number | null;
}
export interface AbsenceExcuse {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reason: string;
  attachments: AttachmentRow[];
  decisionNote: string | null;
  record: AttendanceEntry & { session: AttendanceSession };
  submittedBy?: { fullName: string };
  reviewedBy?: { fullName: string } | null;
}
export interface AttendanceSettings {
  monthlyAbsenceThreshold: number;
  morningCutoffMinute: number;
}
export interface AttendanceAnalytics {
  classId: string;
  periodId: string;
  periodName: string;
  weekday: number;
  absent: number;
  late: number;
  total: number;
}
export interface AttendanceRisk {
  studentId: string;
  studentName: string;
  count: number;
}
export interface AttendanceAnalyticsResponse {
  groups: AttendanceAnalytics[];
  atRisk: AttendanceRisk[];
  threshold: number;
  monthKey: string;
}
export interface AttendanceReportFilter {
  from?: string;
  to?: string;
  classId?: string;
  periodId?: string;
  status?: 'ABSENT' | 'LATE' | 'EXCUSED';
  search?: string;
}
export interface AttendanceReportPeriodBreakdown {
  periodId: string;
  periodName: string;
  absent: number;
  late: number;
  excused: number;
}
export interface AttendanceReportStudentRow {
  studentId: string;
  studentName: string;
  classId: string;
  className: string;
  absent: number;
  late: number;
  excused: number;
  present: number;
  total: number;
  periods: AttendanceReportPeriodBreakdown[];
}
export interface AttendanceReportClassPeriodRow {
  classId: string;
  className: string;
  periodId: string;
  periodName: string;
  sessions: number;
  present: number;
  absent: number;
  late: number;
  excused: number;
  total: number;
}
export interface AttendanceReportResponse {
  from: string;
  to: string;
  totals: {
    sessions: number;
    students: number;
    present: number;
    absent: number;
    late: number;
    excused: number;
  };
  byClassPeriod: AttendanceReportClassPeriodRow[];
  byStudent: AttendanceReportStudentRow[];
}
export type ParentMeetingState =
  | 'REQUESTED'
  | 'SCHEDULED'
  | 'HELD'
  | 'NOT_HELD'
  | 'CANCELLED';
export interface ParentMeeting {
  id: string;
  monthKey: string;
  absenceCount: number;
  threshold: number;
  status: ParentMeetingState;
  scheduledAt: string | null;
  location: string | null;
  minutes: string | null;
  student: { id: string; fullName: string };
  parent: { id: string; fullName: string } | null;
  handledBy: { fullName: string } | null;
}

@Injectable({ providedIn: 'root' })
export class AttendanceApi {
  private readonly client = inject(DatabaseService).client;

  periods() {
    return this.get<SchoolPeriod[]>('/attendance/periods');
  }
  savePeriods(periods: (Omit<SchoolPeriod, 'id'> | SchoolPeriod)[]) {
    return this.send<SchoolPeriod[]>('/attendance/periods', { periods }, 'PUT');
  }
  settings() {
    return this.get<AttendanceSettings>('/attendance/settings');
  }
  saveSettings(settings: AttendanceSettings) {
    return this.send<AttendanceSettings>(
      '/attendance/settings',
      settings,
      'PUT',
    );
  }
  sessions(classId?: string, date?: string) {
    const params = new URLSearchParams();
    if (classId) params.set('classId', classId);
    if (date) params.set('date', date);
    return this.get<AttendanceSession[]>(`/attendance/sessions?${params}`);
  }
  rollCall(body: {
    classId: string;
    periodId: string;
    date: string;
    records: { studentId: string; status: AttendanceState; note?: string }[];
  }) {
    return this.send<AttendanceSession>('/attendance/roll-call', body);
  }
  excuses() {
    return this.get<AbsenceExcuse[]>('/attendance/excuses');
  }
  submitExcuse(
    recordId: string,
    reason: string,
    attachments: {
      url: string;
      fileName: string;
      mimeType?: string;
      sizeBytes?: number;
    }[] = [],
  ) {
    return this.send(`/attendance/records/${recordId}/excuse`, {
      reason,
      attachments,
    });
  }
  reviewExcuse(
    id: string,
    status: 'APPROVED' | 'REJECTED',
    decisionNote?: string,
  ) {
    return this.send(
      `/attendance/excuses/${id}/review`,
      { status, decisionNote },
      'PATCH',
    );
  }
  /** The office excuses a record directly (P12-6), approving any pending request. */
  excuseRecord(recordId: string, note?: string) {
    return this.send(`/attendance/records/${recordId}/excused`, { note });
  }
  deleteExcuse(id: string, restoreStatus?: 'ABSENT' | 'LATE') {
    return this.send(`/attendance/excuses/${id}`, { restoreStatus }, 'DELETE');
  }
  analytics(month?: string) {
    return this.get<AttendanceAnalyticsResponse>(
      `/attendance/analytics${month ? `?month=${encodeURIComponent(month)}` : ''}`,
    );
  }
  report(filter: AttendanceReportFilter = {}) {
    const params = new URLSearchParams();
    if (filter.from) params.set('from', filter.from);
    if (filter.to) params.set('to', filter.to);
    if (filter.classId) params.set('classId', filter.classId);
    if (filter.periodId) params.set('periodId', filter.periodId);
    if (filter.status) params.set('status', filter.status);
    if (filter.search?.trim()) params.set('search', filter.search.trim());
    const qs = params.toString();
    return this.get<AttendanceReportResponse>(
      `/attendance/report${qs ? `?${qs}` : ''}`,
    );
  }

  parentMeetings(status?: ParentMeetingState) {
    return this.get<ParentMeeting[]>(
      `/attendance/parent-meetings${status ? `?status=${status}` : ''}`,
    );
  }
  generateParentMeetings(month?: string) {
    return this.send<{ created: number; updated: number; monthKey: string }>(
      `/attendance/parent-meetings/generate${month ? `?month=${encodeURIComponent(month)}` : ''}`,
      {},
    );
  }
  updateParentMeeting(
    id: string,
    body: {
      status?: ParentMeetingState;
      scheduledAt?: string;
      location?: string;
      minutes?: string;
    },
  ) {
    return this.send<ParentMeeting>(
      `/attendance/parent-meetings/${id}`,
      body,
      'PATCH',
    );
  }

  private async get<T>(path: string): Promise<T> {
    return this.unwrap(await this.client.request<T>(path));
  }
  private async send<T = unknown>(
    path: string,
    body: unknown,
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'POST',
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
