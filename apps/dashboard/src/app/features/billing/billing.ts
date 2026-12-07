import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GamDateInput, JalaliDatePipe } from '@schoolium/date-input';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { HlmLabel } from '@schoolium/label';
import type {
  BillingItem,
  BillingItemInput,
  BillingItemKind,
  BillingItemStatus,
  BillingOverview,
  BillingPayment,
  BillingPaymentInput,
  BillingScope,
  BillingSubscription,
} from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { formatMoney } from '@schoolium/numerals';
import { GamNumberInput } from '@schoolium/numerals-ui';
import { PersianCountPipe } from '@schoolium/numerals-ui';

/**
 * Where the unlock token lives. `sessionStorage`, not `localStorage`: closing the tab
 * should ask for the passphrase again, which is the point of having a second lock.
 */
const TOKEN_KEY = 'gam.billing.token';
const SCOPE_KEY = 'gam.billing.scope';

type BillingPageOverview = BillingOverview & {
  summary: { supportTotal?: number; unitemizedSupport?: number };
};

const KIND_LABELS: Record<BillingItemKind, string> = {
  SETUP: 'طراحی و راه‌اندازی',
  SUPPORT: 'پشتیبانی',
  EXTRA: 'خدمات اضافه',
};

const STATUS_LABELS: Record<BillingItemStatus, string> = {
  PENDING: 'در انتظار پرداخت',
  PAID: 'تسویه شده',
  CANCELLED: 'لغو شده',
};

function emptyItem(): BillingItemInput {
  return {
    title: '',
    description: null,
    kind: 'SETUP',
    amount: 0,
    dueDate: null,
    status: 'PENDING',
    sortOrder: 0,
  };
}

function emptyPayment(): BillingPaymentInput {
  return {
    itemId: null,
    amount: 0,
    paidAt: new Date().toISOString().slice(0, 10),
    method: null,
    reference: null,
    note: null,
  };
}

function emptySubscription(): BillingSubscription {
  return {
    title: 'پشتیبانی و میزبانی',
    amount: 0,
    periodMonths: 12,
    nextDueDate: null,
    note: null,
    isActive: true,
  };
}

@Component({
  selector: 'gam-billing',
  imports: [FormsModule, HlmButton, HlmInput, HlmLabel, GamDateInput, JalaliDatePipe, GamNumberInput, PersianCountPipe],
  templateUrl: './billing.html',
})
export class Billing implements OnInit {
  private readonly database = inject(DatabaseService);

  protected readonly loading = signal(true);
  /** null until `GET /billing/status` answers, so the UI never flashes the wrong state. */
  protected readonly configured = signal<boolean | null>(null);
  protected readonly overview = signal<BillingPageOverview | null>(null);
  protected readonly scope = signal<BillingScope | null>(null);
  protected readonly unlocking = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly modalError = signal<string | null>(null);
  protected password = '';

  /** Which editor is open, if any. */
  protected readonly editor = signal<'item' | 'payment' | 'subscription' | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected readonly deleting = signal<
    { kind: 'item' | 'payment'; id: string; label: string } | null
  >(null);

  protected itemForm: BillingItemInput = emptyItem();
  protected paymentForm: BillingPaymentInput = emptyPayment();
  protected subscriptionForm: BillingSubscription = emptySubscription();

  protected readonly kinds: BillingItemKind[] = ['SETUP', 'SUPPORT', 'EXTRA'];
  protected readonly statuses: BillingItemStatus[] = ['PENDING', 'PAID', 'CANCELLED'];
  protected readonly today = new Date().toISOString().slice(0, 10);

  protected readonly canWrite = computed(() => this.scope() === 'write');

  /** Support lines sit under the retainer card; everything else is build cost. */
  protected readonly groups = computed(() => {
    const items = this.overview()?.items ?? [];
    return [
      {
        title: 'هزینه‌های طراحی و راه‌اندازی',
        items: items.filter((item) => item.kind !== 'SUPPORT'),
      },
      {
        title: 'اقلام پشتیبانی',
        items: items.filter((item) => item.kind === 'SUPPORT'),
      },
    ].filter((group) => group.items.length > 0);
  });

  async ngOnInit() {
    const { data } = await this.database.client.request<{ configured: boolean }>(
      '/billing/status',
    );
    this.configured.set(data?.configured ?? false);
    if (data?.configured && this.token()) await this.load();
    this.loading.set(false);
  }

  protected async unlock() {
    if (!this.password.trim()) return;
    this.unlocking.set(true);
    this.error.set(null);
    const { data, error } = await this.database.client.request<{
      token: string;
      scope: BillingScope;
    }>('/billing/unlock', { password: this.password });
    this.unlocking.set(false);
    if (error || !data) {
      this.error.set(error?.message ?? 'رمز عبور نادرست است');
      return;
    }
    sessionStorage.setItem(TOKEN_KEY, data.token);
    sessionStorage.setItem(SCOPE_KEY, data.scope);
    this.password = '';
    await this.load();
  }

  protected lock() {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(SCOPE_KEY);
    this.scope.set(null);
    this.overview.set(null);
  }

  private async load() {
    this.error.set(null);
    const { data, error } = await this.database.client.request<BillingPageOverview>(
      '/billing/overview',
      undefined,
      true,
      this.billingHeaders(),
    );
    if (error || !data) {
      // An expired token is indistinguishable from a wrong one here — drop it and
      // fall back to the passphrase form rather than showing a dead error.
      this.lock();
      return;
    }
    this.scope.set(
      (sessionStorage.getItem(SCOPE_KEY) as BillingScope | null) ?? 'read',
    );
    this.overview.set(data);
  }

  /* ── Editors ─────────────────────────────────────────────────────────── */

  protected openItem(item?: BillingItem) {
    this.editingId.set(item?.id ?? null);
    this.itemForm = item
      ? {
          title: item.title,
          description: item.description,
          kind: item.kind,
          amount: item.amount,
          dueDate: item.dueDate,
          status: item.status,
          sortOrder: 0,
        }
      : emptyItem();
    this.modalError.set(null);
    this.editor.set('item');
  }

  protected openPayment(payment?: BillingPayment) {
    this.editingId.set(payment?.id ?? null);
    this.paymentForm = payment
      ? {
          itemId: payment.itemId,
          amount: payment.amount,
          paidAt: payment.paidAt,
          method: payment.method,
          reference: payment.reference,
          note: payment.note,
        }
      : emptyPayment();
    this.modalError.set(null);
    this.editor.set('payment');
  }

  protected openSubscription() {
    this.subscriptionForm = { ...(this.overview()?.subscription ?? emptySubscription()) };
    this.modalError.set(null);
    this.editor.set('subscription');
  }

  protected closeEditor() {
    this.editor.set(null);
    this.editingId.set(null);
  }

  protected async saveItem() {
    if (!this.itemForm.title.trim()) {
      this.modalError.set('عنوان را وارد کنید');
      return;
    }
    const id = this.editingId();
    await this.mutate(
      id ? `/billing/items/${id}` : '/billing/items',
      id ? 'PUT' : 'POST',
      { ...this.itemForm, dueDate: this.itemForm.dueDate || null },
    );
  }

  protected async savePayment() {
    if (!this.paymentForm.paidAt) {
      this.modalError.set('تاریخ پرداخت را وارد کنید');
      return;
    }
    const id = this.editingId();
    await this.mutate(
      id ? `/billing/payments/${id}` : '/billing/payments',
      id ? 'PUT' : 'POST',
      { ...this.paymentForm, itemId: this.paymentForm.itemId || null },
    );
  }

  protected async saveSubscription() {
    await this.mutate('/billing/subscription', 'PUT', {
      ...this.subscriptionForm,
      nextDueDate: this.subscriptionForm.nextDueDate || null,
    });
  }

  protected confirmDelete(kind: 'item' | 'payment', id: string, label: string) {
    this.deleting.set({ kind, id, label });
  }

  protected async remove() {
    const target = this.deleting();
    if (!target) return;
    const path = target.kind === 'item' ? 'items' : 'payments';
    this.saving.set(true);
    const { error } = await this.database.client.send({
      path: `/billing/${path}/${target.id}`,
      method: 'DELETE',
      headers: this.billingHeaders(),
    });
    this.saving.set(false);
    this.deleting.set(null);
    if (error) this.error.set(error.message);
    else await this.load();
  }

  private async mutate(path: string, method: 'POST' | 'PUT', body: unknown) {
    this.saving.set(true);
    this.modalError.set(null);
    const { error } = await this.database.client.send({
      path,
      method,
      body,
      headers: this.billingHeaders(),
    });
    this.saving.set(false);
    if (error) {
      this.modalError.set(error.message);
      return;
    }
    this.closeEditor();
    await this.load();
  }

  private billingHeaders(): Record<string, string> {
    return { 'x-billing-token': this.token() ?? '' };
  }

  private token(): string | null {
    return typeof sessionStorage === 'undefined'
      ? null
      : sessionStorage.getItem(TOKEN_KEY);
  }

  /* ── Display helpers ─────────────────────────────────────────────────── */

  protected kindLabel(kind: BillingItemKind): string {
    return KIND_LABELS[kind] ?? kind;
  }

  protected statusLabel(status: BillingItemStatus): string {
    return STATUS_LABELS[status] ?? status;
  }

  protected money(value: number): string {
    return formatMoney(value);
  }

  /** A line is overdue when it is still pending and its due date has passed. */
  protected isOverdue(dueDate: string | null, status: string): boolean {
    return status === 'PENDING' && !!dueDate && dueDate < this.today;
  }
}
