import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GamDateInput } from '@schoolium/date-input';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { HlmLabel } from '@schoolium/label';
import type { SiteOccasion } from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';

const jalaliDate = new Intl.DateTimeFormat('fa-IR', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

/** Matches `OCCASION_RETENTION_DAYS` in the API — shown so staff know what to expect. */
const RETENTION_DAYS = 7;

/**
 * P9-1. The «مناسبت‌های پیش‌رو» rail on the public home page.
 *
 * Until now it was an array of one month's occasions compiled into `timeline.ts`, so
 * it went stale the moment that month ended and nobody but a developer could touch it.
 * Rows live in `site_occasions`; the API's `site.occasion-cleanup` job deletes them a
 * week after they pass, and this screen is the edit and delete the school asked for on
 * top of that.
 */
@Component({
  selector: 'gam-site-occasions',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows, GamDateInput],
  templateUrl: './site-occasions.html',
})
export class SiteOccasions implements OnInit {
  private readonly database = inject(DatabaseService);

  protected readonly retentionDays = RETENTION_DAYS;
  protected readonly loading = signal(true);
  protected readonly items = signal<SiteOccasion[]>([]);
  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected readonly deleting = signal<SiteOccasion | null>(null);

  /**
   * P9-12. `titles` is an array because one day often carries several occasions, and
   * the site stacks them on one card. It starts with a single empty box and «+» adds
   * another; that is the whole interaction.
   */
  protected mForm: { date: string; titles: string[]; is_holiday: boolean } = {
    date: '',
    titles: [''],
    is_holiday: false,
  };

  async ngOnInit() {
    await this.load();
  }

  private async load() {
    this.loading.set(true);
    const { data } = await this.database.client
      .from('site_occasions')
      .select('*')
      .order('date', { ascending: true });
    this.items.set((data ?? []) as SiteOccasion[]);
    this.loading.set(false);
  }

  protected faDate(iso: string): string {
    const date = new Date(iso);
    return isNaN(date.getTime()) ? iso : jalaliDate.format(date);
  }

  protected isPast(item: SiteOccasion): boolean {
    return item.date < this.today();
  }

  /** Rows written before P9-12 have only `title`; they are a one-entry list. */
  protected titlesOf(item: SiteOccasion): string[] {
    const many = item.titles?.filter((title) => title.trim().length);
    return many?.length ? many : item.title ? [item.title] : [];
  }

  protected addTitle() {
    this.mForm.titles = [...this.mForm.titles, ''];
  }

  /** Never removes the last box: an occasion with no title is not a thing to save. */
  protected removeTitle(index: number) {
    if (this.mForm.titles.length <= 1) {
      this.mForm.titles = [''];
      return;
    }
    this.mForm.titles = this.mForm.titles.filter((_, position) => position !== index);
  }

  protected setTitle(index: number, value: string) {
    this.mForm.titles = this.mForm.titles.map((title, position) =>
      position === index ? value : title,
    );
  }

  protected openModal() {
    this.editingId.set(null);
    this.mForm = { date: this.today(), titles: [''], is_holiday: false };
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected editOccasion(item: SiteOccasion) {
    this.editingId.set(item.id);
    const titles = this.titlesOf(item);
    this.mForm = {
      date: item.date,
      titles: titles.length ? titles : [''],
      is_holiday: item.is_holiday,
    };
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected closeModal() {
    this.showModal.set(false);
  }

  protected confirmDelete(item: SiteOccasion) {
    this.deleting.set(item);
  }

  protected async doDelete() {
    const item = this.deleting();
    if (!item) return;
    this.saving.set(true);
    await this.database.client.from('site_occasions').delete().eq('id', item.id);
    this.saving.set(false);
    this.deleting.set(null);
    await this.load();
  }

  protected async save() {
    this.saving.set(true);
    this.modalError.set(null);
    try {
      const titles = this.mForm.titles.map((title) => title.trim()).filter(Boolean);
      if (!titles.length) throw new Error('حداقل یک عنوان برای مناسبت لازم است');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(this.mForm.date)) throw new Error('تاریخ مناسبت الزامی است');

      const row = {
        date: this.mForm.date,
        // `title` stays the first one: rows written before P9-12 have only that field,
        // and so does anything still reading it. `titles` is the list the site renders.
        title: titles[0],
        titles,
        is_holiday: this.mForm.is_holiday,
        updated_at: new Date().toISOString(),
      };
      const id = this.editingId();
      const { error } = id
        ? await this.database.client.from('site_occasions').update(row).eq('id', id)
        : await this.database.client.from('site_occasions').insert(row);
      if (error) throw error;

      this.showModal.set(false);
      await this.load();
    } catch (e: unknown) {
      this.modalError.set(e instanceof Error ? e.message : 'خطا در ذخیره‌سازی');
    } finally {
      this.saving.set(false);
    }
  }

  /** Local calendar day as `YYYY-MM-DD`, the same shape the rows store. */
  private today(): string {
    const now = new Date();
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }
}
