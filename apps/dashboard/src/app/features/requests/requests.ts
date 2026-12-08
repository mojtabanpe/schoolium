import { Component, inject, OnInit, signal } from '@angular/core';
import { JalaliDatePipe } from '@schoolium/date-input';
import { HlmButton } from '@schoolium/button';
import { PersianCountPipe } from '@schoolium/numerals-ui';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';

export interface SiteRequestRow {
  id: string;
  fullName: string;
  contact: string;
  schoolName: string | null;
  plan: string | null;
  message: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  status: string;
  createdAt: string;
}

const STATUS_LABELS: Record<string, string> = {
  NEW: 'جدید',
  CONTACTED: 'تماس گرفته شد',
  CONVERTED: 'تبدیل به مشتری',
  ARCHIVED: 'بایگانی',
};

@Component({
  selector: 'gam-requests',
  imports: [HlmButton, JalaliDatePipe, PersianCountPipe, SkeletonRows],
  template: `
    <div class="space-y-4" dir="rtl">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold text-gray-800">
            درخواست‌های راه‌اندازی سایت
          </h1>
          <p class="text-sm text-gray-500 mt-1">
            درخواست‌های ثبت‌شده از صفحهٔ اصلی اسکولیوم (مخصوص مدیرکل سامانه).
          </p>
        </div>
        <button
          hlmBtn
          variant="outline"
          (click)="load()"
          [disabled]="loading()"
        >
          بروزرسانی
        </button>
      </div>

      @if (error(); as err) {
        <div
          class="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm"
        >
          {{ err }}
        </div>
      }

      @if (loading()) {
        <gam-skeleton-rows />
      } @else if (items().length === 0) {
        <div
          class="bg-white rounded-xl p-8 text-center text-gray-500 shadow-sm"
        >
          هنوز درخواستی ثبت نشده است.
        </div>
      } @else {
        <div class="text-xs text-gray-500">
          تعداد کل: {{ items().length | count }} درخواست
        </div>
        <div class="bg-white rounded-xl shadow-sm overflow-x-auto">
          <table class="w-full text-sm text-right">
            <thead class="bg-gray-50 text-gray-600 border-b">
              <tr>
                <th class="px-4 py-3 font-medium">نام</th>
                <th class="px-4 py-3 font-medium">تماس</th>
                <th class="px-4 py-3 font-medium">مدرسه</th>
                <th class="px-4 py-3 font-medium">پلن</th>
                <th class="px-4 py-3 font-medium">منبع (UTM)</th>
                <th class="px-4 py-3 font-medium">پیام</th>
                <th class="px-4 py-3 font-medium">وضعیت</th>
                <th class="px-4 py-3 font-medium">تاریخ ثبت</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100">
              @for (row of items(); track row.id) {
                <tr class="hover:bg-gray-50/70">
                  <td
                    class="px-4 py-3 font-medium text-gray-900 whitespace-nowrap"
                  >
                    {{ row.fullName }}
                  </td>
                  <td
                    class="px-4 py-3 text-gray-700 whitespace-nowrap"
                    dir="ltr"
                  >
                    {{ row.contact }}
                  </td>
                  <td class="px-4 py-3 text-gray-700">
                    {{ row.schoolName || '—' }}
                  </td>
                  <td class="px-4 py-3 text-gray-600 whitespace-nowrap">
                    {{ row.plan || '—' }}
                  </td>
                  <td
                    class="px-4 py-3 text-gray-600 whitespace-nowrap"
                    [title]="utmTitle(row)"
                  >
                    @if (utmSummary(row); as src) {
                      <span
                        class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-sky-50 text-sky-700"
                        dir="ltr"
                      >
                        {{ src }}
                      </span>
                    } @else {
                      <span>—</span>
                    }
                  </td>
                  <td
                    class="px-4 py-3 text-gray-600 max-w-xs truncate"
                    [title]="row.message || ''"
                  >
                    {{ row.message || '—' }}
                  </td>
                  <td class="px-4 py-3 whitespace-nowrap">
                    <span
                      class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700"
                    >
                      {{ statusLabel(row.status) }}
                    </span>
                  </td>
                  <td class="px-4 py-3 text-gray-500 whitespace-nowrap">
                    {{ row.createdAt | jalali }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>
  `,
})
export class Requests implements OnInit {
  private readonly database = inject(DatabaseService);

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly items = signal<SiteRequestRow[]>([]);

  async ngOnInit() {
    await this.load();
  }

  protected async load() {
    this.loading.set(true);
    this.error.set(null);
    const { data, error } =
      await this.database.client.request<SiteRequestRow[]>('/requests');
    if (error) {
      this.error.set(error.message || 'خطا در دریافت درخواست‌ها');
    } else {
      this.items.set(data ?? []);
    }
    this.loading.set(false);
  }

  protected statusLabel(status: string): string {
    return STATUS_LABELS[status] ?? status;
  }

  protected utmSummary(row: SiteRequestRow): string | null {
    const parts = [row.utmSource, row.utmMedium, row.utmCampaign].filter(
      (v): v is string => Boolean(v && v.trim()),
    );
    return parts.length ? parts.join(' / ') : null;
  }

  protected utmTitle(row: SiteRequestRow): string {
    const entries: [string, string | null | undefined][] = [
      ['source', row.utmSource],
      ['medium', row.utmMedium],
      ['campaign', row.utmCampaign],
      ['content', row.utmContent],
      ['term', row.utmTerm],
    ];
    return entries
      .filter(([, v]) => Boolean(v && v.trim()))
      .map(([k, v]) => `utm_${k}=${v}`)
      .join(' | ');
  }
}
