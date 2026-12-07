import { inject, Injectable } from '@angular/core';
import type { ApiResult } from '@schoolium/data-client';
import { DatabaseService } from '../../core/services/database.service';

export type ActivityKind = 'COMPETITION' | 'TRIP' | 'CLASS';
export type EnrollmentStatus = 'ENROLLED' | 'WAITLISTED' | 'CANCELLED';
export type ConsentStatus = 'PENDING' | 'GRANTED' | 'DECLINED';

export interface Activity {
  id: string;
  kind: ActivityKind;
  title: string;
  description: string | null;
  location: string | null;
  startsAt: string;
  capacity: number;
  fee: number | string | null;
  requiresConsent: boolean;
  isPublished: boolean;
  _count?: { enrollments: number };
}
export interface Enrollment {
  id: string;
  studentId: string;
  status: EnrollmentStatus;
  position: number;
  student?: { id: string; fullName: string };
}
export interface ActivityDetail extends Activity {
  enrollments: Enrollment[];
  seatsTaken: number;
  seatsLeft: number;
  waitlisted: number;
}
export interface ConsentForm {
  id: string;
  status: ConsentStatus;
  signedName: string | null;
  decidedAt: string | null;
  activity: Activity;
  student: { id: string; fullName: string };
}
export interface BuffetMenu {
  id: string;
  serveOn: string;
  orderCutoffAt: string;
  items: { id: string; name: string; price: number }[];
  isPublished: boolean;
  _count?: { orders: number };
}
export interface BuffetOrder {
  id: string;
  itemName: string;
  quantity: number;
  unitPrice: number | string;
  total: number;
  student?: { id: string; fullName: string };
  menu?: { serveOn: string };
}

@Injectable({ providedIn: 'root' })
export class WelfareApi {
  private readonly client = inject(DatabaseService).client;

  activities() {
    return this.get<Activity[]>('/welfare/activities');
  }
  activity(id: string) {
    return this.get<ActivityDetail>(`/welfare/activities/${id}`);
  }
  createActivity(body: {
    kind: ActivityKind;
    title: string;
    startsAt: string;
    capacity: number;
    fee?: number;
    requiresConsent?: boolean;
    location?: string;
    isPublished?: boolean;
  }) {
    return this.send<Activity>('/welfare/activities', body);
  }
  publish(id: string) {
    return this.send<Activity>(`/welfare/activities/${id}/publish`, {});
  }
  enroll(activityId: string, studentId: string) {
    return this.send<Enrollment>(`/welfare/activities/${activityId}/enrollments`, { studentId });
  }
  async cancelEnrollment(id: string) {
    await this.remove(`/welfare/enrollments/${id}`);
  }
  consents() {
    return this.get<ConsentForm[]>('/welfare/consents');
  }
  decideConsent(id: string, body: { status: ConsentStatus; signedName: string; note?: string }) {
    return this.patch<ConsentForm>(`/welfare/consents/${id}`, body);
  }
  menus() {
    return this.get<BuffetMenu[]>('/welfare/menus');
  }
  saveMenu(body: {
    serveOn: string;
    orderCutoffAt: string;
    items: { id: string; name: string; price: number }[];
    isPublished?: boolean;
  }) {
    return this.patch<BuffetMenu>('/welfare/menus', body, 'PUT');
  }
  orders(menuId?: string) {
    return this.get<BuffetOrder[]>(`/welfare/orders${menuId ? `?menuId=${menuId}` : ''}`);
  }
  order(menuId: string, body: { studentId: string; itemId: string; quantity: number }) {
    return this.send<BuffetOrder>(`/welfare/menus/${menuId}/orders`, body);
  }
  async cancelOrder(id: string) {
    await this.remove(`/welfare/orders/${id}`);
  }

  private async get<T>(path: string): Promise<T> {
    return this.unwrap(await this.client.request<T>(path));
  }
  private async send<T>(path: string, body: unknown): Promise<T> {
    return this.unwrap(await this.client.request<T>(path, body));
  }
  private async patch<T>(path: string, body: unknown, method: 'PATCH' | 'PUT' = 'PATCH'): Promise<T> {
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
  private async remove(path: string) {
    const session = this.client.getSession();
    const response = await fetch(`${this.client.apiUrl}${path}`, {
      method: 'DELETE',
      headers: session ? { Authorization: `Bearer ${session.accessToken}` } : {},
    });
    if (!response.ok) throw new Error('عملیات ناموفق بود');
  }
  private unwrap<T>(result: ApiResult<T>): T {
    if (result.error || result.data === null)
      throw new Error(result.error?.message ?? 'پاسخ نامعتبر');
    return result.data;
  }
}
