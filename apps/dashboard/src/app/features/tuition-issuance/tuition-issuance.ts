import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GamDateInput, JalaliDatePipe } from '@schoolium/date-input';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { HlmLabel } from '@schoolium/label';
import type { Profile } from '@schoolium/models';
import { formatMoney } from '@schoolium/numerals';
import { GamNumberInput, PersianCountPipe } from '@schoolium/numerals-ui';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import { FinanceApi, type Invoice, type TuitionPlan, type TuitionPlanOption } from '../finance/finance-api';

/**
 * P7-8. Issuing a student's tuition, on its own screen.
 *
 * It used to be a card underneath plan creation, which had the frequencies backwards:
 * a school defines its plans once a year and issues against them all day. Sharing a
 * screen also meant the issuing clerk scrolled past — and could edit — the priced
 * options every time. `/finance/plans` is now setup, and this is the operation.
 *
 * The schedule is previewed before anything is written. Issuance creates one invoice
 * per instalment and notifies the family, so "undo" means cancelling several bills
 * they have already been told about; showing the dates first is much cheaper.
 */
@Component({
  selector: 'gam-tuition-issuance',
  imports: [
    FormsModule, HlmInput, HlmButton, HlmLabel, GamDateInput, GamNumberInput,
    JalaliDatePipe, PersianCountPipe,
  ],
  templateUrl: './tuition-issuance.html',
})
export class TuitionIssuance implements OnInit {
  private readonly api = inject(FinanceApi);
  private readonly database = inject(DatabaseService);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly issued = signal<Invoice[]>([]);

  protected readonly plans = signal<TuitionPlan[]>([]);
  protected readonly students = signal<Profile[]>([]);

  protected form = {
    planId: '',
    planOptionId: '',
    studentId: '',
    firstDueDate: new Date().toISOString().slice(0, 10),
    installmentCount: 1,
    installmentIntervalMonths: 1,
  };

  protected readonly canManage = computed(
    () => this.auth.isSuperAdmin() || this.auth.hasPermission('manage_finance'),
  );

  async ngOnInit() {
    try {
      this.plans.set(await this.api.plans());
      const { data } = await this.database.client
        .from('profiles')
        .select('*')
        .eq('role', 'student')
        .order('full_name');
      this.students.set((data ?? []) as Profile[]);
    } catch (error) {
      this.fail(error);
    } finally {
      this.loading.set(false);
    }
  }

  protected optionsForSelectedPlan(): TuitionPlanOption[] {
    return this.plans().find((plan) => plan.id === this.form.planId)?.options ?? [];
  }

  protected selectedOption(): TuitionPlanOption | undefined {
    return this.optionsForSelectedPlan().find((option) => option.id === this.form.planOptionId);
  }

  protected optionLabel(option: TuitionPlanOption): string {
    return `${option.title} — ${formatMoney(option.amount)} — مهلت تسویه ${option.settlementDurationMonths} ماه`;
  }

  /** Months from the first due date to the last, which is what the term bounds. */
  private spanMonths(): number {
    return (Number(this.form.installmentCount) - 1) * Number(this.form.installmentIntervalMonths);
  }

  /**
   * The same rule the server enforces, checked here so the clerk sees it while
   * choosing rather than after pressing the button. The server's copy is the one that
   * counts — this is a courtesy, not the guard.
   */
  protected scheduleError(): string | null {
    const option = this.selectedOption();
    if (!option) return null;
    return this.spanMonths() >= option.settlementDurationMonths
      ? `سررسید آخرین قسط از مهلت تسویه این روش پرداخت (${option.settlementDurationMonths} ماه) فراتر می‌رود.`
      : null;
  }

  /**
   * What the family will be billed, before anything is written. The split mirrors the
   * server's: the rounding remainder goes on the first instalment so the parts add
   * back up to the agreed total.
   */
  protected preview(): Array<{ number: number; amount: number; dueDate: string }> {
    const option = this.selectedOption();
    const count = Number(this.form.installmentCount);
    if (!option || !count || count < 1 || this.scheduleError()) return [];
    const total = Number(option.amount);
    const each = Math.floor(total / count);
    const first = new Date(`${this.form.firstDueDate}T00:00:00.000Z`);
    if (Number.isNaN(first.getTime())) return [];
    return Array.from({ length: count }, (_, index) => ({
      number: index + 1,
      amount: index === 0 ? total - each * (count - 1) : each,
      dueDate: this.addUtcMonths(first, index * Number(this.form.installmentIntervalMonths))
        .toISOString()
        .slice(0, 10),
    }));
  }

  /** Keeps the agreed day, or the target month's last day when it is shorter. */
  private addUtcMonths(date: Date, months: number): Date {
    const target = date.getUTCMonth() + months;
    const year = date.getUTCFullYear() + Math.floor(target / 12);
    const month = ((target % 12) + 12) % 12;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)));
  }

  protected async issue() {
    if (!this.form.planOptionId || !this.form.studentId || this.scheduleError()) return;
    this.saving.set(true);
    this.error.set(null);
    try {
      this.issued.set(
        await this.api.issuePlan({
          planOptionId: this.form.planOptionId,
          studentId: this.form.studentId,
          firstDueDate: this.form.firstDueDate,
          installmentCount: Number(this.form.installmentCount),
          installmentIntervalMonths: Number(this.form.installmentIntervalMonths),
        }),
      );
      // The student is cleared but the plan and shape stay: a clerk issuing the same
      // package to a queue of families should not re-pick it every time.
      this.form = { ...this.form, studentId: '' };
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected money(value: number | string) {
    return formatMoney(value, { currency: null });
  }

  private fail(error: unknown) {
    this.error.set(error instanceof Error ? error.message : 'خطا');
  }
}
