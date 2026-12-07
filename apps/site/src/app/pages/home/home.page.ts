import {
  ChangeDetectionStrategy,
  Component,
  inject,
  type OnInit,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { PublicSiteService } from '@schoolium/data-access';
import type { PublicNews } from '@schoolium/shared/types';
import { AppIcon } from '@schoolium/ui';
import { excerpt, faDate } from '../../core/format';
import { SiteStore } from '../../core/site.store';

@Component({
  selector: 'app-home-page',
  standalone: true,
  imports: [RouterLink, AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let site = store.site()!;
    <section class="border-b border-[var(--brand-line)] bg-[var(--brand-soft)]">
      <div class="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-12 sm:py-16">
        <h1 class="text-3xl font-bold leading-tight sm:text-4xl">
          {{ site.name }}
        </h1>
        @if (site.tagline) {
          <p class="max-w-2xl text-lg text-muted-foreground">
            {{ site.tagline }}
          </p>
        }
        <div class="flex flex-wrap gap-3 pt-2">
          <a
            routerLink="/news"
            class="inline-flex items-center rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground transition-colors duration-150 hover:opacity-90 active:translate-y-px"
            >آخرین اخبار</a
          >
          <a
            routerLink="/contact"
            class="inline-flex items-center rounded-lg border border-border bg-card px-5 py-2.5 text-sm font-medium transition-colors duration-150 hover:bg-[var(--brand-soft)] active:translate-y-px"
            >تماس با ما</a
          >
        </div>
      </div>
    </section>

    <section class="mx-auto max-w-5xl px-4 py-10">
      <h2 class="mb-3 text-xl font-bold">دربارهٔ مدرسه</h2>
      @if (site.about) {
        <p class="max-w-3xl whitespace-pre-line leading-8 text-foreground/90">
          {{ aboutExcerpt() }}
        </p>
        <a
          routerLink="/about"
          class="mt-3 inline-block text-sm text-primary hover:underline"
          >ادامه…</a
        >
      } @else {
        <p class="text-muted-foreground">
          به وب‌سایت {{ site.name }} خوش آمدید.
        </p>
      }
    </section>

    <section class="mx-auto max-w-5xl px-4 pb-10">
      <div class="mb-4 flex items-center justify-between">
        <h2 class="text-xl font-bold">اخبار</h2>
        <a routerLink="/news" class="text-sm text-primary hover:underline"
          >همهٔ اخبار</a
        >
      </div>
      @if (loading()) {
        <p class="text-muted-foreground">در حال بارگذاری…</p>
      } @else if (news().length === 0) {
        <div
          class="flex flex-col items-center gap-2 rounded-xl border border-border bg-card py-10 text-muted-foreground"
        >
          <app-icon name="lucideNewspaper" size="24" />
          <p>هنوز خبری منتشر نشده است.</p>
        </div>
      } @else {
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          @for (n of news(); track n.id) {
            <a
              [routerLink]="['/news', n.id]"
              class="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 shadow-sm transition-colors duration-150 hover:border-[var(--brand-line)] hover:bg-[var(--brand-soft)]"
            >
              <span class="text-xs text-muted-foreground">{{
                date(n.createdAt)
              }}</span>
              <h3 class="font-bold">{{ n.title }}</h3>
              <p class="text-sm text-muted-foreground">{{ cut(n.body) }}</p>
            </a>
          }
        </div>
      }
    </section>

    @if (site.phone || site.address) {
      <section class="mx-auto max-w-5xl px-4 pb-12">
        <div
          class="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between"
        >
          <h2 class="font-bold">راه‌های ارتباطی</h2>
          <div class="flex flex-col gap-2 text-sm sm:flex-row sm:gap-6">
            @if (site.phone) {
              <span class="inline-flex items-center gap-2"
                ><app-icon name="lucidePhone" size="16" />{{ site.phone }}</span
              >
            }
            @if (site.address) {
              <span class="inline-flex items-center gap-2"
                ><app-icon name="lucideMapPin" size="16" />{{
                  site.address
                }}</span
              >
            }
          </div>
        </div>
      </section>
    }
  `,
})
export class HomePage implements OnInit {
  protected readonly store = inject(SiteStore);
  private readonly api = inject(PublicSiteService);

  protected readonly loading = signal(true);
  protected readonly news = signal<PublicNews[]>([]);

  protected readonly date = faDate;
  protected readonly cut = (t: string) => excerpt(t, 110);
  protected aboutExcerpt = () => excerpt(this.store.site()?.about ?? '', 320);

  ngOnInit(): void {
    this.store.setTitle();
    const sub = this.store.subdomain();
    if (!sub) return;
    this.api.news(sub, 3).subscribe({
      next: (rows) => {
        this.news.set(rows);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }
}
