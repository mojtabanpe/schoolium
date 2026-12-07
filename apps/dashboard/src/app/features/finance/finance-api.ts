import { inject, Injectable } from '@angular/core';
import type { ApiResult } from '@schoolium/data-client';
import { DatabaseService } from '../../core/services/database.service';
import type { AttachmentRow } from '../attendance/attendance-api';

export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';
export type PaymentMethod = 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'CHEQUE' | 'WAIVER';
export type ChequeStatus = 'NOT_REGISTERED' | 'REGISTERED';

/** P7-10: every list endpoint answers with a bounded page, not the whole ledger. */
export interface Page<T> {
  rows: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface PageQuery {
  q?: string;
  limit?: number;
  offset?: number;
}

export interface TuitionPlan {
  id: string;
  title: string;
  academicYear: string;
  options: TuitionPlanOption[];
}
export interface TuitionPlanOption {
  id: string;
  title: string;
  amount: number | string;
  /** P7-9: the commercial term, not a number of instalments. */
  settlementDurationMonths: number;
}

export interface InvoiceCheque {
  chequeNumber: string | null;
  bankName: string | null;
  dueDate: string | null;
  status: ChequeStatus;
  registeredAt: string | null;
  registeredById: string | null;
  note: string | null;
}
export interface Payment {
  id: string;
  amount: number | string;
  method: PaymentMethod;
  paidAt: string;
  reference: string | null;
}
export interface Invoice {
  id: string;
  studentId: string;
  title: string;
  amount: number | string;
  dueDate: string;
  status: InvoiceStatus;
  paid: number;
  remaining: number;
  installmentNumber: number | null;
  installmentCount: number | null;
  installmentIntervalMonths: number | null;
  cheque: InvoiceCheque | null;
  /** P7-11: the cheque scans, sent with the page rather than fetched per invoice. */
  chequeImages: AttachmentRow[];
  student?: { id: string; fullName: string };
  payments: Payment[];
}
export interface BalanceRow {
  studentId: string;
  studentName: string;
  billed: number;
  paid: number;
  outstanding: number;
  overdue: number;
  invoices: number;
}

@Injectable({ providedIn: 'root' })
export class FinanceApi {
  private readonly client = inject(DatabaseService).client;

  plans() {
    return this.get<TuitionPlan[]>('/finance/plans');
  }
  createPlan(body: {
    title: string;
    academicYear: string;
    options: Array<{ title: string; amount: number; settlementDurationMonths: number }>;
  }) {
    return this.send<TuitionPlan>('/finance/plans', body);
  }
  invoices(query: PageQuery & { studentId?: string } = {}) {
    return this.get<Page<Invoice>>(`/finance/invoices${this.qs(query)}`);
  }
  createInvoice(body: { studentId: string; title: string; amount: number; dueDate: string }) {
    return this.send<Invoice>('/finance/invoices', body);
  }
  issuePlan(body: {
    planOptionId: string;
    studentId: string;
    firstDueDate: string;
    installmentCount: number;
    installmentIntervalMonths: number;
  }) {
    return this.send<Invoice[]>('/finance/invoices/issue-plan', body);
  }
  recordPayment(
    invoiceId: string,
    body: { amount: number; method: PaymentMethod; paidAt: string; reference?: string },
  ) {
    return this.send<Payment>(`/finance/invoices/${invoiceId}/payments`, body);
  }
  balance(query: PageQuery & { studentId?: string } = {}) {
    return this.get<Page<BalanceRow>>(`/finance/balance${this.qs(query)}`);
  }

  /* ── P7-11 cheques ──────────────────────────────────────────────────────── */

  saveCheque(
    invoiceId: string,
    body: { chequeNumber?: string; bankName?: string; dueDate?: string; note?: string },
  ) {
    return this.send<InvoiceCheque>(`/finance/invoices/${invoiceId}/cheque`, body, 'PUT');
  }
  setChequeStatus(invoiceId: string, status: ChequeStatus) {
    return this.send<InvoiceCheque>(`/finance/invoices/${invoiceId}/cheque/status`, { status }, 'PATCH');
  }

  /**
   * Uploads through the API rather than pushing straight to Supabase from the
   * browser. That path only records a `url`, and P0-3 will not delete such a file
   * from storage because guessing its path could delete the wrong one — a scan of a
   * cheque is exactly the sort of thing that must be removable when it is replaced.
   */
  async uploadChequeImage(invoiceId: string, file: File): Promise<AttachmentRow> {
    const form = new FormData();
    form.append('file', file);
    const session = this.client.getSession();
    const response = await fetch(
      `${this.client.apiUrl}/attachments/INVOICE_CHEQUE/${invoiceId}/upload`,
      {
        method: 'POST',
        // No Content-Type: the browser has to set the multipart boundary itself.
        headers: session ? { Authorization: `Bearer ${session.accessToken}` } : {},
        body: form,
      },
    );
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.message ?? 'بارگذاری تصویر چک ناموفق بود');
    return payload as AttachmentRow;
  }

  async removeChequeImage(attachmentId: string): Promise<void> {
    await this.unwrap(await this.client.send({ path: `/attachments/${attachmentId}`, method: 'DELETE' }));
  }

  /** Drops empty values, so a blank search box does not become `?q=`. */
  private qs(query: PageQuery & { studentId?: string }): string {
    const parts = Object.entries(query as Record<string, string | number | undefined>)
      .filter(([, value]) => value !== undefined && value !== '')
      .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`);
    return parts.length ? `?${parts.join('&')}` : '';
  }

  private async get<T>(path: string): Promise<T> {
    return this.unwrap(await this.client.request<T>(path));
  }
  /**
   * Goes through the client's own `send` rather than a hand-rolled `fetch`, so a PUT
   * or PATCH gets the same expired-session recovery a POST does — a clerk marking a
   * cheque registered an hour into their shift should not be silently logged out.
   */
  private async send<T>(
    path: string,
    body: unknown,
    method: 'POST' | 'PUT' | 'PATCH' = 'POST',
  ): Promise<T> {
    return this.unwrap(await this.client.send<T>({ path, method, body }));
  }
  private unwrap<T>(result: ApiResult<T>): T {
    if (result.error || result.data === null)
      throw new Error(result.error?.message ?? 'پاسخ نامعتبر');
    return result.data;
  }
}
