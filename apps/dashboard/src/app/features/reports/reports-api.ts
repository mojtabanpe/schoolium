import { inject, Injectable } from '@angular/core';
import type { ApiResult } from '@schoolium/data-client';
import { DatabaseService } from '../../core/services/database.service';

export interface SubjectDifficulty {
  subjects: {
    subjectId: string;
    subjectName: string;
    averagePercent: number;
    sampleSize: number;
    failingShare: number;
  }[];
  needsReinforcement: {
    subjectId: string;
    subjectName: string;
    classId: string;
    className: string;
    averagePercent: number;
    sampleSize: number;
    gapToSubjectMean: number;
  }[];
}
export interface Comparison {
  classes: {
    classId: string;
    className: string;
    averagePercent: number;
    sampleSize: number;
    attendanceRate: number | null;
  }[];
  subjects: { subjectId: string; subjectName: string; averagePercent: number; sampleSize: number }[];
  teachers: { teacherId: string; teacherName: string; averagePercent: number; sampleSize: number }[];
}
export interface TeacherPerformance {
  teacherId: string;
  teacherName: string;
  classes: string[];
  averagePercent: number;
  resultCount: number;
  rollCallSessions: number;
  presenceRate: number | null;
  markedSubmissions: number;
  unmarkedExamPapers: number;
}
export interface RiskRow {
  studentId: string;
  score: number;
  band: 'LOW' | 'MEDIUM' | 'HIGH';
  previousScore: number | null;
  trend: number | null;
  computedAt: string;
  factors: {
    absenceRate: number;
    monthlyAbsences: number;
    gradeTrend: number;
    recentAverage: number | null;
    assignmentCompletion: number;
    behaviorFlags: number;
  };
  student: { id: string; fullName: string };
}

@Injectable({ providedIn: 'root' })
export class ReportsApi {
  private readonly client = inject(DatabaseService).client;

  subjectDifficulty() {
    return this.get<SubjectDifficulty>('/analytics/subject-difficulty');
  }
  comparison(month?: string) {
    return this.get<Comparison>(
      `/analytics/comparison${month ? `?month=${encodeURIComponent(month)}` : ''}`,
    );
  }
  teachers() {
    return this.get<TeacherPerformance[]>('/analytics/teachers');
  }
  risk() {
    return this.get<RiskRow[]>('/analytics/risk');
  }
  recomputeRisk() {
    return this.send<{ scored: number; alerted: number; high: number }>(
      '/analytics/risk/recompute',
      {},
    );
  }

  private async get<T>(path: string): Promise<T> {
    return this.unwrap(await this.client.request<T>(path));
  }
  private async send<T>(path: string, body: unknown): Promise<T> {
    return this.unwrap(await this.client.request<T>(path, body));
  }
  private unwrap<T>(result: ApiResult<T>): T {
    if (result.error || result.data === null)
      throw new Error(result.error?.message ?? 'پاسخ نامعتبر');
    return result.data;
  }
}
