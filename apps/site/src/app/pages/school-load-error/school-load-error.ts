import { Component, inject } from '@angular/core';
import { SiteProfileService } from '../../core/site-profile.service';

@Component({
  selector: 'gam-school-load-error',
  template: `
    <main
      class="min-h-screen flex flex-col items-center justify-center px-6 text-center bg-[var(--bg)]"
    >
      <h1 class="text-2xl font-black m-0 mb-3">اتصال برقرار نشد</h1>
      <p class="text-sm text-[var(--muted)] m-0 max-w-md leading-8">
        در بارگذاری اطلاعات مدرسه مشکلی پیش آمد. لطفاً چند لحظه بعد دوباره تلاش
        کنید.
      </p>
      <button
        type="button"
        class="mt-8 f-pill f-pill--primary"
        (click)="retry()"
      >
        تلاش دوباره
      </button>
    </main>
  `,
})
export class SchoolLoadErrorPage {
  private readonly profile = inject(SiteProfileService);

  retry(): void {
    void this.profile.bootstrap();
  }
}
