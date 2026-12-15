import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HlmButton } from '@schoolium/button';
import { JalaliDatePipe } from '@schoolium/date-input';
import { PersianCountPipe } from '@schoolium/numerals-ui';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';

export interface RoleCounts {
  STUDENT: number;
  PARENT: number;
  TEACHER: number;
  STAFF: number;
  ADMIN: number;
}

export interface PlatformSchoolRow {
  id: string;
  name: string;
  subdomain: string;
  city: string | null;
  isDemo: boolean;
  published: boolean;
  trialEndsAt: string | null;
  createdAt: string;
  membersTotal: number;
  membersByRole: RoleCounts;
  lastLoginAt: string | null;
}

export interface PlatformOverview {
  generatedAt: string;
  schools: {
    total: number;
    real: number;
    demo: number;
    published: number;
    unpublished: number;
  };
  users: {
    total: number;
    realTotal: number;
    demoTotal: number;
    byRole: RoleCounts;
    realByRole: RoleCounts;
    demoByRole: RoleCounts;
  };
  siteRequests: {
    total: number;
    newCount: number;
    last7Days: number;
  };
  schoolRows: PlatformSchoolRow[];
}

const ROLE_META: ReadonlyArray<{ key: keyof RoleCounts; label: string }> = [
  { key: 'STUDENT', label: 'دانش‌آموز' },
  { key: 'PARENT', label: 'اولیا' },
  { key: 'TEACHER', label: 'معلم' },
  { key: 'STAFF', label: 'کادر' },
  { key: 'ADMIN', label: 'مدیر' },
];

@Component({
  selector: 'gam-platform-overview',
  imports: [
    HlmButton,
    JalaliDatePipe,
    PersianCountPipe,
    RouterLink,
    SkeletonRows,
  ],
  template: `
    <div class="space-y-6" dir="rtl">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold text-gray-900">نمای کلی سامانه</h1>
          <p class="text-sm text-gray-500 mt-1">
            وضعیت کل مدارس، کاربران (واقعی و دمو) و درخواست‌های راه‌اندازی سایت
            در اسکولیوم.
          </p>
        </div>
        <div class="flex items-center gap-2">
          <a
            routerLink="/requests"
            class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800 transition-colors"
          >
            درخواست‌های سایت
          </a>
          <button
            hlmBtn
            variant="outline"
            (click)="load()"
            [disabled]="loading()"
          >
            بروزرسانی
          </button>
        </div>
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
      } @else if (overview(); as data) {
        <!-- Summary KPI cards -->
        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <!-- Schools card -->
          <div
            class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm space-y-2"
          >
            <div class="text-xs font-medium text-gray-500">مدارس</div>
            <div class="text-2xl font-bold text-gray-900">
              {{ data.schools.total | count }}
            </div>
            <div
              class="flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-600 pt-1 border-t border-gray-100"
            >
              <span
                >واقعی:
                <strong class="text-emerald-700">{{
                  data.schools.real | count
                }}</strong></span
              >
              <span
                >دمو:
                <strong class="text-amber-700">{{
                  data.schools.demo | count
                }}</strong></span
              >
              <span
                >منتشرشده:
                <strong>{{ data.schools.published | count }}</strong></span
              >
              <span
                >غیرمنتشر:
                <strong>{{ data.schools.unpublished | count }}</strong></span
              >
            </div>
          </div>

          <!-- Real users card -->
          <div
            class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm space-y-2"
          >
            <div class="text-xs font-medium text-gray-500">کاربران واقعی</div>
            <div class="text-2xl font-bold text-emerald-700">
              {{ data.users.realTotal | count }}
            </div>
            <div
              class="flex flex-wrap gap-x-2.5 gap-y-1 text-xs text-gray-600 pt-1 border-t border-gray-100"
            >
              @for (r of roles; track r.key) {
                <span
                  >{{ r.label }}:
                  <strong>{{
                    data.users.realByRole[r.key] | count
                  }}</strong></span
                >
              }
            </div>
          </div>

          <!-- Demo users card -->
          <div
            class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm space-y-2"
          >
            <div class="text-xs font-medium text-gray-500">کاربران دمو</div>
            <div class="text-2xl font-bold text-amber-700">
              {{ data.users.demoTotal | count }}
            </div>
            <div
              class="flex flex-wrap gap-x-2.5 gap-y-1 text-xs text-gray-600 pt-1 border-t border-gray-100"
            >
              @for (r of roles; track r.key) {
                <span
                  >{{ r.label }}:
                  <strong>{{
                    data.users.demoByRole[r.key] | count
                  }}</strong></span
                >
              }
            </div>
          </div>

          <!-- Site requests card -->
          <div
            class="bg-white rounded-xl border border-gray-200 p-4 shadow-sm space-y-2"
          >
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium text-gray-500"
                >درخواست‌های سایت</span
              >
              <a
                routerLink="/requests"
                class="text-xs font-medium text-emerald-700 hover:underline"
              >
                مشاهده همه
              </a>
            </div>
            <div class="text-2xl font-bold text-gray-900">
              {{ data.siteRequests.total | count }}
            </div>
            <div
              class="flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-600 pt-1 border-t border-gray-100"
            >
              <span
                >جدید:
                <strong class="text-emerald-700">{{
                  data.siteRequests.newCount | count
                }}</strong></span
              >
              <span
                >۷ روز اخیر:
                <strong>{{ data.siteRequests.last7Days | count }}</strong></span
              >
            </div>
          </div>
        </div>

        <!-- Schools table -->
        <div
          class="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden"
        >
          <div
            class="px-4 py-3 border-b border-gray-100 flex items-center justify-between"
          >
            <h2 class="text-base font-semibold text-gray-800">فهرست مدارس</h2>
            <span class="text-xs text-gray-500">
              {{ data.schoolRows.length | count }} مدرسه
            </span>
          </div>

          @if (data.schoolRows.length === 0) {
            <div class="p-8 text-center text-sm text-gray-500">
              هنوز مدرسه‌ای در سامانه ثبت نشده است.
            </div>
          } @else {
            <div class="overflow-x-auto">
              <table class="w-full text-sm text-right">
                <thead
                  class="bg-gray-50 text-gray-600 border-b border-gray-100"
                >
                  <tr>
                    <th class="px-4 py-3 font-medium">مدرسه</th>
                    <th class="px-4 py-3 font-medium">ساب‌دامنه</th>
                    <th class="px-4 py-3 font-medium">شهر</th>
                    <th class="px-4 py-3 font-medium">وضعیت</th>
                    <th class="px-3 py-3 font-medium text-center">دانش‌آموز</th>
                    <th class="px-3 py-3 font-medium text-center">اولیا</th>
                    <th class="px-3 py-3 font-medium text-center">معلم</th>
                    <th class="px-3 py-3 font-medium text-center">کادر</th>
                    <th class="px-3 py-3 font-medium text-center">مدیر</th>
                    <th class="px-4 py-3 font-medium">پایان دوره آزمایشی</th>
                    <th class="px-4 py-3 font-medium">آخرین ورود</th>
                    <th class="px-4 py-3 font-medium">تاریخ ایجاد</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100">
                  @for (row of data.schoolRows; track row.id) {
                    <tr class="hover:bg-gray-50/70">
                      <td
                        class="px-4 py-3 font-medium text-gray-900 whitespace-nowrap"
                      >
                        {{ row.name }}
                      </td>
                      <td
                        class="px-4 py-3 text-gray-700 whitespace-nowrap"
                        dir="ltr"
                      >
                        {{ row.subdomain }}
                      </td>
                      <td class="px-4 py-3 text-gray-600 whitespace-nowrap">
                        {{ row.city || '—' }}
                      </td>
                      <td class="px-4 py-3 whitespace-nowrap">
                        <div class="flex items-center gap-1.5">
                          @if (row.isDemo) {
                            <span
                              class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700"
                            >
                              دمو
                            </span>
                          } @else {
                            <span
                              class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700"
                            >
                              واقعی
                            </span>
                          }
                          @if (row.published) {
                            <span
                              class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-sky-50 text-sky-700"
                            >
                              منتشرشده
                            </span>
                          } @else {
                            <span
                              class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600"
                            >
                              غیرمنتشر
                            </span>
                          }
                        </div>
                      </td>
                      <td class="px-3 py-3 text-center text-gray-700">
                        {{ row.membersByRole.STUDENT | count }}
                      </td>
                      <td class="px-3 py-3 text-center text-gray-700">
                        {{ row.membersByRole.PARENT | count }}
                      </td>
                      <td class="px-3 py-3 text-center text-gray-700">
                        {{ row.membersByRole.TEACHER | count }}
                      </td>
                      <td class="px-3 py-3 text-center text-gray-700">
                        {{ row.membersByRole.STAFF | count }}
                      </td>
                      <td class="px-3 py-3 text-center text-gray-700">
                        {{ row.membersByRole.ADMIN | count }}
                      </td>
                      <td class="px-4 py-3 text-gray-500 whitespace-nowrap">
                        @if (row.trialEndsAt) {
                          {{ row.trialEndsAt | jalali }}
                        } @else {
                          —
                        }
                      </td>
                      <td class="px-4 py-3 text-gray-500 whitespace-nowrap">
                        @if (row.lastLoginAt) {
                          {{ row.lastLoginAt | jalali }}
                        } @else {
                          <span>—</span>
                        }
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
      }
    </div>
  `,
})
export class PlatformOverviewPage implements OnInit {
  private readonly database = inject(DatabaseService);

  protected readonly roles = ROLE_META;
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly overview = signal<PlatformOverview | null>(null);

  async ngOnInit() {
    await this.load();
  }

  protected async load() {
    this.loading.set(true);
    this.error.set(null);
    const { data, error } =
      await this.database.client.request<PlatformOverview>(
        '/platform/overview',
      );
    if (error) {
      this.error.set(error.message || 'خطا در دریافت نمای کلی سامانه');
    } else {
      this.overview.set(data ?? null);
    }
    this.loading.set(false);
  }
}
