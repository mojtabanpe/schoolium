import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { REQUEST_QUERY } from '../core/request-link';
import { CONTENT_PAGES } from './pages.generated';
import { contentPath } from './content.schema';
import type { ContentPage } from './content.types';

/** Static content page (landing page by keyword, or blog article). `page` comes from the route resolver. */
@Component({
  selector: 'app-content-page',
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
        @if (page().kind === 'blog') {
          ‹ <a routerLink="/blog" class="underline">وبلاگ</a>
        }
      </nav>
      <article>
        <h1 class="mb-6 text-3xl font-bold leading-snug text-slate-900">
          {{ page().h1 }}
        </h1>
        @for (b of page().blocks; track $index) {
          @switch (b.t) {
            @case ('h2') {
              <h2 class="mb-3 mt-8 text-xl font-bold text-slate-900">
                @for (s of b.c; track $index) {
                  {{ s.text }}
                }
              </h2>
            }
            @case ('h3') {
              <h3 class="mb-2 mt-6 text-lg font-bold text-slate-900">
                @for (s of b.c; track $index) {
                  {{ s.text }}
                }
              </h3>
            }
            @case ('p') {
              <p class="mb-4">
                @for (s of b.c; track $index) {
                  @if (s.href && s.href.startsWith('/')) {
                    <a
                      [routerLink]="s.href"
                      [queryParams]="s.href === '/' ? requestQuery : null"
                      class="text-emerald-700 underline"
                      >{{ s.text }}</a
                    >
                  } @else if (s.href) {
                    <a
                      [href]="s.href"
                      class="text-emerald-700 underline"
                      rel="noopener"
                      >{{ s.text }}</a
                    >
                  } @else if (s.bold) {
                    <strong>{{ s.text }}</strong>
                  } @else {
                    {{ s.text }}
                  }
                }
              </p>
            }
            @case ('ul') {
              <ul class="mb-4 list-disc space-y-2 pr-6">
                @for (item of b.items; track $index) {
                  <li>
                    @for (s of item; track $index) {
                      @if (s.href && s.href.startsWith('/')) {
                        <a
                          [routerLink]="s.href"
                          [queryParams]="s.href === '/' ? requestQuery : null"
                          class="text-emerald-700 underline"
                          >{{ s.text }}</a
                        >
                      } @else if (s.href) {
                        <a
                          [href]="s.href"
                          class="text-emerald-700 underline"
                          rel="noopener"
                          >{{ s.text }}</a
                        >
                      } @else if (s.bold) {
                        <strong>{{ s.text }}</strong>
                      } @else {
                        {{ s.text }}
                      }
                    }
                  </li>
                }
              </ul>
            }
            @case ('table') {
              <div class="mb-4 overflow-x-auto">
                <table class="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      @for (c of b.head; track $index) {
                        <th class="border bg-slate-50 p-2 text-start">
                          @for (s of c; track $index) {
                            {{ s.text }}
                          }
                        </th>
                      }
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of b.rows; track $index) {
                      <tr>
                        @for (c of r; track $index) {
                          <td class="border p-2 align-top">
                            @for (s of c; track $index) {
                              @if (s.href && s.href.startsWith('/')) {
                                <a
                                  [routerLink]="s.href"
                                  [queryParams]="
                                    s.href === '/' ? requestQuery : null
                                  "
                                  class="text-emerald-700 underline"
                                  >{{ s.text }}</a
                                >
                              } @else if (s.href) {
                                <a
                                  [href]="s.href"
                                  class="text-emerald-700 underline"
                                  rel="noopener"
                                  >{{ s.text }}</a
                                >
                              } @else {
                                {{ s.text }}
                              }
                            }
                          </td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            @case ('faq-anchor') {
              <h2 class="mb-3 mt-8 text-xl font-bold text-slate-900">
                @for (s of b.c; track $index) {
                  {{ s.text }}
                }
              </h2>
              @for (f of page().faqs; track f.q) {
                <h3 class="mb-1 mt-4 text-lg font-bold text-slate-900">
                  {{ f.q }}
                </h3>
                <p class="mb-3">{{ f.a }}</p>
              }
            }
            @case ('img') {
              <figure class="my-6">
                <img
                  [src]="b.src"
                  [alt]="b.alt"
                  [width]="b.width"
                  [height]="b.height"
                  loading="lazy"
                  decoding="async"
                  class="h-auto w-full rounded-xl border border-slate-200 shadow-sm"
                />
              </figure>
            }
          }
        }
      </article>
      @if (related().length) {
        <aside class="mt-10 border-t pt-6">
          <h2 class="mb-3 text-lg font-bold text-slate-900">بیشتر بخوانید</h2>
          <ul class="list-disc space-y-1 pr-6">
            @for (r of related(); track r.slug) {
              <li>
                <a [routerLink]="path(r)" class="text-emerald-700 underline">{{
                  r.h1
                }}</a>
              </li>
            }
          </ul>
        </aside>
      }
      <p class="mt-10 flex flex-wrap gap-4">
        <a
          routerLink="/"
          [queryParams]="requestQuery"
          class="font-bold text-emerald-700 underline"
          >درخواست سایت برای مدرسه</a
        >
        <a routerLink="/" class="text-emerald-700 underline"
          >بازگشت به صفحهٔ اصلی</a
        >
      </p>
    </main>
  `,
})
export class ContentPageComponent {
  readonly page = input.required<ContentPage>();
  readonly related = computed(() =>
    CONTENT_PAGES.filter((p) => p.path !== this.page().path).slice(0, 4),
  );
  path = contentPath;
  readonly requestQuery = REQUEST_QUERY;
}
