import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CONTENT_PAGES } from './pages.generated';

@Component({
  selector: 'app-blog-index',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main
      class="mx-auto max-w-3xl px-5 py-10 leading-8 text-slate-700"
      dir="rtl"
    >
      <nav class="mb-4 text-sm text-slate-500" aria-label="مسیر">
        <a routerLink="/" class="underline">اسکولیوم</a>
      </nav>
      <h1 class="mb-6 text-3xl font-bold text-slate-900">وبلاگ اسکولیوم</h1>
      <p class="mb-6">
        مقاله‌های کاربردی برای مدیران مدارس دربارهٔ سایت مدرسه و مدیریت مدرسه.
      </p>
      <ul class="space-y-5">
        @for (p of posts; track p.slug) {
          <li>
            <h2 class="text-xl font-bold">
              <a
                [routerLink]="'/blog/' + p.slug"
                class="text-emerald-700 underline"
                >{{ p.h1 }}</a
              >
            </h2>
            <p>{{ p.description }}</p>
          </li>
        }
      </ul>
    </main>
  `,
})
export class BlogIndexComponent {
  readonly posts = CONTENT_PAGES.filter((p) => p.kind === 'blog');
}
