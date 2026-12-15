import { Component, inject, OnInit } from '@angular/core';
import { SeoService } from '../../core/seo.service';

@Component({
  selector: 'gam-school-not-found',
  template: `
    <main
      class="min-h-screen flex flex-col items-center justify-center px-6 text-center bg-[var(--bg)]"
    >
      <h1 class="text-2xl font-black m-0 mb-3">
        این نشانی در اسکولیوم ثبت نشده است
      </h1>
      <p class="text-sm text-[var(--muted)] m-0 max-w-md leading-8">
        ممکن است آدرس را اشتباه وارد کرده باشید یا مدرسه هنوز منتشر نشده باشد.
      </p>
      <a
        class="mt-8 f-pill f-pill--soft"
        href="https://schoolium.ir"
        rel="noopener"
        >صفحهٔ اصلی اسکولیوم</a
      >
    </main>
  `,
})
export class SchoolNotFoundPage implements OnInit {
  private readonly seo = inject(SeoService);

  ngOnInit(): void {
    this.seo.setUnavailableShell();
  }
}
