import { SlicePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { GamDateInput } from '@schoolium/date-input';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { HlmLabel } from '@schoolium/label';
import type { Profile } from '@schoolium/models';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import type { AttachmentRow } from '../attendance/attendance-api';
import {
  FinanceApi,
  type BalanceRow,
  type ChequeStatus,
  type Invoice,
  type PaymentMethod,
  type TuitionPlan,
} from './finance-api';
import { formatMoney } from '@schoolium/numerals';
import { GamNumberInput, PersianCountPipe, PersianDigitsPipe } from '@schoolium/numerals-ui';

interface TuitionPlanOptionDraft {
  title: string;
  amount: number;
  /** P7-9: how long the family has to settle this price, not a number of instalments. */
  settlementDurationMonths: number;
}

function defaultPlanOptions(): TuitionPlanOptionDraft[] {
  return [
    { title: 'نقدی', amount: 0, settlementDurationMonths: 1 },
    { title: '۶ ماهه', amount: 0, settlementDurationMonths: 6 },
    { title: '۱۲ ماهه', amount: 0, settlementDurationMonths: 12 },
  ];
}

/** P7-10: one page at a time, matching the server's own default. */
const PAGE_SIZE = 50;

@Component({
  selector: 'gam-finance',
  imports: [
    FormsModule, RouterLink, SlicePipe, HlmInput, HlmButton, HlmLabel, GamDateInput,
    GamNumberInput, PersianCountPipe, PersianDigitsPipe,
  ],
  templateUrl: './finance.html',
})
export class Finance implements OnInit {
  private readonly api = inject(FinanceApi);
  private readonly database = inject(DatabaseService);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);

  protected readonly invoices = signal<Invoice[]>([]);
  protected readonly balances = signal<BalanceRow[]>([]);
  protected readonly plans = signal<TuitionPlan[]>([]);
  protected readonly students = signal<Profile[]>([]);
  protected readonly section = signal<'balances' | 'invoices' | 'plans'>('balances');

  /** P7-10: what the server was asked, per section, so paging survives a reload. */
  protected readonly invoiceSearch = signal('');
  protected readonly balanceSearch = signal('');
  protected readonly invoicePage = signal({ total: 0, offset: 0 });
  protected readonly balancePage = signal({ total: 0, offset: 0 });

  protected invoiceForm = { studentId: '', title: '', amount: 0, dueDate: new Date().toISOString().slice(0, 10) };
  protected planForm = { title: '', academicYear: '', options: defaultPlanOptions() };
  protected chequeForm: Record<string, { chequeNumber: string; bankName: string; dueDate: string }> = {};
  /**
   * Cheque scans, keyed by invoice. Seeded from the invoice page — the server sends
   * them with it — and kept in step here as files are added and removed, so neither
   * action needs a full reload of the ledger.
   */
  protected readonly chequeImages = signal<Record<string, AttachmentRow[]>>({});
  protected paymentForm: Record<string, { amount: number; method: PaymentMethod; paidAt: string; reference: string }> = {};

  protected readonly canManage = computed(
    () => this.auth.isSuperAdmin() || this.auth.hasPermission('manage_finance'),
  );

  async ngOnInit() {
    try {
      await this.loadLedger();
      if (this.canManage()) {
        this.plans.set(await this.api.plans());
        const { data } = await this.database.client
          .from('profiles')
          .select('*')
          .eq('role', 'student')
          .order('full_name');
        this.students.set((data ?? []) as Profile[]);
      }
    } catch (error) {
      this.fail(error);
    } finally {
      this.loading.set(false);
    }
  }

  private resetDrafts() {
    this.paymentForm = {};
    this.chequeForm = {};
    for (const invoice of this.invoices()) {
      this.paymentForm[invoice.id] = {
        amount: invoice.remaining,
        method: 'CASH',
        paidAt: new Date().toISOString().slice(0, 10),
        reference: '',
      };
      this.chequeForm[invoice.id] = {
        chequeNumber: invoice.cheque?.chequeNumber ?? '',
        bankName: invoice.cheque?.bankName ?? '',
        dueDate: invoice.cheque?.dueDate?.slice(0, 10) ?? '',
      };
    }
  }

  /**
   * P7-10. The search term and the offset go to the server; nothing is filtered in
   * the browser. Filtering the loaded page was the bug — a student whose invoice sat
   * on page two could not be found at all.
   */
  private async loadLedger(offsets: { invoices?: number; balances?: number } = {}) {
    const invoiceOffset = offsets.invoices ?? this.invoicePage().offset;
    const balanceOffset = offsets.balances ?? this.balancePage().offset;
    const [invoices, balances] = await Promise.all([
      this.api.invoices({ q: this.invoiceSearch(), limit: PAGE_SIZE, offset: invoiceOffset }),
      this.api.balance({ q: this.balanceSearch(), limit: PAGE_SIZE, offset: balanceOffset }),
    ]);
    this.invoices.set(invoices.rows);
    this.balances.set(balances.rows);
    this.chequeImages.set(
      Object.fromEntries(invoices.rows.map((row) => [row.id, row.chequeImages ?? []])),
    );
    this.invoicePage.set({ total: invoices.total, offset: invoices.offset });
    this.balancePage.set({ total: balances.total, offset: balances.offset });
    this.resetDrafts();
  }

  /** A new search always starts at the first page; page two of the old term is gone. */
  protected async search(section: 'invoices' | 'balances', term: string) {
    if (section === 'invoices') this.invoiceSearch.set(term);
    else this.balanceSearch.set(term);
    await this.guard(() => this.loadLedger({ [section]: 0 }));
  }

  protected async goToPage(section: 'invoices' | 'balances', direction: -1 | 1) {
    const page = section === 'invoices' ? this.invoicePage() : this.balancePage();
    const offset = Math.max(page.offset + direction * PAGE_SIZE, 0);
    if (offset >= page.total && direction === 1) return;
    await this.guard(() => this.loadLedger({ [section]: offset }));
  }

  protected pageLabel(page: { total: number; offset: number }): { from: number; to: number; total: number } {
    return {
      from: page.total === 0 ? 0 : page.offset + 1,
      to: Math.min(page.offset + PAGE_SIZE, page.total),
      total: page.total,
    };
  }

  protected hasPrev(page: { offset: number }) { return page.offset > 0; }
  protected hasNext(page: { total: number; offset: number }) { return page.offset + PAGE_SIZE < page.total; }

  private async reload() {
    await this.loadLedger();
  }

  private async guard(action: () => Promise<void>) {
    try {
      await action();
    } catch (error) {
      this.fail(error);
    }
  }

  protected show(section: 'balances' | 'invoices' | 'plans') {
    this.section.set(section);
    this.clearMessages();
  }

  protected async createInvoice() {
    if (!this.invoiceForm.studentId || !this.invoiceForm.title.trim() || !this.invoiceForm.amount) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.createInvoice({ ...this.invoiceForm, amount: Number(this.invoiceForm.amount) });
      this.invoiceForm = { ...this.invoiceForm, title: '', amount: 0 };
      await this.reload();
      this.success.set('صورتحساب صادر و به اولیا اطلاع داده شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async createPlan() {
    if (
      !this.planForm.title.trim() ||
      !this.planForm.academicYear.trim() ||
      !this.planForm.options.length ||
      this.planForm.options.some(
        (option) => !option.title.trim() || option.amount < 1 || option.settlementDurationMonths < 1,
      )
    ) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.createPlan({
        title: this.planForm.title,
        academicYear: this.planForm.academicYear,
        options: this.planForm.options.map((option) => ({
          title: option.title,
          amount: Number(option.amount),
          settlementDurationMonths: Number(option.settlementDurationMonths),
        })),
      });
      this.planForm = { title: '', academicYear: '', options: defaultPlanOptions() };
      this.plans.set(await this.api.plans());
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async pay(invoice: Invoice) {
    const draft = this.paymentForm[invoice.id];
    if (!draft?.amount) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.recordPayment(invoice.id, {
        amount: Number(draft.amount),
        method: draft.method,
        paidAt: draft.paidAt,
        reference: draft.reference || undefined,
      });
      await this.reload();
      this.success.set('پرداخت ثبت شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  /* ── P7-11 cheques ──────────────────────────────────────────────────────── */

  protected async saveCheque(invoice: Invoice) {
    const draft = this.chequeForm[invoice.id];
    if (!draft) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.saveCheque(invoice.id, {
        chequeNumber: draft.chequeNumber || undefined,
        bankName: draft.bankName || undefined,
        dueDate: draft.dueDate || undefined,
      });
      await this.reload();
      this.success.set('مشخصات چک ذخیره شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * Flips the registered flag. The confirmation is on the un-registering direction
   * only: marking a cheque received is easy to correct, while clearing the flag
   * throws away who registered it and when.
   */
  protected async toggleChequeStatus(invoice: Invoice) {
    const next: ChequeStatus =
      invoice.cheque?.status === 'REGISTERED' ? 'NOT_REGISTERED' : 'REGISTERED';
    if (next === 'NOT_REGISTERED' && !confirm('ثبت این چک برداشته شود؟ نام ثبت‌کننده و زمان آن پاک می‌شود.')) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.setChequeStatus(invoice.id, next);
      await this.reload();
      this.success.set(next === 'REGISTERED' ? 'چک ثبت شد.' : 'ثبت چک برداشته شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async uploadChequeImage(invoice: Invoice, event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      const row = await this.api.uploadChequeImage(invoice.id, file);
      this.chequeImages.update((all) => ({ ...all, [invoice.id]: [...(all[invoice.id] ?? []), row] }));
      this.success.set('تصویر چک بارگذاری شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      input.value = '';
      this.saving.set(false);
    }
  }

  protected async removeChequeImage(invoice: Invoice, attachment: AttachmentRow) {
    if (!confirm('تصویر چک حذف شود؟')) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.removeChequeImage(attachment.id);
      this.chequeImages.update((all) => ({
        ...all,
        [invoice.id]: (all[invoice.id] ?? []).filter((row) => row.id !== attachment.id),
      }));
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  /** An invoice is an instalment when issuance said so — P7-9 records it. */
  protected isInstallment(invoice: Invoice): boolean {
    return invoice.installmentNumber !== null;
  }

  protected statusLabel(status: Invoice['status']) {
    return {
      DRAFT: 'پیش‌نویس',
      ISSUED: 'صادر شده',
      PARTIALLY_PAID: 'پرداخت جزئی',
      PAID: 'تسویه شده',
      CANCELLED: 'لغو شده',
    }[status];
  }
  protected money(value: number | string) {
    return formatMoney(value, { currency: null });
  }

  protected addPlanOption() {
    this.planForm.options.push({ title: '', amount: 0, settlementDurationMonths: 1 });
  }

  protected removePlanOption(index: number) {
    if (this.planForm.options.length === 1) return;
    this.planForm = {
      ...this.planForm,
      options: this.planForm.options.filter((_, optionIndex) => optionIndex !== index),
    };
  }

  private clearMessages() {
    this.error.set(null);
    this.success.set(null);
  }
  private fail(error: unknown) {
    this.error.set(error instanceof Error ? error.message : 'خطا');
  }
}
