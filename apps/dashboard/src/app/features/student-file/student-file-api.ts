import { inject, Injectable } from '@angular/core';
import type { ApiResult } from '@schoolium/data-client';
import { DatabaseService } from '../../core/services/database.service';
import type { AttachmentRow } from '../attendance/attendance-api';

export type EnrollmentEventKind =
  | 'ENROLLED'
  | 'TRANSFERRED_IN'
  | 'TRANSFERRED_OUT'
  | 'PROMOTED'
  | 'GRADUATED'
  | 'WITHDRAWN';

export interface StudentProfile {
  nationalId: string | null;
  birthDate: string | null;
  birthPlace: string | null;
  address: string | null;
  postalCode: string | null;
  fatherName: string | null;
  fatherPhone: string | null;
  fatherJob: string | null;
  motherName: string | null;
  motherPhone: string | null;
  motherJob: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  emergencyRelation: string | null;
  bloodType: string | null;
  allergies: string | null;
  chronicConditions: string | null;
  medications: string | null;
  healthNote: string | null;
  insuranceNumber: string | null;
}
export interface EnrollmentEvent {
  id: string;
  kind: EnrollmentEventKind;
  academicYear: string | null;
  otherSchool: string | null;
  occurredOn: string;
  note: string | null;
}
export interface StudentFile {
  student: { id: string; fullName: string; email: string; phone: string | null };
  profile: StudentProfile | null;
  history: EnrollmentEvent[];
  documents: AttachmentRow[];
  attendance: { total: number; present: number; absent: number; late: number; excused: number };
  academic: {
    examsMarked: number;
    examAveragePercent: number | null;
    assignmentsSubmitted: number;
    assignmentsLate: number;
    assignmentAveragePercent: number | null;
  };
  behavior: { id: string; kind: string; title: string; occurredOn: string; severity: number }[];
  risk: { score: number; band: string } | null;
  finance: { billed: number; paid: number; outstanding: number; invoices: number };
  activities: { id: string; status: string; activity: { title: string; startsAt: string } }[];
  consents: { id: string; status: string; signedName: string | null; activity: { title: string } }[];
}

@Injectable({ providedIn: 'root' })
export class StudentFileApi {
  private readonly client = inject(DatabaseService).client;

  file(studentId: string) {
    return this.get<StudentFile>(`/student-file/${studentId}`);
  }
  saveProfile(studentId: string, body: Partial<StudentProfile>) {
    return this.write<StudentProfile>(`/student-file/${studentId}/profile`, body, 'PUT');
  }
  addEvent(
    studentId: string,
    body: { kind: EnrollmentEventKind; occurredOn: string; academicYear?: string; otherSchool?: string; note?: string },
  ) {
    return this.send<EnrollmentEvent>(`/student-file/${studentId}/history`, body);
  }

  private async get<T>(path: string): Promise<T> {
    return this.unwrap(await this.client.request<T>(path));
  }
  private async send<T>(path: string, body: unknown): Promise<T> {
    return this.unwrap(await this.client.request<T>(path, body));
  }
  private async write<T>(path: string, body: unknown, method: 'PUT'): Promise<T> {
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
