import { SlicePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { HlmLabel } from '@schoolium/label';
import { AuthService } from '../../core/services/auth';
import {
  SuggestionsApi,
  type Recipient,
  type Suggestion,
  type SuggestionCategory,
  type SuggestionStats,
  type SuggestionStatus,
} from './suggestions-api';
import { PersianCountPipe, PersianNumberPipe } from '@schoolium/numerals-ui';

@Component({
  selector: 'gam-suggestions',
  imports: [FormsModule, SlicePipe, HlmInput, HlmButton, HlmLabel, PersianCountPipe, PersianNumberPipe],
  templateUrl: './suggestions.html',
})
export class Suggestions implements OnInit {
  private readonly api = inject(SuggestionsApi);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly success = signal<string | null>(null);
  protected readonly suggestions = signal<Suggestion[]>([]);
  protected readonly stats = signal<SuggestionStats | null>(null);
  /** P9-6. Everyone a message may be addressed to. */
  protected readonly recipients = signal<Recipient[]>([]);
  protected readonly recipientSearch = signal('');
  protected readonly isAdmin = computed(() => this.auth.isAdmin() || this.auth.isSuperAdmin());

  protected form = {
    category: 'EDUCATION' as SuggestionCategory,
    title: '',
    body: '',
    /** '' is «به مدرسه» — the suggestion box, as it has always worked. */
    recipientId: '',
  };
  protected responses: Record<string, string> = {};

  /** Narrowed by the search box, so picking from a school-sized list is possible. */
  protected readonly recipientOptions = computed(() => {
    const term = this.recipientSearch().trim().toLowerCase();
    const rows = this.recipients();
    const matching = term
      ? rows.filter((person) => person.fullName.toLowerCase().includes(term))
      : rows;
    return matching.slice(0, 100);
  });

  /**
   * Two different conversations, so they are listed apart: the school's suggestion box
   * — which triage answers — and messages between two people, which only the two of
   * them can see at all.
   */
  protected readonly schoolItems = computed(() =>
    this.suggestions().filter((item) => !item.recipient),
  );
  protected readonly directedItems = computed(() =>
    this.suggestions().filter((item) => !!item.recipient),
  );

  protected readonly canHandle = computed(
    () => this.isAdmin(),
  );

  async ngOnInit() {
    try {
      await this.reload();
    } catch (error) {
      this.fail(error);
    } finally {
      this.loading.set(false);
    }
  }

  private async reload() {
    const [items, recipients] = await Promise.all([this.api.list(), this.api.recipients()]);
    this.suggestions.set(items);
    this.recipients.set(recipients);
    this.responses = {};
    for (const item of this.suggestions()) this.responses[item.id] = item.response ?? '';
    if (this.canHandle()) this.stats.set(await this.api.stats());
  }

  protected roleLabel(role: string): string {
    return (
      {
        super_admin: 'مدیر ارشد',
        SUPER_ADMIN: 'مدیر ارشد',
        admin: 'مدیر',
        ADMIN: 'مدیر',
        teacher: 'معلم',
        TEACHER: 'معلم',
        staff: 'کادر مدرسه',
        STAFF: 'کادر مدرسه',
        student: 'دانش‌آموز',
        STUDENT: 'دانش‌آموز',
        parent: 'والدین',
        PARENT: 'والدین',
      }[role] ?? role
    );
  }

  protected async submit() {
    if (!this.form.title.trim() || !this.form.body.trim()) return;
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.create({
        ...this.form,
        recipientId: this.form.recipientId || undefined,
      });
      this.form = { ...this.form, title: '', body: '' };
      await this.reload();
      this.success.set('پیام ثبت شد و منتظر تأیید ادمین است.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async approve(item: Suggestion) {
    this.saving.set(true);
    this.clearMessages();
    try { await this.api.approve(item.id); await this.reload(); }
    catch (error) { this.fail(error); }
    finally { this.saving.set(false); }
  }

  protected async handle(item: Suggestion, status: SuggestionStatus) {
    this.saving.set(true);
    this.clearMessages();
    try {
      await this.api.handle(item.id, { status, response: this.responses[item.id] || undefined });
      await this.reload();
      this.success.set('وضعیت پیشنهاد به‌روزرسانی شد.');
    } catch (error) {
      this.fail(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected categoryLabel(category: SuggestionCategory) {
    return {
      EDUCATION: 'آموزشی',
      FACILITIES: 'امکانات',
      WELFARE: 'رفاهی',
      DISCIPLINE: 'انضباطی',
      OTHER: 'سایر',
    }[category];
  }
  protected statusLabel(status: SuggestionStatus) {
    return { NEW: 'تازه', IN_REVIEW: 'در حال بررسی', ANSWERED: 'پاسخ داده شد', REJECTED: 'رد شد' }[status];
  }

  private clearMessages() {
    this.error.set(null);
    this.success.set(null);
  }
  private fail(error: unknown) {
    this.error.set(error instanceof Error ? error.message : 'خطا');
  }
}
