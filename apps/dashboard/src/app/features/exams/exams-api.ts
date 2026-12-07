import { inject, Injectable } from '@angular/core';
import type { ApiResult } from '@schoolium/data-client';
import { DatabaseService } from '../../core/services/database.service';
import type { AttachmentRow } from '../attendance/attendance-api';

export type QuestionKind = 'MULTIPLE_CHOICE' | 'FREE_RESPONSE';
export type ExamKind = 'EXAM' | 'QUIZ' | 'PRACTICE';
export type AttemptStatus = 'IN_PROGRESS' | 'SUBMITTED' | 'MARKED';

export interface QuestionOption {
  id: string;
  text: string;
}
export interface Question {
  id: string;
  bankId?: string;
  kind: QuestionKind;
  text: string;
  options: QuestionOption[] | null;
  /** Absent from every student-facing payload — the API strips it, not the UI. */
  correctOptionId?: string | null;
  answerNote?: string | null;
  topic: string | null;
  defaultPoints?: number | string;
}
export interface QuestionBank {
  id: string;
  title: string;
  description: string | null;
  _count?: { questions: number };
}
export interface Exam {
  id: string;
  kind: ExamKind;
  title: string;
  classId: string;
  /** Every class sitting the paper (a joint exam); includes `classId`. */
  classIds?: string[];
  subjectId: string | null;
  scheduledAt: string | null;
  durationMinutes: number | null;
  /** The full mark of a paper set as a file; a question paper sums its points. */
  totalPoints?: number | string | null;
  isPublished: boolean;
  _count?: { questions: number; attempts: number };
}
export interface ExamQuestion {
  id: string;
  sortOrder: number;
  points: number | string;
  question: Question;
}
export interface ExamPaper {
  exam: Exam;
  questions: ExamQuestion[];
}
export interface ExamAnswer {
  id: string;
  examQuestionId: string;
  selectedOptionId: string | null;
  text: string | null;
  score: number | string | null;
  isCorrect: boolean | null;
  comment: string | null;
  examQuestion: ExamQuestion;
}
export interface ExamAttempt {
  id: string;
  examId: string;
  studentId: string;
  status: AttemptStatus;
  submittedAt: string | null;
  score: number | string | null;
  maxScore: number | string | null;
  feedback: string | null;
  student?: { id: string; fullName: string };
  exam?: Exam;
  answers?: ExamAnswer[];
  markedPapers?: AttachmentRow[];
  /** The student's photographed answer sheet. */
  answerFiles?: AttachmentRow[];
}
export interface AttemptsView {
  exam: Exam;
  attempts: ExamAttempt[];
  absent: { id: string; fullName: string }[];
}
export interface CalendarEntry {
  id: string;
  kind: ExamKind;
  title: string;
  classId: string;
  scheduledAt: string | null;
  durationMinutes: number | null;
}

@Injectable({ providedIn: 'root' })
export class ExamsApi {
  private readonly client = inject(DatabaseService).client;

  banks() {
    return this.get<QuestionBank[]>('/exams/banks');
  }
  createBank(body: { title: string; description?: string }) {
    return this.send<QuestionBank>('/exams/banks', body);
  }
  questions(bankId: string) {
    return this.get<Question[]>(`/exams/banks/${bankId}/questions`);
  }
  addQuestion(
    bankId: string,
    body: {
      kind: QuestionKind;
      text: string;
      options?: QuestionOption[];
      correctOptionId?: string;
      topic?: string;
      defaultPoints?: number;
    },
  ) {
    return this.send<Question>(`/exams/banks/${bankId}/questions`, body);
  }

  updateQuestion(id: string, body: Parameters<ExamsApi['addQuestion']>[1]) {
    return this.send<Question>(`/exams/questions/${id}`, body, 'PUT');
  }
  deleteQuestion(id: string) {
    return this.send<{ id: string }>(`/exams/questions/${id}`, undefined, 'DELETE');
  }
  deleteBank(id: string) {
    return this.send<{ id: string; retired: boolean }>(`/exams/banks/${id}`, undefined, 'DELETE');
  }

  exams(classId?: string) {
    return this.get<Exam[]>(
      `/exams${classId ? `?classId=${encodeURIComponent(classId)}` : ''}`,
    );
  }
  createExam(body: {
    kind?: ExamKind;
    title: string;
    classIds: string[];
    subjectId?: string;
    scheduledAt?: string;
    durationMinutes?: number;
    totalPoints?: number;
    questions?: { questionId: string; points?: number }[];
  }) {
    return this.send<Exam>('/exams', body);
  }
  paper(examId: string) {
    return this.get<ExamPaper>(`/exams/${examId}`);
  }
  setQuestions(
    examId: string,
    questions: { questionId: string; points?: number }[],
  ) {
    return this.send<ExamPaper>(`/exams/${examId}/questions`, { questions }, 'PUT');
  }
  publish(examId: string) {
    return this.send<Exam>(`/exams/${examId}/publish`, {});
  }
  deleteExam(examId: string) {
    return this.send<{ id: string; attempts: number }>(`/exams/${examId}`, undefined, 'DELETE');
  }
  attempts(examId: string) {
    return this.get<AttemptsView>(`/exams/${examId}/attempts`);
  }
  calendar() {
    return this.get<CalendarEntry[]>('/exams/calendar');
  }

  startAttempt(examId: string) {
    return this.send<ExamAttempt>(`/exams/${examId}/attempts`, {});
  }
  submitAttempt(
    examId: string,
    answers: { examQuestionId: string; selectedOptionId?: string; text?: string }[],
  ) {
    return this.send<ExamAttempt>(`/exams/${examId}/attempts/submit`, { answers });
  }
  myAttempts() {
    return this.get<ExamAttempt[]>('/exams/attempts/mine');
  }
  attempt(attemptId: string) {
    return this.get<ExamAttempt>(`/exams/attempts/${attemptId}`);
  }
  markAttempt(
    attemptId: string,
    body: {
      answers?: { answerId: string; score: number; comment?: string }[];
      /** The whole mark of a paper set as a file. */
      score?: number;
      feedback?: string;
    },
  ) {
    return this.send<ExamAttempt>(`/exams/attempts/${attemptId}/mark`, body, 'PUT');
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
