import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  type OnInit,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { SchoolsService } from '@schoolium/data-access';
import type { School } from '@schoolium/shared/types';
import { AppButton, AppCard, FaNumberPipe } from '@schoolium/ui';

@Component({
  selector: 'app-schools',
  standalone: true,
  imports: [AppCard, AppButton, FaNumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mx-auto flex max-w-5xl flex-col gap-4 p-6">
      <div class="flex items-center justify-between">
        <div>
          <h1 class="text-2xl font-bold">مدارس</h1>
          <p class="text-sm text-muted-foreground">
            نمایش {{ schools().length | faNumber }} مدرسه
          </p>
        </div>
        <app-button variant="outline">جستجوی مدرسه</app-button>
      </div>

      @if (loading()) {
        <p class="text-muted-foreground">در حال بارگذاری…</p>
      } @else if (error()) {
        <p class="text-destructive">{{ error() }}</p>
      } @else if (schools().length === 0) {
        <p class="text-muted-foreground">مدرسه‌ای یافت نشد.</p>
      } @else {
        <div class="grid gap-4 sm:grid-cols-2">
          @for (school of schools(); track school.id) {
            <app-card [title]="school.name" [description]="school.code">
              <p class="text-sm text-muted-foreground">
                {{ school.city || '—' }}
              </p>
            </app-card>
          }
        </div>
      }
    </section>
  `,
})
export class SchoolsComponent implements OnInit {
  private readonly schoolsService = inject(SchoolsService);
  private readonly platformId = inject(PLATFORM_ID);

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly schools = signal<School[]>([]);

  ngOnInit() {
    // Build-time prerender has no relative /api server; fetch live data in the browser.
    if (!isPlatformBrowser(this.platformId)) return;
    this.schoolsService.list().subscribe({
      next: (data) => {
        this.schools.set(data);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('امکان اتصال به سرور نیست.');
        this.loading.set(false);
      },
    });
  }
}
