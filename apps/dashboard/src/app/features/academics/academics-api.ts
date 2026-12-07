import { inject, Injectable } from '@angular/core';
import type { ApiResult } from '@schoolium/data-client';
import { DatabaseService } from '../../core/services/database.service';

export interface SchoolPeriodRef {
  id: string;
  name: string;
  sortOrder: number;
  startMinute: number;
  endMinute: number;
}
export interface ScheduleEntry {
  id: string;
  classId: string;
  weekday: number;
  periodId: string;
  subjectId: string | null;
  /** resolved by the API — families cannot read the subject list */
  subjectName?: string | null;
  teacherId: string | null;
  /** resolved by the API on a teacher's own week, so they need not read the class list */
  className?: string | null;
  note: string | null;
  period: SchoolPeriodRef;
  teacher: { id: string; fullName: string } | null;
}
/** One grade as a family reads it — names resolved by the API, which they cannot query. */
export interface FamilyGrade {
  id: string;
  student_id: string;
  student_name: string | null;
  subject_id: string;
  subject_name: string | null;
  class_id: string | null;
  term: string;
  month?: string;
  assessment_slot?: number;
  score: number;
  note: string | null;
  created_at: string;
}

/** P9-9. One subject on a class's curriculum, with its teacher. */
export interface ClassSubject {
  id: string;
  classId: string;
  subjectId: string;
  subjectName: string | null;
  teacherId: string | null;
  weeklyHours: number | null;
  note: string | null;
  teacher: { id: string; fullName: string } | null;
}
export interface SubjectUsage {
  curriculum: number;
  schedule: number;
  exams: number;
  records: number;
  total: number;
}

export interface ReportCard {
  student: { id: string; fullName: string };
  academicYear: string | null;
  subjects: {
    subjectId: string;
    subjectName?: string | null;
    terms: { term: string; score: number }[];
    termAverage: number | null;
    examAveragePercent: number | null;
    examCount: number;
  }[];
  months: { month: string; count: number; averagePercent: number }[];
  assignments: { total: number; late: number; graded: number; averagePercent: number | null };
  exams: { marked: number; averagePercent: number | null };
}
export interface ProgressPoint {
  month: string;
  source: 'exam' | 'assignment';
  title: string;
  percent: number;
  at: string;
}
export interface Progress {
  points: ProgressPoint[];
  months: { month: string; count: number; averagePercent: number }[];
}
export interface Upcoming {
  assignments: {
    id: string;
    classId: string;
    title: string;
    dueDate: string | null;
    pendingFor: string[];
  }[];
  exams: {
    id: string;
    kind: 'EXAM' | 'QUIZ' | 'PRACTICE';
    title: string;
    classId: string;
    scheduledAt: string | null;
    durationMinutes: number | null;
  }[];
}

@Injectable({ providedIn: 'root' })
export class AcademicsApi {
  private readonly client = inject(DatabaseService).client;

  repositoryClasses() { return this.get<{ id: string; name: string }[]>('/academics/repository/classes'); }
  /** A teacher's own classes — homeroom, timetable or curriculum. */
  myClasses() { return this.get<{ id: string; name: string }[]>('/academics/classes/mine'); }

  schedule(classId?: string) {
    return this.get<ScheduleEntry[]>(
      `/academics/schedule${classId ? `?classId=${encodeURIComponent(classId)}` : ''}`,
    );
  }
  mySchedule() {
    return this.get<ScheduleEntry[]>('/academics/schedule/mine');
  }
  replaceSchedule(
    classId: string,
    entries: {
      weekday: number;
      periodId: string;
      subjectId?: string;
      teacherId?: string;
      note?: string;
    }[],
  ) {
    return this.send<ScheduleEntry[]>(
      `/academics/schedule/${classId}`,
      { entries },
      'PUT',
    );
  }
  curriculum(classId?: string) {
    return this.get<ClassSubject[]>(
      `/academics/curriculum${classId ? `?classId=${encodeURIComponent(classId)}` : ''}`,
    );
  }
  /** A student's own grades, or a parent's children's. */
  myGrades() {
    return this.get<FamilyGrade[]>('/academics/grades/mine');
  }
  myCurriculum() {
    return this.get<ClassSubject[]>('/academics/curriculum/mine');
  }
  replaceCurriculum(
    classId: string,
    subjects: { subjectId: string; teacherId?: string; weeklyHours?: number; note?: string }[],
  ) {
    return this.send<ClassSubject[]>(`/academics/curriculum/${classId}`, { subjects }, 'PUT');
  }
  subjectUsage(subjectId: string) {
    return this.get<SubjectUsage>(`/academics/subjects/${subjectId}/usage`);
  }
  reportCard(studentId: string, academicYear?: string) {
    return this.get<ReportCard>(
      `/academics/report-card/${studentId}${academicYear ? `?academicYear=${encodeURIComponent(academicYear)}` : ''}`,
    );
  }
  progress(studentId: string) {
    return this.get<Progress>(`/academics/progress/${studentId}`);
  }
  upcoming() {
    return this.get<Upcoming>('/academics/upcoming');
  }

  private async get<T>(path: string): Promise<T> {
    return this.unwrap(await this.client.request<T>(path));
  }
  private async send<T = unknown>(
    path: string,
    body: unknown,
    method: 'POST' | 'PUT' = 'POST',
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
