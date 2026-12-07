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
  selector: 'app-news-page',
  standalone: true,
  imports: [RouterLink, AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-10">
      <h1 class="text-2xl font-bold">اخبار و اطلاعیه‌ها</h1>
      @if (loading()) {
        <p class="text-muted-foreground">در حال بارگذاری…</p>
      } @else if (error()) {
        <p class="text-destructive">امکان دریافت اخبار نیست.</p>
      } @else if (news().length === 0) {
        <div
          class="flex flex-col items-center gap-2 rounded-xl border border-border bg-card py-10 text-muted-foreground"
        >
          <app-icon name="lucideNewspaper" size="24" />
          <p>هنوز خبری منتشر نشده است.</p>
        </div>
      } @else {
        <ul class="flex flex-col gap-3">
          @for (n of news(); track n.id) {
            <li>
              <a
                [routerLink]="['/news', n.id]"
                class="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4 shadow-sm transition-colors duration-150 hover:border-[var(--brand-line)] hover:bg-[var(--brand-soft)]"
              >
                <span class="text-xs text-muted-foreground">{{
                  date(n.createdAt)
                }}</span>
                <h2 class="font-bold">{{ n.title }}</h2>
                <p class="text-sm text-muted-foreground">{{ cut(n.body) }}</p>
              </a>
            </li>
          }
        </ul>
      }
    </section>
  `,
})
export class NewsPage implements OnInit {
  private readonly store = inject(SiteStore);
  private readonly api = inject(PublicSiteService);

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly news = signal<PublicNews[]>([]);
  protected readonly date = faDate;
  protected readonly cut = (t: string) => excerpt(t, 180);

  ngOnInit(): void {
    this.store.setTitle('اخبار');
    const sub = this.store.subdomain();
    if (!sub) return;
    this.api.news(sub).subscribe({
      next: (rows) => {
        this.news.set(rows);
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }
}
