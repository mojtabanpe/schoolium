import { inject, Injectable } from '@angular/core';
import type { ApiResult } from '@schoolium/data-client';
import { DatabaseService } from '../../core/services/database.service';
import type { AttachmentRow } from '../attendance/attendance-api';

export interface AssignmentRecord {
  id: string;
  classId: string;
  subjectId: string | null;
  teacherId: string | null;
  title: string;
  dueDate: string | null;
}
export interface CriterionScore {
  criterionId: string;
  score: number | string;
  comment: string | null;
}
export interface SubmissionGrade {
  id: string;
  kind: 'SIMPLE' | 'RUBRIC';
  score: number | string;
  maxScore: number | string;
  feedback: string | null;
  criteria: CriterionScore[];
  gradedBy?: { fullName: string };
}
export interface Submission {
  id: string;
  assignmentId: string;
  studentId: string;
  text: string | null;
  isLate: boolean;
  submittedAt: string;
  attachments: AttachmentRow[];
  grade: SubmissionGrade | null;
  student?: { id: string; fullName: string };
}
export interface RubricCriterion {
  id: string;
  title: string;
  description: string | null;
  maxScore: number | string;
  sortOrder: number;
}
export interface Rubric {
  id: string;
  title: string;
  description: string | null;
  isActive: boolean;
  criteria: RubricCriterion[];
}
export interface SubmissionsView {
  assignment: AssignmentRecord;
  rubric: Rubric | null;
  submissions: Submission[];
  missing: { id: string; fullName: string }[];
}
export interface MyAssignment {
  assignment: AssignmentRecord;
  student: { id: string; fullName: string };
  submission: Submission | null;
  overdue: boolean;
}
export interface AssignmentReport {
  assignments: {
    assignmentId: string;
    title: string;
    classId: string;
    dueDate: string | null;
    expected: number;
    submitted: number;
    late: number;
    graded: number;
    missing: number;
    averagePercent: number | null;
  }[];
  students: {
    studentId: string;
    studentName: string;
    expected: number;
    submitted: number;
    late: number;
    graded: number;
    averagePercent: number | null;
  }[];
}

@Injectable({ providedIn: 'root' })
export class AssignmentsApi {
  private readonly client = inject(DatabaseService).client;

  mine() {
    return this.get<MyAssignment[]>('/assignments/mine');
  }
  submissions(assignmentId: string) {
    return this.get<SubmissionsView>(`/assignments/${assignmentId}/submissions`);
  }
  submit(
    assignmentId: string,
    body: {
      text?: string;
      attachments?: {
        url: string;
        fileName: string;
        mimeType?: string;
        sizeBytes?: number;
      }[];
    },
  ) {
    return this.send<Submission>(
      `/assignments/${assignmentId}/submissions`,
      body,
    );
  }
  grade(
    submissionId: string,
    body: {
      score?: number;
      maxScore?: number;
      feedback?: string;
      criteria?: { criterionId: string; score: number; comment?: string }[];
    },
  ) {
    return this.send<SubmissionGrade>(
      `/assignments/submissions/${submissionId}/grade`,
      body,
      'PUT',
    );
  }
  rubrics() {
    return this.get<Rubric[]>('/assignments/rubrics');
  }
  createRubric(body: {
    title: string;
    description?: string;
    criteria: { title: string; maxScore: number; sortOrder: number }[];
  }) {
    return this.send<Rubric>('/assignments/rubrics', body);
  }
  /**
   * P13-6. «حذف» on the screen, a retirement in the database: a mark already given
   * under this rubric still points at its criteria, so the row stays and leaves the
   * list. `DELETE /assignments/rubrics/:id` is the office's (`@Roles(ADMIN)`).
   */
  deleteRubric(rubricId: string) {
    return this.send(`/assignments/rubrics/${rubricId}`, undefined, 'DELETE');
  }
  attachRubric(assignmentId: string, rubricId: string) {
    return this.send(`/assignments/${assignmentId}/rubric`, { rubricId }, 'PUT');
  }
  report(classId?: string) {
    return this.get<AssignmentReport>(
      `/assignments/report${classId ? `?classId=${encodeURIComponent(classId)}` : ''}`,
    );
  }

  private async get<T>(path: string): Promise<T> {
    return this.unwrap(await this.client.request<T>(path));
  }
  private async send<T = unknown>(
    path: string,
    body: unknown,
    method: 'POST' | 'PUT' | 'DELETE' = 'POST',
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
      body: body === undefined ? undefined : JSON.stringify(body),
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
