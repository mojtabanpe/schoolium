import { inject, Injectable } from '@angular/core';
import type { ApiResult } from '@schoolium/data-client';
import { DatabaseService } from '../../core/services/database.service';

export type SuggestionCategory = 'EDUCATION' | 'FACILITIES' | 'WELFARE' | 'DISCIPLINE' | 'OTHER';
export type SuggestionStatus = 'NEW' | 'IN_REVIEW' | 'ANSWERED' | 'REJECTED';

export interface Recipient {
  id: string;
  fullName: string;
  role: string;
}

export interface Suggestion {
  id: string;
  category: SuggestionCategory;
  title: string;
  body: string;
  isAnonymous: boolean;
  approvedAt: string | null;
  status: SuggestionStatus;
  response: string | null;
  createdAt: string;
  respondedAt: string | null;
  responseHours: number | null;
  /** Null for someone else's anonymous suggestion — the API strips it. */
  author: { id: string; fullName: string; role: string } | null;
  /** P9-6. Null means it was addressed to the school rather than to a person. */
  recipient: Recipient | null;
  /** This caller wrote it. */
  mine: boolean;
  /** This caller is the one expected to answer it. */
  answerable: boolean;
  handledBy?: { fullName: string } | null;
}
export interface SuggestionStats {
  total: number;
  open: number;
  answered: number;
  averageResponseHours: number | null;
  byCategory: { category: SuggestionCategory; count: number }[];
}

@Injectable({ providedIn: 'root' })
export class SuggestionsApi {
  private readonly client = inject(DatabaseService).client;

  approve(id: string) { return this.send(`/suggestions/${id}/approve`, {}); }
  list() {
    return this.get<Suggestion[]>('/suggestions');
  }
  stats() {
    return this.get<SuggestionStats>('/suggestions/stats');
  }
  /** Everyone a message may be addressed to — names and roles, nothing else. */
  recipients() {
    return this.get<Recipient[]>('/suggestions/recipients');
  }
  create(body: {
    category: SuggestionCategory;
    title: string;
    body: string;
    recipientId?: string;
  }) {
    return this.send<Suggestion>('/suggestions', body);
  }
  async handle(id: string, body: { status: SuggestionStatus; response?: string }) {
    const session = this.client.getSession();
    const response = await fetch(`${this.client.apiUrl}/suggestions/${id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(session ? { Authorization: `Bearer ${session.accessToken}` } : {}),
      },
      body: JSON.stringify(body),
    });
    const payload = (await response.json()) as Record<string, unknown>;
    if (!response.ok)
      throw new Error(String(payload['message'] ?? 'خطای ارتباط با سرور'));
    return payload as unknown as Suggestion;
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
