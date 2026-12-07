import { inject, Injectable } from '@angular/core';
import type { ApiResult } from '@schoolium/data-client';
import { DatabaseService } from '../../core/services/database.service';

export type BehaviorKind = 'DISCIPLINARY' | 'ACADEMIC' | 'WELLBEING';

export interface BehaviorReport {
  id: string;
  studentId: string;
  kind: BehaviorKind;
  title: string;
  body: string;
  severity: number;
  occurredOn: string;
  sharedAt: string | null;
  acknowledgedAt: string | null;
  student?: { id: string; fullName: string };
  reportedBy?: { id: string; fullName: string };
}

@Injectable({ providedIn: 'root' })
export class BehaviorApi {
  private readonly client = inject(DatabaseService).client;

  list(studentId?: string) {
    return this.get<BehaviorReport[]>(
      `/behavior${studentId ? `?studentId=${encodeURIComponent(studentId)}` : ''}`,
    );
  }
  create(body: {
    studentId: string;
    kind: BehaviorKind;
    title: string;
    body: string;
    severity?: number;
    occurredOn: string;
  }) {
    return this.send<BehaviorReport>('/behavior', body);
  }
  share(id: string) {
    return this.send<BehaviorReport>(`/behavior/${id}/share`, {});
  }
  acknowledge(id: string) {
    return this.send<BehaviorReport>(`/behavior/${id}/acknowledge`, {}, 'PATCH');
  }
  async remove(id: string) {
    const session = this.client.getSession();
    const response = await fetch(`${this.client.apiUrl}/behavior/${id}`, {
      method: 'DELETE',
      headers: session ? { Authorization: `Bearer ${session.accessToken}` } : {},
    });
    if (!response.ok) throw new Error('حذف گزارش ممکن نشد');
  }

  private async get<T>(path: string): Promise<T> {
    return this.unwrap(await this.client.request<T>(path));
  }
  private async send<T = unknown>(
    path: string,
    body: unknown,
    method: 'POST' | 'PATCH' = 'POST',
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
