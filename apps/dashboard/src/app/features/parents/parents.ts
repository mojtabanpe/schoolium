import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmButton } from '@schoolium/button';
import { JalaliDatePipe } from '@schoolium/date-input';
import { HlmInput } from '@schoolium/input';
import type { Profile } from '@schoolium/models';
import { PersianCountPipe, PersianDigitsPipe } from '@schoolium/numerals-ui';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import { SetPasswordDialog } from '../../shared/components/set-password-dialog/set-password-dialog';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { credentialsSheets, parseParentSheet, studentListSheets, todayStamp, type SheetSpec } from './parent-sheet';
import {
  ParentsApi,
  RELATION_LABELS,
  type ImportSummary,
  type ParentAccount,
  type ParentImportRow,
  type ParentRowOutcome,
  type ParentRowResult,
} from './parents-api';

/** Each new account costs the API a bcrypt, so the real run goes in small batches. */
const BATCH = 20;

type Stage = 'idle' | 'preview' | 'running' | 'done';

export const OUTCOME_LABELS: Record<ParentRowOutcome, string> = {
  create: 'حساب جدید',
  link: 'اتصال به حساب موجود',
  exists: 'از قبل ثبت شده',
  error: 'خطا',
};

/**
 * P11-1. «اولیا»: bring the families in from a spreadsheet, and see who is in.
 *
 * Preview first, always: the whole file is checked against the database in one call
 * and nothing is written until the office has read the report and pressed «ثبت».
 */
@Component({
  selector: 'gam-parents',
  imports: [FormsModule, HlmButton, HlmInput, SkeletonRows, SetPasswordDialog, JalaliDatePipe, PersianCountPipe, PersianDigitsPipe],
  templateUrl: './parents.html',
})
export class Parents implements OnInit {
  private readonly api = inject(ParentsApi);
  private readonly database = inject(DatabaseService);
  protected readonly auth = inject(AuthService);
  protected readonly relationLabels = RELATION_LABELS;
  protected readonly outcomeLabels = OUTCOME_LABELS;

  // ---- import
  protected readonly stage = signal<Stage>('idle');
  protected readonly busy = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly fileName = signal('');
  private rows: ParentImportRow[] = [];
  protected readonly results = signal<ParentRowResult[]>([]);
  protected readonly summary = signal<ImportSummary | null>(null);
  protected readonly progress = signal({ done: 0, total: 0 });
  protected readonly errorsOnly = signal(false);
  protected readonly downloaded = signal(false);

  protected readonly shown = computed(() =>
    this.errorsOnly() ? this.results().filter((row) => row.outcome === 'error') : this.results(),
  );
  protected readonly runnable = computed(() => this.results().filter((row) => row.outcome !== 'error').length);
  protected readonly created = computed(() => this.results().filter((row) => row.password).length);

  // ---- accounts
  protected readonly loading = signal(true);
  protected readonly parents = signal<ParentAccount[]>([]);
  protected readonly listError = signal<string | null>(null);
  protected readonly search = signal('');
  protected readonly passwordFor = signal<{ id: string; full_name: string } | null>(null);
  protected readonly filtered = computed(() => {
    const term = this.search().trim();
    if (!term) return this.parents();
    return this.parents().filter(
      (parent) =>
        parent.fullName.includes(term) ||
        parent.mobile.includes(term) ||
        parent.username.includes(term) ||
        parent.children.some((child) => child.fullName.includes(term)),
    );
  });

  async ngOnInit() {
    await this.loadParents();
  }

  private async loadParents() {
    this.loading.set(true);
    this.listError.set(null);
    try {
      this.parents.set(await this.api.list());
    } catch (e: unknown) {
      this.listError.set(this.message(e));
    } finally {
      this.loading.set(false);
    }
  }

  /** The file to fill in: every student's national id, a father and a mother row each. */
  protected async downloadStudentList() {
    this.busy.set('list');
    this.error.set(null);
    try {
      const students = await this.database.client.from('profiles').select('*').eq('role', 'student').order('full_name');
      if (students.error) throw new Error(students.error.message);
      const sheets = studentListSheets(
        ((students.data ?? []) as Profile[])
          .filter((student) => student.is_active && student.username)
          // The username *is* the national id here, minus any zeros the old import lost.
          .map((student) => (/^\d{8,9}$/.test(student.username ?? '') ? (student.username ?? '').padStart(10, '0') : student.username ?? '')),
      );
      await this.save(sheets, `اولیا-${todayStamp()}.xlsx`);
    } catch (e: unknown) {
      this.error.set(this.message(e));
    } finally {
      this.busy.set(null);
    }
  }

  protected async onFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.reset();
    this.fileName.set(file.name);
    this.busy.set('read');
    try {
      const { readSheet } = await import('read-excel-file/browser');
      this.rows = parseParentSheet((await readSheet(file)) as never);
      if (!this.rows.length) throw new Error('هیچ ردیف پرشده‌ای در فایل نیست');
      const { results, summary } = await this.api.import(this.rows, false);
      this.results.set(results);
      this.summary.set(summary);
      this.stage.set('preview');
    } catch (e: unknown) {
      this.error.set(e instanceof Error && /zip|xlsx|spreadsheet/i.test(e.message) ? 'این فایل اکسل (xlsx) قابل خواندن نیست' : this.message(e));
    } finally {
      this.busy.set(null);
    }
  }

  /** The real run: only the rows the preview passed, in order, batch by batch. */
  protected async commit() {
    const passed = new Set(this.results().filter((row) => row.outcome !== 'error').map((row) => row.line));
    const rows = this.rows.filter((row) => passed.has(row.line));
    const skipped = this.results().filter((row) => row.outcome === 'error');
    this.stage.set('running');
    this.error.set(null);
    this.progress.set({ done: 0, total: rows.length });
    const done: ParentRowResult[] = [];
    try {
      for (let start = 0; start < rows.length; start += BATCH) {
        const { results } = await this.api.import(rows.slice(start, start + BATCH), true);
        done.push(...results);
        this.progress.set({ done: Math.min(start + BATCH, rows.length), total: rows.length });
      }
    } catch (e: unknown) {
      // What already ran is real; say where it stopped rather than pretend nothing did.
      this.error.set(`${this.message(e)} — ${done.length} ردیف از ${rows.length} ثبت شد. فایل را دوباره بارگذاری کنید تا بقیه ثبت شود.`);
    }
    // A sibling in a later batch finds the account already in the database, so the API
    // calls it pre-existing; within this run it is the account an earlier row made.
    const madeAt = new Map(done.filter((row) => row.outcome === 'create').map((row) => [row.mobile, row.line]));
    for (const row of done) {
      const first = madeAt.get(row.mobile);
      if (row.outcome === 'link' && first !== undefined) row.message = `همان حساب ردیف ${first}`;
    }
    const all = [...done, ...skipped].sort((a, b) => a.line - b.line);
    this.results.set(all);
    this.summary.set({
      create: all.filter((row) => row.outcome === 'create').length,
      link: all.filter((row) => row.outcome === 'link').length,
      exists: all.filter((row) => row.outcome === 'exists').length,
      error: all.filter((row) => row.outcome === 'error').length,
    });
    this.stage.set('done');
    await this.loadParents();
  }

  protected async downloadCredentials() {
    try {
      await this.save(credentialsSheets(this.results()), `نام-کاربری-و-رمز-اولیا-${todayStamp()}.xlsx`);
      this.downloaded.set(true);
    } catch (e: unknown) {
      this.error.set(this.message(e));
    }
  }

  protected reset() {
    this.stage.set('idle');
    this.rows = [];
    this.results.set([]);
    this.summary.set(null);
    this.error.set(null);
    this.errorsOnly.set(false);
    this.downloaded.set(false);
    this.fileName.set('');
  }

  protected outcomeClass(outcome: ParentRowOutcome) {
    return {
      create: 'bg-green-100 text-green-800',
      link: 'bg-blue-100 text-blue-800',
      exists: 'bg-gray-100 text-gray-700',
      error: 'bg-red-100 text-red-700',
    }[outcome];
  }

  private async save(sheets: SheetSpec[], name: string) {
    const { default: writeXlsxFile } = await import('write-excel-file/browser');
    await writeXlsxFile(sheets as never, { fontFamily: 'Tahoma', fontSize: 11 }).toFile(name);
  }

  private message(e: unknown) {
    return e instanceof Error ? e.message : 'خطا';
  }
}
